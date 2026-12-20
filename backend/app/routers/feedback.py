from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import require_roles
from ..models import GuestFeedback, Guest, Booking
from ..schemas import GuestFeedbackCreate, GuestFeedbackUpdate, GuestFeedbackOut
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/feedback", tags=["feedback"])

_ROLES = ("admin", "manager", "receptionist")


def _to_out(fb: GuestFeedback) -> GuestFeedbackOut:
    return GuestFeedbackOut(
        id=fb.id,
        guest_id=fb.guest_id,
        guest_name=fb.guest.full_name if fb.guest else None,
        booking_id=fb.booking_id,
        booking_code=fb.booking.booking_code if fb.booking else None,
        rating=fb.rating,
        comments=fb.comments,
        created_at=fb.created_at,
    )


@router.get("", response_model=List[GuestFeedbackOut])
def list_feedback(
    guest_id: Optional[int] = Query(None),
    booking_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    _=Depends(require_roles(*_ROLES)),
):
    q = db.query(GuestFeedback)
    if guest_id is not None:
        q = q.filter(GuestFeedback.guest_id == guest_id)
    if booking_id is not None:
        q = q.filter(GuestFeedback.booking_id == booking_id)
    rows = q.order_by(GuestFeedback.created_at.desc(), GuestFeedback.id.desc()).all()
    return [_to_out(r) for r in rows]


@router.post("", response_model=GuestFeedbackOut, status_code=201)
def create_feedback(
    payload: GuestFeedbackCreate,
    db: Session = Depends(get_db),
    _=Depends(require_roles(*_ROLES)),
):
    guest = db.query(Guest).filter(Guest.id == payload.guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    if payload.rating < 1 or payload.rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be between 1 and 5")
    if payload.booking_id is not None:
        booking = db.query(Booking).filter(Booking.id == payload.booking_id).first()
        if not booking:
            raise HTTPException(status_code=404, detail="Booking not found")
    fb = GuestFeedback(
        guest_id=payload.guest_id,
        booking_id=payload.booking_id,
        rating=payload.rating,
        comments=(payload.comments or "").strip() or None,
        created_at=hotel_now(),
    )
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return _to_out(fb)


@router.put("/{feedback_id}", response_model=GuestFeedbackOut)
def update_feedback(
    feedback_id: int,
    payload: GuestFeedbackUpdate,
    db: Session = Depends(get_db),
    _=Depends(require_roles(*_ROLES)),
):
    fb = db.query(GuestFeedback).filter(GuestFeedback.id == feedback_id).first()
    if not fb:
        raise HTTPException(status_code=404, detail="Feedback not found")
    fields = payload.model_fields_set
    if "rating" in fields:
        if payload.rating is None or payload.rating < 1 or payload.rating > 5:
            raise HTTPException(status_code=400, detail="Rating must be between 1 and 5")
        fb.rating = payload.rating
    if "comments" in fields:
        fb.comments = (payload.comments or "").strip() or None
    if "booking_id" in fields:
        if payload.booking_id is not None:
            booking = db.query(Booking).filter(Booking.id == payload.booking_id).first()
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")
        fb.booking_id = payload.booking_id
    db.commit()
    db.refresh(fb)
    return _to_out(fb)


@router.delete("/{feedback_id}")
def delete_feedback(
    feedback_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    fb = db.query(GuestFeedback).filter(GuestFeedback.id == feedback_id).first()
    if not fb:
        raise HTTPException(status_code=404, detail="Feedback not found")
    db.delete(fb)
    db.commit()
    return {"ok": True}
