import json
import threading
from contextlib import contextmanager
from datetime import date, time, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from . import models
from .schemas import DEFAULT_CHECKLIST
from .timeutil import hotel_now, parse_hhmm, set_day_cutoff

DAILY_SERVICES = ("Daily laundry", "Housekeeping")
CHECKOUT_SERVICE = "Checkout housekeeping"
COMMON_AREA_NOTE_TAG = "Daily common-area cleaning"
CHECKOUT_NOTE_TAG = "Auto-created after checkout"

_WORK_LOCK = threading.RLock()
_PG_LOCK_KEY = 728151


@contextmanager
def work_lock(db: Session):
    """Only one request at a time may check for and create work, otherwise two pages loading
    together both see "no task yet" and both add one. Commit inside the block: the Postgres
    lock is released by the commit, the in-process one when the block ends."""
    with _WORK_LOCK:
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _PG_LOCK_KEY})
        try:
            yield
        except Exception:
            db.rollback()
            raise


def room_services(space: models.Space) -> list[str]:
    return [s for s in (space.service_types or "").split(",") if s]


def _get_settings_row(db: Session) -> models.AppSetting | None:
    return db.query(models.AppSetting).order_by(models.AppSetting.id.asc()).first()


def _get_settings(db: Session) -> models.AppSetting:
    row = _get_settings_row(db)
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


def sync_daily_services(db: Session, on_date: date) -> list[models.ServiceLog]:
    """Create today's daily-service row for each occupied room, from the day after check-in up to
    the day before check-out. Past days are never back-filled. Does not commit."""
    if on_date != hotel_now().date():
        return []
    created = []
    active = db.query(models.Booking).filter(
        models.Booking.status == models.BookingStatus.checked_in,
        models.Booking.check_in_date < on_date,
        models.Booking.check_out_date > on_date,
    ).all()
    seen = {
        (row.space_id, row.service_type)
        for row in db.query(models.ServiceLog).filter(models.ServiceLog.service_date == on_date).all()
    }
    for booking in active:
        for bs in booking.spaces:
            space = bs.space
            if not space or space.kind != models.SpaceKind.room:
                continue
            for service in room_services(space):
                if service not in DAILY_SERVICES or (space.id, service) in seen:
                    continue
                seen.add((space.id, service))
                log = models.ServiceLog(
                    booking_id=booking.id, space_id=space.id,
                    service_type=service, service_date=on_date,
                )
                db.add(log)
                created.append(log)
    db.flush()
    return created


def _is_attached_bath(space: models.Space) -> bool:
    """An attached bathroom is cleaned together with its room, so it gets no task of its own."""
    return space.kind == models.SpaceKind.bathroom and space.bathroom_type == models.BathroomType.attached


def _has_open_task(db: Session, space_id: int, note_prefix: str | None = None) -> bool:
    query = db.query(models.HousekeepingTask.id).filter(
        models.HousekeepingTask.space_id == space_id,
        models.HousekeepingTask.status != models.HousekeepingStatus.done,
    )
    if note_prefix:
        query = query.filter(models.HousekeepingTask.notes.like(f"{note_prefix}%"))
    return query.first() is not None


def sync_common_area_tasks(db: Session, on_date: date, settings: models.AppSetting) -> list[models.HousekeepingTask]:
    """One task per hall / common bathroom, only in houses with a guest staying. An unfinished
    task carries over instead of a second one being added. Does not commit."""
    occupied = {
        row.house_id
        for row in db.query(models.Booking).filter(
            models.Booking.status == models.BookingStatus.checked_in,
            models.Booking.check_in_date < on_date,
            models.Booking.check_out_date > on_date,
        ).all()
    }
    if not occupied:
        return []
    checklist_json = json.dumps(_default_checklist(settings))
    spaces = db.query(models.Space).filter(
        models.Space.house_id.in_(occupied),
        models.Space.kind.in_([models.SpaceKind.hall, models.SpaceKind.bathroom]),
    ).all()
    created = []
    for space in spaces:
        if _is_attached_bath(space) or _has_open_task(db, space.id):
            continue
        due_today = db.query(models.HousekeepingTask.id).filter(
            models.HousekeepingTask.space_id == space.id,
            models.HousekeepingTask.due_date == on_date,
        ).first()
        if due_today:
            continue
        task = models.HousekeepingTask(
            space_id=space.id,
            checklist_json=checklist_json,
            notes=f"{COMMON_AREA_NOTE_TAG} ({on_date.isoformat()})",
            priority="normal",
            due_date=on_date,
            created_at=hotel_now(),
        )
        db.add(task)
        created.append(task)
    db.flush()
    return created


