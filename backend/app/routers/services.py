from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..service_logic import DAILY_SERVICES, sync_daily_services
from ..timeutil import hotel_today

router = APIRouter(prefix="/api/services", tags=["services"])


@router.get("/daily")
def daily_list(on_date: date | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    on_date = on_date or hotel_today()
    sync_daily_services(db, on_date)
    logs = (
        db.query(models.ServiceLog)
        .filter(models.ServiceLog.service_date == on_date)
        .order_by(models.ServiceLog.id)
        .all()
    )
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
    _=Depends(get_current_user),
):
    log = db.query(models.ServiceLog).filter(models.ServiceLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Service entry not found")
    if payload.done is not None:
        log.done = payload.done
    if "assigned_to" in payload.model_fields_set:
        if payload.assigned_to is not None and not db.query(models.Employee).filter(models.Employee.id == payload.assigned_to).first():
            raise HTTPException(status_code=404, detail="Employee not found")
        log.assigned_to = payload.assigned_to
    db.commit()
    return {"ok": True}
