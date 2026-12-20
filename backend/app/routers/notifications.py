from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..timeutil import hotel_now, hotel_today
from .inventory import _current_stock

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

AUTO_TYPES = ["checkout_due", "pending_due", "task_pending", "maintenance_pending", "low_stock"]


def _upsert(db: Session, ntype: str, related_id: int, message: str):
    existing = db.query(models.Notification).filter(
        models.Notification.type == ntype,
        models.Notification.related_id == related_id,
    ).first()
    if existing:
        existing.message = message
    else:
        db.add(models.Notification(
            type=ntype, related_id=related_id, message=message, is_read=False, created_at=hotel_now()
        ))


def _sync(db: Session):
    today = hotel_today()
    active_keys = set()

    bookings = db.query(models.Booking).filter(
        models.Booking.check_out_date <= today,
        models.Booking.status == models.BookingStatus.checked_in,
    ).all()
    for b in bookings:
        active_keys.add(("checkout_due", b.id))
        label = "Checkout overdue" if b.check_out_date < today else "Checkout due today"
        _upsert(db, "checkout_due", b.id, f"{label}: {b.booking_code} · {b.guest.full_name} ({b.house.name})")

    bills = db.query(models.Bill).join(models.Booking).filter(
        models.Bill.balance_due > 0,
        models.Booking.status != models.BookingStatus.cancelled,
    ).all()
    for bill in bills:
        active_keys.add(("pending_due", bill.id))
        _upsert(db, "pending_due", bill.id,
                f"Pending due ₹{bill.balance_due:.2f} · {bill.booking.booking_code} ({bill.booking.guest.full_name})")

    tasks = db.query(models.HousekeepingTask).filter(
        models.HousekeepingTask.status != models.HousekeepingStatus.done
    ).all()
    for t in tasks:
        active_keys.add(("task_pending", t.id))
        _upsert(db, "task_pending", t.id, f"Housekeeping pending: {t.space.name} ({t.space.house.name})")

    reqs = db.query(models.MaintenanceRequest).filter(
        models.MaintenanceRequest.status != models.MaintenanceStatus.resolved
    ).all()
    for r in reqs:
        active_keys.add(("maintenance_pending", r.id))
        _upsert(db, "maintenance_pending", r.id, f"Maintenance pending: {r.space.name} — {r.issue}")

    items = db.query(models.InventoryItem).all()
    for i in items:
        stock = _current_stock(db, i.id)
        if stock < i.min_threshold:
            active_keys.add(("low_stock", i.id))
            _upsert(db, "low_stock", i.id, f"Low stock: {i.name} ({stock} {i.unit or ''} left, min {i.min_threshold})")

    stale = db.query(models.Notification).filter(models.Notification.type.in_(AUTO_TYPES)).all()
    for n in stale:
        if (n.type, n.related_id) not in active_keys:
            db.delete(n)

    db.commit()


@router.get("", response_model=list[schemas.NotificationOut])
def list_notifications(
    unread_only: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    _sync(db)
    query = db.query(models.Notification)
    if current_user.role == models.UserRole.housekeeping:
        query = query.filter(models.Notification.type != "pending_due")
    if unread_only:
        query = query.filter(models.Notification.is_read == False)  # noqa: E712
    return query.order_by(models.Notification.is_read.asc(), models.Notification.created_at.desc()).all()


@router.patch("/{notification_id}/read", response_model=schemas.NotificationOut)
def mark_read(notification_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    n = db.query(models.Notification).filter(models.Notification.id == notification_id).first()
    if not n or (current_user.role == models.UserRole.housekeeping and n.type == "pending_due"):
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    db.refresh(n)
    return n


@router.post("/mark-all-read")
def mark_all_read(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    q = db.query(models.Notification).filter(models.Notification.is_read == False)  # noqa: E712
    if current_user.role == models.UserRole.housekeeping:
        q = q.filter(models.Notification.type != "pending_due")
    count = q.update({models.Notification.is_read: True})
    db.commit()
    return {"marked": count}


@router.delete("/{notification_id}")
def delete_notification(notification_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    n = db.query(models.Notification).filter(models.Notification.id == notification_id).first()
    if not n or (current_user.role == models.UserRole.housekeeping and n.type == "pending_due"):
        raise HTTPException(status_code=404, detail="Notification not found")
    db.delete(n)
    db.commit()
    return {"ok": True}