def create_checkout_tasks(db: Session, booking: models.Booking) -> None:
    """One cleaning task for every room being checked out, plus the shared halls/bathrooms once
    the whole house (or the whole group) has left. Call inside work_lock; does not commit."""
    include_shared = booking.booking_type == models.BookingType.whole_house
    if not include_shared and booking.group_code:
        include_shared = db.query(models.Booking).filter(
            models.Booking.group_code == booking.group_code,
            models.Booking.id != booking.id,
            models.Booking.status.in_([models.BookingStatus.booked, models.BookingStatus.checked_in]),
        ).count() == 0

    spaces = [bs.space for bs in booking.spaces if bs.space is not None]
    if include_shared:
        spaces += db.query(models.Space).filter(
            models.Space.house_id == booking.house_id,
            models.Space.kind != models.SpaceKind.room,
        ).all()

    # The guest has left, so today's unfinished stay services are no longer wanted.
    db.query(models.ServiceLog).filter(
        models.ServiceLog.booking_id == booking.id,
        models.ServiceLog.service_date >= hotel_now().date(),
        models.ServiceLog.done == False,  # noqa: E712
    ).delete(synchronize_session=False)

    settings = _get_settings_row(db)
    checklist_json = json.dumps(_default_checklist(settings) if settings else
                                [{"label": label, "done": False} for label in DEFAULT_CHECKLIST])
    created = []
    for space in spaces:
        if _is_attached_bath(space):
            continue
        if space.kind == models.SpaceKind.room:
            # A cleaning already queued but not started becomes the checkout cleaning.
            waiting = db.query(models.HousekeepingTask).filter(
                models.HousekeepingTask.space_id == space.id,
                models.HousekeepingTask.status == models.HousekeepingStatus.pending,
            ).first()
            if waiting:
                waiting.notes = f"{CHECKOUT_NOTE_TAG} of booking {booking.booking_code}"
                waiting.due_date = hotel_now().date()
                created.append(waiting)  # assigned below if nobody has it yet
                continue
            if _has_open_task(db, space.id, CHECKOUT_NOTE_TAG):
                continue
        elif _has_open_task(db, space.id):
            continue
        task = models.HousekeepingTask(
            space_id=space.id,
            checklist_json=checklist_json,
            notes=f"{CHECKOUT_NOTE_TAG} of booking {booking.booking_code}",
            due_date=hotel_now().date(),
            created_at=hotel_now(),
        )
        db.add(task)
        created.append(task)
    db.flush()
    assign_work(db, created, [])


def assign_work(db: Session, tasks: list, services: list) -> dict[int, int]:
    """Give each unassigned item to the duty staff member with the fewest open items.
    Returns how many each employee received. Does not commit."""
    eligible = (
        db.query(models.Employee)
        .filter(models.Employee.is_active == True, models.Employee.is_housekeeping_duty == True)  # noqa: E712
        .order_by(models.Employee.id.asc())
        .all()
    )
    given = {e.id: 0 for e in eligible}
    pending = [x for x in [*tasks, *services] if x.assigned_to is None]
    if not eligible or not pending:
        return given

    load = {e.id: 0 for e in eligible}
    for (emp_id,) in db.query(models.HousekeepingTask.assigned_to).filter(
        models.HousekeepingTask.status != models.HousekeepingStatus.done
    ).all():
        if emp_id in load:
            load[emp_id] += 1
    for (emp_id,) in db.query(models.ServiceLog.assigned_to).filter(
        models.ServiceLog.service_date == hotel_now().date(),
        models.ServiceLog.done == False,  # noqa: E712
    ).all():
        if emp_id in load:
            load[emp_id] += 1

    for item in sorted(pending, key=lambda x: (x.space.house_id if x.space else x.space_id, x.space_id)):
        emp_id = min(load, key=lambda i: (load[i], i))
        item.assigned_to = emp_id
        load[emp_id] += 1
        given[emp_id] += 1
    db.flush()
    return given


def run_auto_assign(db: Session, on_date: date, force: bool = False) -> dict:
    """Create the day's work and assign it as it appears. Daily services appear as soon as anyone
    opens the app; hall/bathroom tasks once a day from the set time. force (the Auto-assign
    button) also hands out everything still unassigned."""
    settings = _get_settings(db)
    assign_time = parse_hhmm(settings.auto_assign_time, fallback=time(9, 0))

    with work_lock(db):
        db.refresh(settings)
        now = hotel_now()
        services = sync_daily_services(db, on_date)
        common = []
        due = on_date == now.date() and now.time() >= assign_time
        if force or (due and settings.last_auto_assign_date != on_date):
            common = sync_common_area_tasks(db, on_date, settings)
            settings.last_auto_assign_date = on_date

        tasks = list(common)
        if force:
            tasks = db.query(models.HousekeepingTask).filter(
                models.HousekeepingTask.status != models.HousekeepingStatus.done,
                models.HousekeepingTask.assigned_to.is_(None),
            ).all()
            services = db.query(models.ServiceLog).filter(
                models.ServiceLog.service_date == on_date,
                models.ServiceLog.done == False,  # noqa: E712
                models.ServiceLog.assigned_to.is_(None),
            ).all()

        # Objects added above need their .space loaded before they can be grouped by house.
        db.flush()
        for item in [*tasks, *services]:
            db.refresh(item)
        given = assign_work(db, tasks, services)
        assigned_tasks = sum(1 for t in tasks if t.assigned_to is not None)
        assigned_services = sum(1 for s in services if s.assigned_to is not None)
        db.commit()

    result = {
        "ran": bool(given),
        "date": on_date.isoformat(),
        "common_tasks_created": len(common),
        "assigned_tasks": assigned_tasks,
        "assigned_services": assigned_services,
        "employee_counts": [
            {"employee_id": i, "name": db.get(models.Employee, i).full_name, "count": n}
            for i, n in given.items()
        ],
    }
    if not given:
        result["reason"] = "no_eligible_staff"
        result["message"] = "No active employees have Housekeeping Duty enabled in Staff Management."
    return result
