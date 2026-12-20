import json
from datetime import date, time, timedelta

from sqlalchemy.orm import Session

from . import models
from .schemas import DEFAULT_CHECKLIST
from .timeutil import hotel_now, parse_hhmm, set_day_cutoff

DAILY_SERVICES = ("Daily laundry", "Housekeeping")
CHECKOUT_SERVICE = "Checkout housekeeping"
COMMON_AREA_NOTE_TAG = "Daily common-area cleaning"


def room_services(space: models.Space) -> list[str]:
    return [s for s in (space.service_types or "").split(",") if s]


def _get_settings(db: Session) -> models.AppSetting:
    row = db.query(models.AppSetting).order_by(models.AppSetting.id.asc()).first()
    if not row:
        row = models.AppSetting(
            hotel_name="Rockfort Hotel",
            currency_symbol="₹",
            timezone="Asia/Kolkata",
            workday_hours=8.0,
            day_cutoff_time="12:00",
            auto_assign_time="09:00",
            default_checklist_json=json.dumps(DEFAULT_CHECKLIST),
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    set_day_cutoff(row.day_cutoff_time or "12:00")
    return row


def _default_checklist(settings: models.AppSetting) -> list[dict]:
    try:
        items = json.loads(settings.default_checklist_json) if settings.default_checklist_json else list(DEFAULT_CHECKLIST)
    except Exception:
        items = list(DEFAULT_CHECKLIST)
    return [{"label": label, "done": False} for label in (items or DEFAULT_CHECKLIST)]


def sync_daily_services(db: Session, on_date: date) -> None:
    """Create one daily-service row per room per night, from the day after check-in up to
    on_date (or the checkout day minus one), for every checked-in stay."""
    active = db.query(models.Booking).filter(
        models.Booking.status == models.BookingStatus.checked_in
    ).all()
    for booking in active:
        first_day = booking.check_in_date + timedelta(days=1)
        last_day = min(on_date, booking.check_out_date - timedelta(days=1))
        if first_day > last_day:
            continue
        for bs in booking.spaces:
            space = bs.space
            if not space or space.kind != models.SpaceKind.room:
                continue
            for service in room_services(space):
                if service not in DAILY_SERVICES:
                    continue
                day = first_day
                while day <= last_day:
                    exists = db.query(models.ServiceLog.id).filter(
                        models.ServiceLog.booking_id == booking.id,
                        models.ServiceLog.space_id == space.id,
                        models.ServiceLog.service_type == service,
                        models.ServiceLog.service_date == day,
                    ).first()
                    if not exists:
                        db.add(models.ServiceLog(
                            booking_id=booking.id,
                            space_id=space.id,
                            service_type=service,
                            service_date=day,
                        ))
                    day += timedelta(days=1)
    db.commit()


def sync_common_area_tasks(db: Session, on_date: date, settings: models.AppSetting | None = None) -> int:
    """Ensure every hall and common bathroom has one daily housekeeping task for on_date."""
    cfg = settings or _get_settings(db)
    checklist_json = json.dumps(_default_checklist(cfg))
    common_spaces = db.query(models.Space).filter(
        models.Space.kind.in_([models.SpaceKind.hall, models.SpaceKind.bathroom])
    ).all()
    created = 0
    for space in common_spaces:
        # Skip duplicate if a task for this space is already due on_date (or open common-area task for on_date).
        exists = db.query(models.HousekeepingTask.id).filter(
            models.HousekeepingTask.space_id == space.id,
            models.HousekeepingTask.due_date == on_date,
        ).first()
        if exists:
            continue
        db.add(models.HousekeepingTask(
            space_id=space.id,
            checklist_json=checklist_json,
            notes=f"{COMMON_AREA_NOTE_TAG} ({on_date.isoformat()})",
            priority="normal",
            due_date=on_date,
            created_at=hotel_now(),
        ))
        created += 1
    if created:
        db.commit()
    return created


def run_auto_assign(db: Session, on_date: date, force: bool = False) -> dict:
    """Create today's daily stay services and common-area tasks, then split ALL open unassigned
    work (checkout tasks, common-area tasks, and today's daily service logs) equally across
    active employees marked with is_housekeeping_duty=True.

    Tasks are grouped by house/property first, then assigned round-robin so staff stay focused
    on the same building while keeping total counts balanced (e.g., 10 tasks / 3 staff -> 4,3,3).
    """
    settings = _get_settings(db)
    assign_time = parse_hhmm(settings.auto_assign_time, fallback=time(9, 0))
    now = hotel_now()

    if not force:
        if settings.last_auto_assign_date == on_date:
            return {"ran": False, "reason": "already_ran", "date": on_date.isoformat(), "assigned_tasks": 0, "assigned_services": 0, "employee_counts": []}
        if now.time() < assign_time:
            return {"ran": False, "reason": "before_time", "date": on_date.isoformat(), "auto_assign_time": settings.auto_assign_time or "09:00", "assigned_tasks": 0, "assigned_services": 0, "employee_counts": []}

    # Always make sure today's work orders exist before counting & splitting.
    sync_daily_services(db, on_date)
    common_created = sync_common_area_tasks(db, on_date, settings=settings)

    eligible = (
        db.query(models.Employee)
        .filter(models.Employee.is_active == True, models.Employee.is_housekeeping_duty == True)
        .order_by(models.Employee.id.asc())
        .all()
    )
    if not eligible:
        return {
            "ran": False,
            "reason": "no_eligible_staff",
            "message": "No active employees have Housekeeping Duty enabled in Staff Management.",
            "date": on_date.isoformat(),
            "common_tasks_created": common_created,
            "assigned_tasks": 0,
            "assigned_services": 0,
            "employee_counts": [],
        }

    open_tasks = (
        db.query(models.HousekeepingTask)
        .join(models.Space, models.HousekeepingTask.space_id == models.Space.id)
        .filter(
            models.HousekeepingTask.status != models.HousekeepingStatus.done,
            models.HousekeepingTask.assigned_to.is_(None),
        )
        .all()
    )
    open_services = (
        db.query(models.ServiceLog)
        .join(models.Space, models.ServiceLog.space_id == models.Space.id)
        .filter(
            models.ServiceLog.service_date == on_date,
            models.ServiceLog.done == False,
            models.ServiceLog.assigned_to.is_(None),
        )
        .all()
    )

    # Combine into one unified list grouped by (house_id, space_name, kind, id)
    work_items: list[tuple[tuple, str, object]] = []
    for t in open_tasks:
        work_items.append(((t.space.house_id, t.space.name or "", "0_task", t.id), "task", t))
    for s in open_services:
        work_items.append(((s.space.house_id, s.space.name or "", "1_service", s.id), "service", s))
    work_items.sort(key=lambda x: x[0])

    counts = {e.id: 0 for e in eligible}
    assigned_tasks = 0
    assigned_services = 0
    for idx, (_key, kind, obj) in enumerate(work_items):
        emp = eligible[idx % len(eligible)]
        obj.assigned_to = emp.id
        counts[emp.id] += 1
        if kind == "task":
            assigned_tasks += 1
        else:
            assigned_services += 1

    settings.last_auto_assign_date = on_date
    db.commit()

    return {
        "ran": True,
        "date": on_date.isoformat(),
        "common_tasks_created": common_created,
        "assigned_tasks": assigned_tasks,
        "assigned_services": assigned_services,
        "employee_counts": [
            {"employee_id": e.id, "name": e.full_name, "count": counts[e.id]}
            for e in eligible
        ],
    }
