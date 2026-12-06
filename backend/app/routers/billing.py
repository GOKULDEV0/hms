from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..billing_logic import recompute_bill, bill_for_booking

router = APIRouter(prefix="/api/bills", tags=["billing"])


def _get_bill_for_booking(db: Session, booking_id: int) -> models.Bill:
    bill = db.query(models.Bill).filter(models.Bill.booking_id == booking_id).first()
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found for this booking")
    return bill


@router.get("", response_model=list[schemas.BillSummaryOut])
def list_bills(status: str | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Bill)
    if status:
        query = query.filter(models.Bill.status == status)
    bills = query.order_by(models.Bill.id.desc()).all()

    result = []
    for bill in bills:
        booking = bill.booking
        result.append(schemas.BillSummaryOut(
            bill_id=bill.id,
            booking_id=booking.id,
            booking_code=booking.booking_code,
            guest_name=booking.guest.full_name,
            house_name=booking.house.name,
            check_in_date=booking.check_in_date,
            check_out_date=booking.check_out_date,
            total_amount=bill.total_amount,
            balance_due=bill.balance_due,
            status=bill.status,
            billed_to=bill.billed_to,
            company_name=bill.company_name,
        ))
    return result


@router.get("/booking/{booking_id}", response_model=schemas.BillOut)
def get_bill(booking_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    return _get_bill_for_booking(db, booking_id)


@router.get("/booking/{booking_id}/room-service", response_model=list[schemas.OrderOut])
def room_service_orders(booking_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    """Restaurant orders charged to this bill (all rooms of a unified group share one bill)."""
    from .restaurant import _order_to_out

    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    bill = bill_for_booking(db, booking)
    if not bill:
        return []
    scope = [bill.booking]
    if bill.booking.group_code and bill.booking.bill_mode == "unified":
        scope = db.query(models.Booking).filter(models.Booking.group_code == bill.booking.group_code).all()
    orders = (
        db.query(models.RestaurantOrder)
        .filter(models.RestaurantOrder.booking_id.in_([b.id for b in scope]))
        .order_by(models.RestaurantOrder.id.desc())
        .all()
    )
    return [_order_to_out(o) for o in orders]


@router.put("/booking/{booking_id}", response_model=schemas.BillOut)
def update_bill(booking_id: int, payload: schemas.BillUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    bill = _get_bill_for_booking(db, booking_id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("billed_to") == models.BillTo.company and not bill.booking.guest.company_id:
        raise HTTPException(status_code=400, detail="This guest has no company on file to bill")
    room_charges = data.pop("room_charges", None)
    if room_charges is not None:
        if bill.is_group_bill:
            raise HTTPException(status_code=400, detail="This is a unified bill; its room charges are the total of all rooms")
        if room_charges < 0:
            raise HTTPException(status_code=400, detail="Room charges cannot be negative")
        stay = bill.booking
        stay.stay_amount = round(room_charges, 2)
        nights = max((stay.check_out_date - stay.check_in_date).days, 1)
        stay.price_per_night = round(room_charges / nights, 2)
    for field, value in data.items():
        setattr(bill, field, value)
    recompute_bill(db, bill, bill.booking)
    db.commit()
    db.refresh(bill)
    return bill


@router.post("/booking/{booking_id}/payments", response_model=schemas.BillOut)
def add_payment(booking_id: int, payload: schemas.PaymentCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    bill = _get_bill_for_booking(db, booking_id)
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")
    payment = models.Payment(bill_id=bill.id, amount=payload.amount, mode=payload.mode, reference=payload.reference)
    db.add(payment)
    db.flush()
    db.refresh(bill)
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    db.commit()
    db.refresh(bill)
    return bill
