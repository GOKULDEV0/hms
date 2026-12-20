from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/guests", tags=["guests"])

_GUEST_ROLES = require_roles("admin", "manager", "receptionist")


def _check_company(db: Session, company_id: int | None):
    if company_id is not None and not db.query(models.Company).filter(models.Company.id == company_id).first():
        raise HTTPException(status_code=404, detail="Company not found")


@router.get("", response_model=list[schemas.GuestOut])
def list_guests(q: str | None = None, db: Session = Depends(get_db), _=Depends(_GUEST_ROLES)):
    query = db.query(models.Guest)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        query = query.filter(or_(
            models.Guest.full_name.ilike(pat),
            models.Guest.phone.ilike(pat),
            models.Guest.email.ilike(pat),
            models.Guest.id_proof_number.ilike(pat),
        ))
    return query.order_by(models.Guest.id.desc()).all()


@router.post("", response_model=schemas.GuestOut)
def create_guest(payload: schemas.GuestCreate, db: Session = Depends(get_db), _=Depends(_GUEST_ROLES)):
    name = (payload.full_name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Guest name is required")
    _check_company(db, payload.company_id)
    data = payload.model_dump()
    data["full_name"] = name
    guest = models.Guest(**data, created_at=hotel_now())
    db.add(guest)
    db.commit()
    db.refresh(guest)
    return guest


@router.get("/{guest_id}", response_model=schemas.GuestOut)
def get_guest(guest_id: int, db: Session = Depends(get_db), _=Depends(_GUEST_ROLES)):
    guest = db.query(models.Guest).filter(models.Guest.id == guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    return guest


@router.put("/{guest_id}", response_model=schemas.GuestOut)
def update_guest(guest_id: int, payload: schemas.GuestUpdate, db: Session = Depends(get_db), _=Depends(_GUEST_ROLES)):
    guest = db.query(models.Guest).filter(models.Guest.id == guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    data = payload.model_dump(exclude_unset=True)
    if "full_name" in data:
        name = (data["full_name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Guest name cannot be blank")
        data["full_name"] = name
    if "company_id" in data:
        _check_company(db, data["company_id"])
    for key, value in data.items():
        setattr(guest, key, value)
    db.commit()
    db.refresh(guest)
    return guest


@router.delete("/{guest_id}")
def delete_guest(
    guest_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    guest = db.query(models.Guest).filter(models.Guest.id == guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    booking_count = db.query(models.Booking).filter(models.Booking.guest_id == guest_id).count()
    co_guest_count = db.query(models.BookingGuest).filter(models.BookingGuest.guest_id == guest_id).count()
    if booking_count > 0 or co_guest_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete guest with {booking_count + co_guest_count} booking link(s) on record.",
        )
    db.query(models.GuestFeedback).filter(models.GuestFeedback.guest_id == guest_id).delete(synchronize_session=False)
    db.delete(guest)
    db.commit()
    return {"ok": True}
