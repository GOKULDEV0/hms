from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..service_logic import DAILY_SERVICES, run_auto_assign, sync_daily_services
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/services", tags=["services"])


def _linked_employee_id(db: Session, user: models.User) -> int | None:
    emp = db.query(models.Employee.id).filter(models.Employee.user_id == user.id).first()
    return emp[0] if emp else None


@router.get("/daily")
def daily_list(on_date: date | None = None, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    on_date = on_date or hotel_now().date()
    sync_daily_services(db, on_date)
    # Also run auto-assign once per morning if past auto_assign_time.
    try:
        run_auto_assign(db, hotel_now().date(), force=False)
    except Exception:
        db.rollback()

    query = db.query(models.ServiceLog).filter(models.ServiceLog.service_date == on_date)
    if current_user.role == models.UserRole.housekeeping:
        emp_id = _linked_employee_id(db, current_user)
        if emp_id is None:
            return {"date": on_date.isoformat(), "counts": {svc: {"total": 0, "done": 0} for svc in DAILY_SERVICES}, "items": []}
        query = query.filter(models.ServiceLog.assigned_to == emp_id)

    logs = query.order_by(models.ServiceLog.id).all()
    counts = {svc: {"total": 0, "done": 0} for svc in DAILY_SERVICES}
    items = []
    for log in logs:
        bucket = counts.setdefault(log.service_type, {"total": 0, "done": 0})
        bucket["total"] += 1
        if log.done:
            bucket["done"] += 1
        items.append({
            "id": log.id,
            "service_type": log.service_type,
            "service_date": log.service_date.isoformat(),
            "done": bool(log.done),
            "house_id": log.space.house_id,
            "house_name": log.space.house.name,
            "space_name": log.space.name,
            "booking_code": log.booking.booking_code,
            "guest_name": log.booking.guest.full_name,
            "assigned_to": log.assigned_to,
            "assigned_name": log.employee.full_name if log.employee else None,
        })
    return {"date": on_date.isoformat(), "counts": counts, "items": items}


@router.patch("/daily/{log_id}")
def mark_daily(
    log_id: int,
    payload: schemas.DailyServiceUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    log = db.query(models.ServiceLog).filter(models.ServiceLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Service entry not found")
    if current_user.role == models.UserRole.housekeeping:
        emp_id = _linked_employee_id(db, current_user)
        if emp_id is None or log.assigned_to != emp_id:
            raise HTTPException(status_code=403, detail="You can only update work assigned to you")
    if payload.done is not None:
        log.done = payload.done
    if "assigned_to" in payload.model_fields_set and current_user.role != models.UserRole.housekeeping:
        if payload.assigned_to is not None and not db.query(models.Employee).filter(models.Employee.id == payload.assigned_to).first():
            raise HTTPException(status_code=404, detail="Employee not found")
        log.assigned_to = payload.assigned_to
    db.commit()
    return {"ok": True}
