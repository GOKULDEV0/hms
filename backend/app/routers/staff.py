from datetime import date as date_type, datetime

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user

router = APIRouter(prefix="/api/staff", tags=["staff"])


@router.get("/attendance", response_model=list[schemas.AttendanceOut])
def list_attendance(on_date: date_type | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Attendance)
    if on_date:
        query = query.filter(models.Attendance.date == on_date)
    return query.all()


@router.post("/attendance", response_model=list[schemas.AttendanceOut])
def mark_attendance(payload: schemas.AttendanceBulkCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    results = []
    for entry in payload.entries:
        record = db.query(models.Attendance).filter(
            models.Attendance.employee_id == entry.employee_id,
            models.Attendance.date == payload.date,
        ).first()
        if record:
            record.status = entry.status
            record.hours_worked = entry.hours_worked
        else:
            record = models.Attendance(
                employee_id=entry.employee_id, date=payload.date,
                status=entry.status, hours_worked=entry.hours_worked,
            )
            db.add(record)
        results.append(record)
    db.commit()
    for r in results:
        db.refresh(r)
    return results


@router.get("/attendance/summary")
def attendance_summary(month: str, db: Session = Depends(get_db), _=Depends(get_current_user)):
    """month like '2026-12' -> per-employee present/absent/half_day counts."""
    records = db.query(models.Attendance).filter(
        models.Attendance.date.isnot(None)
    ).all()
    filtered = [r for r in records if r.date.strftime("%Y-%m") == month]

    summary: dict[int, dict[str, int]] = {}
    for r in filtered:
        bucket = summary.setdefault(r.employee_id, {"present": 0, "absent": 0, "half_day": 0, "hourly": 0})
        bucket[r.status.value] += 1
    return summary


@router.get("/salary-payments", response_model=list[schemas.SalaryPaymentOut])
def list_salary_payments(employee_id: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.SalaryPayment)
    if employee_id:
        query = query.filter(models.SalaryPayment.employee_id == employee_id)
    return query.order_by(models.SalaryPayment.id.desc()).all()


@router.post("/salary-payments", response_model=schemas.SalaryPaymentOut)
def create_salary_payment(payload: schemas.SalaryPaymentCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    payment = models.SalaryPayment(**payload.model_dump())
    db.add(payment)
    db.commit()
    db.refresh(payment)
    return payment


def _in_range(d: date_type, from_date: date_type | None, to_date: date_type | None) -> bool:
    if from_date and d < from_date:
        return False
    if to_date and d > to_date:
        return False
    return True


@router.get("/work-log", response_model=list[schemas.WorkLogEntry])
def work_log(
    employee_id: int | None = None,
    from_date: date_type | None = None,
    to_date: date_type | None = None,
    work_type: str | None = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    entries: list[schemas.WorkLogEntry] = []

    if not work_type or work_type == "housekeeping":
        query = db.query(models.HousekeepingTask)
        if employee_id:
            query = query.filter(models.HousekeepingTask.assigned_to == employee_id)
        for t in query.all():
            if not _in_range(t.created_at.date(), from_date, to_date):
                continue
            space = t.space
            where = f"{space.house.name} - {space.name}" if space and space.house else (space.name if space else "")
            entries.append(schemas.WorkLogEntry(
                type="housekeeping", id=t.id,
                employee_id=t.assigned_to,
                employee_name=t.employee.full_name if t.employee else None,
                description=f"Housekeeping: {where}",
                status=t.status.value,
                date=t.created_at,
            ))

    if not work_type or work_type == "maintenance":
        query = db.query(models.MaintenanceRequest)
        if employee_id:
            query = query.filter(models.MaintenanceRequest.assigned_to == employee_id)
        for m in query.all():
            if not _in_range(m.created_at.date(), from_date, to_date):
                continue
            space = m.space
            where = f"{space.house.name} - {space.name}" if space and space.house else (space.name if space else "")
            entries.append(schemas.WorkLogEntry(
                type="maintenance", id=m.id,
                employee_id=m.assigned_to,
                employee_name=m.employee.full_name if m.employee else None,
                description=f"Maintenance ({where}): {m.issue}",
                status=m.status.value,
                date=m.created_at,
            ))

    if not work_type or work_type == "restaurant":
        query = db.query(models.RestaurantOrder)
        if employee_id:
            query = query.filter(models.RestaurantOrder.taken_by == employee_id)
        for o in query.all():
            if not _in_range(o.created_at.date(), from_date, to_date):
                continue
            where = f"Table {o.table_no}" if o.table_no else (f"Booking #{o.booking_id}" if o.booking_id else "Order")
            entries.append(schemas.WorkLogEntry(
                type="restaurant", id=o.id,
                employee_id=o.taken_by,
                employee_name=o.employee.full_name if o.employee else None,
                description=f"Restaurant order: {where}",
                status=o.status,
                date=o.created_at,
            ))

    entries.sort(key=lambda e: e.date, reverse=True)
    return entries
