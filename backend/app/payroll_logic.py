from sqlalchemy import func
from sqlalchemy.orm import Session

from . import models


def advance_totals(db: Session, employee_id: int, exclude_payment_id: int | None = None) -> dict:
    """given / deducted / pending advance for one employee."""
    given = db.query(func.coalesce(func.sum(models.EmployeeAdvance.amount), 0)).filter(
        models.EmployeeAdvance.employee_id == employee_id
    ).scalar()
    query = db.query(func.coalesce(func.sum(models.SalaryPayment.advance_deducted), 0)).filter(
        models.SalaryPayment.employee_id == employee_id,
        models.SalaryPayment.advance_tracked == True,  # noqa: E712
    )
    if exclude_payment_id:
        query = query.filter(models.SalaryPayment.id != exclude_payment_id)
    deducted = query.scalar()
    return {"given": round(given, 2), "deducted": round(deducted, 2), "pending": round(given - deducted, 2)}
