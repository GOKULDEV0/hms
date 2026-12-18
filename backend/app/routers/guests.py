from fastapi import APIRouter, Depends, HTTPException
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
    if q:
        query = query.filter(models.Guest.full_name.ilike(f"%{q}%"))
    return query.order_by(models.Guest.id.desc()).all()


@router.post("", response_model=schemas.GuestOut)
def create_guest(payload: schemas.GuestCreate, db: Session = Depends(get_db), _=Depends(_GUEST_ROLES)):
    _check_company(db, payload.company_id)
    guest = models.Guest(**payload.model_dump(), created_at=hotel_now())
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
    if "company_id" in data:
        _check_company(db, data["company_id"])
    for key, value in data.items():
        setattr(guest, key, value)
    db.commit()
    db.refresh(guest)
    return guest
