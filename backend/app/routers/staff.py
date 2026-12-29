from datetime import date as date_type

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user, require_roles
from ..payroll_logic import advance_totals
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/staff", tags=["staff"])

_STAFF_ADMIN_ROLES = require_roles("admin", "manager")


import re

_MONTH_RE = re.compile(r"^\d{4}-\d{2}$")


def _validate_month(month: str) -> None:
    if not month or not _MONTH_RE.match(month):
        raise HTTPException(status_code=400, detail="month must be in YYYY-MM format")
    try:
        year, mon = map(int, month.split("-"))
        date_type(year, mon, 1)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="month must be in YYYY-MM format")


def _check_payment(amount, deducted) -> None:
    if deducted is None or deducted < 0:
        raise HTTPException(status_code=400, detail="Advance deducted cannot be negative")
    # A salary fully used up by the advance is recorded with nothing paid out.
    if amount is None or amount < 0 or (amount == 0 and deducted == 0):
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")


def _check_deduction(db: Session, employee_id: int, deducted: float, exclude_payment_id: int | None = None) -> None:
    if not deducted:
        return
    pending = advance_totals(db, employee_id, exclude_payment_id)["pending"]
    if deducted - pending > 0.005:
        raise HTTPException(status_code=400, detail=f"Only {max(pending, 0):.2f} advance is pending; you cannot deduct {deducted:.2f}")


@router.get("/attendance", response_model=list[schemas.AttendanceOut])
def list_attendance(
    on_date: date_type | None = None,
    month: str | None = None,
    db: Session = Depends(get_db),
    _=Depends(_STAFF_ADMIN_ROLES),
):
    query = db.query(models.Attendance)
    if on_date:
        query = query.filter(models.Attendance.date == on_date)
    elif month:
        _validate_month(month)
        year, mon = map(int, month.split("-"))
        start = date_type(year, mon, 1)
        end = date_type(year + 1, 1, 1) if mon == 12 else date_type(year, mon + 1, 1)
        query = query.filter(models.Attendance.date >= start, models.Attendance.date < end)
    return query.all()


