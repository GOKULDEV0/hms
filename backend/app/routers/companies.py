from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/companies", tags=["companies"])

_READ_ROLES = require_roles("admin", "manager", "receptionist")
_WRITE_ROLES = require_roles("admin", "manager")


def _validate_company_fields(discount: float | None, credit_limit: float | None, due_days: int | None):
    if discount is not None and (discount < 0 or discount > 100):
        raise HTTPException(status_code=400, detail="Discount percent must be between 0 and 100")
    if credit_limit is not None and credit_limit < 0:
        raise HTTPException(status_code=400, detail="Credit limit cannot be negative")
    if due_days is not None and due_days < 0:
        raise HTTPException(status_code=400, detail="Payment due days cannot be negative")


@router.get("", response_model=list[schemas.CompanyOut])
def list_companies(db: Session = Depends(get_db), _=Depends(_READ_ROLES)):
    return db.query(models.Company).order_by(models.Company.name).all()


@router.post("", response_model=schemas.CompanyOut)
def create_company(payload: schemas.CompanyCreate, db: Session = Depends(get_db), _=Depends(_WRITE_ROLES)):
    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Company name is required")
    _validate_company_fields(payload.default_discount_percent, payload.credit_limit, payload.payment_due_days)
    data = payload.model_dump()
    data["name"] = name
    company = models.Company(**data, created_at=hotel_now())
    db.add(company)
    db.commit()
    db.refresh(company)
    return company


@router.get("/{company_id}", response_model=schemas.CompanyOut)
def get_company(company_id: int, db: Session = Depends(get_db), _=Depends(_READ_ROLES)):
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    return company


@router.put("/{company_id}", response_model=schemas.CompanyOut)
def update_company(company_id: int, payload: schemas.CompanyUpdate, db: Session = Depends(get_db), _=Depends(_WRITE_ROLES)):
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Company name cannot be blank")
        data["name"] = name
    _validate_company_fields(data.get("default_discount_percent"), data.get("credit_limit"), data.get("payment_due_days"))
    for field, value in data.items():
        setattr(company, field, value)
    db.commit()
    db.refresh(company)
    return company


@router.delete("/{company_id}")
def delete_company(company_id: int, db: Session = Depends(get_db), _=Depends(_WRITE_ROLES)):
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    linked_guest = db.query(models.Guest).filter(models.Guest.company_id == company_id).first()
    if linked_guest:
        raise HTTPException(status_code=400, detail="Cannot delete a company that has guests linked to it")
    db.delete(company)
    db.commit()
    return {"ok": True}


@router.post("/{company_id}/rates", response_model=schemas.CompanyOut)
def upsert_rate(company_id: int, payload: schemas.CompanyRateCreate, db: Session = Depends(get_db), _=Depends(_WRITE_ROLES)):
    _validate_company_fields(payload.discount_percent, None, None)
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    house = db.query(models.House).filter(models.House.id == payload.house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")

    rate = db.query(models.CompanyRate).filter(
        models.CompanyRate.company_id == company_id,
        models.CompanyRate.house_id == payload.house_id,
    ).first()
    if rate:
        rate.discount_percent = payload.discount_percent
    else:
        db.add(models.CompanyRate(
            company_id=company_id,
            house_id=payload.house_id,
            discount_percent=payload.discount_percent,
        ))
    db.commit()
    db.refresh(company)
    return company


@router.put("/{company_id}/rates/{rate_id}", response_model=schemas.CompanyOut)
def update_rate(company_id: int, rate_id: int, payload: schemas.CompanyRateCreate, db: Session = Depends(get_db), _=Depends(_WRITE_ROLES)):
    _validate_company_fields(payload.discount_percent, None, None)
    rate = db.query(models.CompanyRate).filter(
        models.CompanyRate.id == rate_id, models.CompanyRate.company_id == company_id
    ).first()
    if not rate:
        raise HTTPException(status_code=404, detail="Rate not found")
    rate.discount_percent = payload.discount_percent
    db.commit()
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    return company


@router.delete("/{company_id}/rates/{rate_id}", response_model=schemas.CompanyOut)
def delete_rate(company_id: int, rate_id: int, db: Session = Depends(get_db), _=Depends(_WRITE_ROLES)):
    rate = db.query(models.CompanyRate).filter(
        models.CompanyRate.id == rate_id, models.CompanyRate.company_id == company_id
    ).first()
    if not rate:
        raise HTTPException(status_code=404, detail="Rate not found")
    db.delete(rate)
    db.commit()
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    return company
