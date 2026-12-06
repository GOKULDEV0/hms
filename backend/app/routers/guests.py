from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user

router = APIRouter(prefix="/api/guests", tags=["guests"])


@router.get("", response_model=list[schemas.GuestOut])
def list_guests(q: str | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Guest)
    if q:
        query = query.filter(models.Guest.full_name.ilike(f"%{q}%"))
    return query.order_by(models.Guest.id.desc()).all()


@router.post("", response_model=schemas.GuestOut)
def create_guest(payload: schemas.GuestCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    guest = models.Guest(**payload.model_dump())
    db.add(guest)
    db.commit()
    db.refresh(guest)
    return guest


@router.get("/{guest_id}", response_model=schemas.GuestOut)
def get_guest(guest_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    guest = db.query(models.Guest).filter(models.Guest.id == guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    return guest


@router.put("/{guest_id}", response_model=schemas.GuestOut)
def update_guest(guest_id: int, payload: schemas.GuestUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    guest = db.query(models.Guest).filter(models.Guest.id == guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(guest, key, value)
    db.commit()
    db.refresh(guest)
    return guest
