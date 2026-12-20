from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..deps import require_roles

router = APIRouter(prefix="/api/outside-housekeeping", tags=["outside-housekeeping"])
_ADMIN = Depends(require_roles("admin", "manager"))


class WorkerIn(BaseModel):
    full_name: str
    phone: Optional[str] = None
    is_active: bool = True


class WorkerOut(WorkerIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class CleaningIn(BaseModel):
    work_date: date
    house_id: int
    worker_id: int
    amount: float
    is_paid: bool = False
    payment_mode: Optional[str] = None
    notes: Optional[str] = None


class CleaningOut(CleaningIn):
    id: int
    house_name: str
    worker_name: str
    worker_phone: Optional[str] = None


def _out(c: models.OutsideCleaning) -> CleaningOut:
    return CleaningOut(
        id=c.id, work_date=c.work_date, house_id=c.house_id, worker_id=c.worker_id,
        amount=c.amount, is_paid=bool(c.is_paid), payment_mode=c.payment_mode, notes=c.notes,
        house_name=c.house.name if c.house else "", worker_name=c.worker.full_name if c.worker else "",
        worker_phone=c.worker.phone if c.worker else None,
    )


def _validate(db: Session, data: CleaningIn):
    if data.amount < 0:
        raise HTTPException(status_code=400, detail="Amount cannot be negative")
    if not db.query(models.House.id).filter(models.House.id == data.house_id).first():
        raise HTTPException(status_code=400, detail="House not found")
    if not db.query(models.OutsideWorker.id).filter(models.OutsideWorker.id == data.worker_id).first():
        raise HTTPException(status_code=400, detail="Worker not found")


@router.get("/workers", response_model=list[WorkerOut])
def list_workers(db: Session = Depends(get_db), _=_ADMIN):
    return db.query(models.OutsideWorker).order_by(models.OutsideWorker.full_name).all()


@router.post("/workers", response_model=WorkerOut)
def create_worker(data: WorkerIn, db: Session = Depends(get_db), _=_ADMIN):
    if not data.full_name.strip():
        raise HTTPException(status_code=400, detail="Enter the worker's name")
    w = models.OutsideWorker(full_name=data.full_name.strip(), phone=(data.phone or "").strip() or None, is_active=data.is_active)
    db.add(w)
    db.commit()
    db.refresh(w)
    return w


@router.put("/workers/{worker_id}", response_model=WorkerOut)
def update_worker(worker_id: int, data: WorkerIn, db: Session = Depends(get_db), _=_ADMIN):
    w = db.query(models.OutsideWorker).filter(models.OutsideWorker.id == worker_id).first()
    if not w:
        raise HTTPException(status_code=404, detail="Worker not found")
    if not data.full_name.strip():
        raise HTTPException(status_code=400, detail="Enter the worker's name")
    w.full_name = data.full_name.strip()
    w.phone = (data.phone or "").strip() or None
    w.is_active = data.is_active
    db.commit()
    db.refresh(w)
    return w


@router.get("/entries", response_model=list[CleaningOut])
def list_entries(month: str, db: Session = Depends(get_db), _=_ADMIN):
    """Entries for a month given as YYYY-MM."""
    try:
        y, m = (int(p) for p in month.split("-"))
        start = date(y, m, 1)
        end = date(y + (m == 12), (m % 12) + 1, 1)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Month must look like 2026-12")
    rows = (
        db.query(models.OutsideCleaning)
        .filter(models.OutsideCleaning.work_date >= start, models.OutsideCleaning.work_date < end)
        .order_by(models.OutsideCleaning.work_date.desc(), models.OutsideCleaning.id.desc())
        .all()
    )
    return [_out(c) for c in rows]


@router.post("/entries", response_model=CleaningOut)
def create_entry(data: CleaningIn, db: Session = Depends(get_db), _=_ADMIN):
    _validate(db, data)
    c = models.OutsideCleaning(**data.model_dump())
    db.add(c)
    db.commit()
    db.refresh(c)
    return _out(c)


@router.put("/entries/{entry_id}", response_model=CleaningOut)
def update_entry(entry_id: int, data: CleaningIn, db: Session = Depends(get_db), _=_ADMIN):
    c = db.query(models.OutsideCleaning).filter(models.OutsideCleaning.id == entry_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Entry not found")
    _validate(db, data)
    for k, v in data.model_dump().items():
        setattr(c, k, v)
    db.commit()
    db.refresh(c)
    return _out(c)


@router.delete("/entries/{entry_id}")
def delete_entry(entry_id: int, db: Session = Depends(get_db), _=_ADMIN):
    c = db.query(models.OutsideCleaning).filter(models.OutsideCleaning.id == entry_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Entry not found")
    db.delete(c)
    db.commit()
    return {"ok": True}
