from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user

router = APIRouter(prefix="/api/companies", tags=["companies"])


@router.get("", response_model=list[schemas.CompanyOut])
def list_companies(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.Company).order_by(models.Company.name).all()


@router.post("", response_model=schemas.CompanyOut)
def create_company(payload: schemas.CompanyCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company = models.Company(**payload.model_dump())
    db.add(company)
    db.commit()
    db.refresh(company)
    return company


@router.get("/{company_id}", response_model=schemas.CompanyOut)
def get_company(company_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    return company


@router.put("/{company_id}", response_model=schemas.CompanyOut)
def update_company(company_id: int, payload: schemas.CompanyUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(company, field, value)
    db.commit()
    db.refresh(company)
    return company


@router.delete("/{company_id}")
def delete_company(company_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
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
def upsert_rate(company_id: int, payload: schemas.CompanyRateCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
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


@router.delete("/{company_id}/rates/{rate_id}", response_model=schemas.CompanyOut)
def delete_rate(company_id: int, rate_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    rate = db.query(models.CompanyRate).filter(
        models.CompanyRate.id == rate_id, models.CompanyRate.company_id == company_id
    ).first()
    if not rate:
        raise HTTPException(status_code=404, detail="Rate not found")
    db.delete(rate)
    db.commit()
    company = db.query(models.Company).filter(models.Company.id == company_id).first()
    return company