@router.post("/attendance", response_model=list[schemas.AttendanceOut])
def mark_attendance(payload: schemas.AttendanceBulkCreate, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    results = []
    for entry in payload.entries:
        if not db.query(models.Employee.id).filter(models.Employee.id == entry.employee_id).first():
            raise HTTPException(status_code=404, detail=f"Employee {entry.employee_id} not found")
        if entry.hours_worked is not None and (entry.hours_worked < 0 or entry.hours_worked > 24):
            raise HTTPException(status_code=400, detail="hours_worked must be between 0 and 24")
        if entry.status == models.AttendanceStatus.hourly and not entry.hours_worked:
            raise HTTPException(status_code=400, detail="Enter hours worked for hourly attendance")
        hrs = entry.hours_worked if entry.status == models.AttendanceStatus.hourly else None
        record = db.query(models.Attendance).filter(
            models.Attendance.employee_id == entry.employee_id,
            models.Attendance.date == payload.date,
        ).first()
        if record:
            record.status = entry.status
            record.hours_worked = hrs
        else:
            record = models.Attendance(
                employee_id=entry.employee_id, date=payload.date,
                status=entry.status, hours_worked=hrs,
            )
            db.add(record)
        results.append(record)
    db.commit()
    for r in results:
        db.refresh(r)
    return results


@router.delete("/attendance/{attendance_id}")
def delete_attendance(attendance_id: int, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    record = db.query(models.Attendance).filter(models.Attendance.id == attendance_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    db.delete(record)
    db.commit()
    return {"ok": True}


@router.get("/attendance/summary")
def attendance_summary(month: str, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    """month like '2026-12' -> per-employee present/absent/half_day/hourly counts."""
    _validate_month(month)
    year, mon = map(int, month.split("-"))
    start = date_type(year, mon, 1)
    end = date_type(year + 1, 1, 1) if mon == 12 else date_type(year, mon + 1, 1)
    records = db.query(models.Attendance).filter(
        models.Attendance.date >= start,
        models.Attendance.date < end,
    ).all()

    summary: dict[int, dict[str, float]] = {}
    for r in records:
        bucket = summary.setdefault(r.employee_id, {"present": 0, "absent": 0, "half_day": 0, "off": 0, "hourly": 0, "hours_worked_total": 0.0})
        bucket[r.status.value] = bucket.get(r.status.value, 0) + 1
        if r.status == models.AttendanceStatus.hourly and r.hours_worked:
            bucket["hours_worked_total"] = round(bucket["hours_worked_total"] + r.hours_worked, 2)
    return summary


@router.get("/salary-payments", response_model=list[schemas.SalaryPaymentOut])
def list_salary_payments(
    employee_id: int | None = None,
    month: str | None = None,
    db: Session = Depends(get_db),
    _=Depends(_STAFF_ADMIN_ROLES),
):
    query = db.query(models.SalaryPayment)
    if employee_id:
        query = query.filter(models.SalaryPayment.employee_id == employee_id)
    if month:
        _validate_month(month)
        query = query.filter(models.SalaryPayment.month == month)
    return query.order_by(models.SalaryPayment.id.desc()).all()


@router.post("/salary-payments", response_model=schemas.SalaryPaymentOut)
def create_salary_payment(payload: schemas.SalaryPaymentCreate, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    _validate_month(payload.month)
    if not db.query(models.Employee.id).filter(models.Employee.id == payload.employee_id).first():
        raise HTTPException(status_code=404, detail="Employee not found")
    _check_payment(payload.amount, payload.advance_deducted)
    _check_deduction(db, payload.employee_id, payload.advance_deducted)
    data = payload.model_dump()
    data["advance_tracked"] = True
    if data.get("paid_at") is None:
        data["paid_at"] = hotel_now()
    payment = models.SalaryPayment(**data)
    db.add(payment)
    db.commit()
    db.refresh(payment)
    return payment


@router.put("/salary-payments/{payment_id}", response_model=schemas.SalaryPaymentOut)
def update_salary_payment(
    payment_id: int,
    payload: schemas.SalaryPaymentUpdate,
    db: Session = Depends(get_db),
    _=Depends(_STAFF_ADMIN_ROLES),
):
    payment = db.query(models.SalaryPayment).filter(models.SalaryPayment.id == payment_id).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Salary payment not found")
    data = payload.model_dump(exclude_unset=True)
    if "month" in data and data["month"] is not None:
        _validate_month(data["month"])
    amount = data["amount"] if "amount" in data else payment.amount
    deducted = data["advance_deducted"] if "advance_deducted" in data else (payment.advance_deducted or 0)
    _check_payment(amount, deducted)
    if deducted != (payment.advance_deducted or 0):
        _check_deduction(db, payment.employee_id, deducted, exclude_payment_id=payment.id)
        payment.advance_tracked = True
    for field, value in data.items():
        if field == "paid_at" and value is None:
            continue
        setattr(payment, field, value)
    db.commit()
    db.refresh(payment)
    return payment


@router.delete("/salary-payments/{payment_id}")
def delete_salary_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    _=Depends(_STAFF_ADMIN_ROLES),
):
    payment = db.query(models.SalaryPayment).filter(models.SalaryPayment.id == payment_id).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Salary payment not found")
    db.delete(payment)
    db.commit()
    return {"ok": True}


# ---------- Advances ----------

def _advance_or_404(db: Session, advance_id: int) -> models.EmployeeAdvance:
    advance = db.query(models.EmployeeAdvance).filter(models.EmployeeAdvance.id == advance_id).first()
    if not advance:
        raise HTTPException(status_code=404, detail="Advance not found")
    return advance


@router.get("/advances", response_model=list[schemas.AdvanceOut])
def list_advances(employee_id: int, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    return db.query(models.EmployeeAdvance).filter(
        models.EmployeeAdvance.employee_id == employee_id
    ).order_by(models.EmployeeAdvance.given_at.desc(), models.EmployeeAdvance.id.desc()).all()


@router.get("/advances/totals/{employee_id}")
def get_advance_totals(employee_id: int, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    return advance_totals(db, employee_id)


@router.post("/advances", response_model=schemas.AdvanceOut)
def create_advance(payload: schemas.AdvanceCreate, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    if not db.query(models.Employee.id).filter(models.Employee.id == payload.employee_id).first():
        raise HTTPException(status_code=404, detail="Employee not found")
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Advance amount must be greater than zero")
    data = payload.model_dump()
    data["given_at"] = data.get("given_at") or hotel_now()
    advance = models.EmployeeAdvance(**data)
    db.add(advance)
    db.commit()
    db.refresh(advance)
    return advance


@router.put("/advances/{advance_id}", response_model=schemas.AdvanceOut)
def update_advance(advance_id: int, payload: schemas.AdvanceUpdate, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    advance = _advance_or_404(db, advance_id)
    data = payload.model_dump(exclude_unset=True)
    if "amount" in data:
        if data["amount"] is None or data["amount"] <= 0:
            raise HTTPException(status_code=400, detail="Advance amount must be greater than zero")
        pending = advance_totals(db, advance.employee_id)["pending"]
        if pending - advance.amount + data["amount"] < -0.005:
            raise HTTPException(status_code=400, detail="This would be less than what has already been deducted from salary")
    for field, value in data.items():
        if field == "given_at" and value is None:
            continue
        setattr(advance, field, value)
    db.commit()
    db.refresh(advance)
    return advance


@router.delete("/advances/{advance_id}")
def delete_advance(advance_id: int, db: Session = Depends(get_db), _=Depends(_STAFF_ADMIN_ROLES)):
    advance = _advance_or_404(db, advance_id)
    if advance_totals(db, advance.employee_id)["pending"] - advance.amount < -0.005:
        raise HTTPException(status_code=400, detail="Part of this advance is already deducted from salary. Edit that salary payment first.")
    db.delete(advance)
    db.commit()
    return {"ok": True}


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
