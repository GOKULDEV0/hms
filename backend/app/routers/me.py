"""A logged-in employee's own attendance, salary and advances (view only)."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..payroll_logic import advance_totals
from ..timeutil import hotel_now
from .reports import payroll_row, workday_hours_setting

router = APIRouter(prefix="/api/me", tags=["me"])


@router.get("/summary")
def my_summary(month: str | None = None, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    month = month or hotel_now().strftime("%Y-%m")
    try:
        year, mon = map(int, month.split("-"))
        start = date(year, mon, 1)
        end = date(year + 1, 1, 1) if mon == 12 else date(year, mon + 1, 1)
    except ValueError:
        raise HTTPException(status_code=400, detail="month must be in YYYY-MM format")
    month = start.strftime("%Y-%m")

    # The employee is taken from the login, never from the request, so nobody can read another's pay.
    emp = db.query(models.Employee).filter(models.Employee.user_id == user.id).first()
    if not emp:
        return {"linked": False, "month": month}

    attendance = db.query(models.Attendance).filter(
        models.Attendance.employee_id == emp.id,
        models.Attendance.date >= start,
        models.Attendance.date < end,
    ).order_by(models.Attendance.date).all()
    payments = db.query(models.SalaryPayment).filter(
        models.SalaryPayment.employee_id == emp.id, models.SalaryPayment.month == month,
    ).order_by(models.SalaryPayment.paid_at.desc()).all()
    advances = db.query(models.EmployeeAdvance).filter(
        models.EmployeeAdvance.employee_id == emp.id
    ).order_by(models.EmployeeAdvance.given_at.desc()).all()

    return {
        "linked": True,
        "month": month,
        "payroll": payroll_row(db, emp, month, start, end, workday_hours_setting(db)),
        "attendance": [schemas.AttendanceOut.model_validate(a) for a in attendance],
        "payments": [schemas.SalaryPaymentOut.model_validate(p) for p in payments],
        "advances": [schemas.AdvanceOut.model_validate(a) for a in advances],
        "advance": advance_totals(db, emp.id),
    }
