from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles
from ..billing_logic import recompute_bill, bill_for_booking
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/bills", tags=["billing"])

_BILLING_ROLES = require_roles("admin", "manager", "receptionist")


def _get_bill_for_booking(db: Session, booking_id: int, lock: bool = False) -> models.Bill:
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    bill = bill_for_booking(db, booking)
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found for this booking")
    if lock:
        bill = db.query(models.Bill).filter(models.Bill.id == bill.id).with_for_update().first()
    return bill


@router.get("", response_model=list[schemas.BillSummaryOut])
def list_bills(status: models.BillStatus | None = None, db: Session = Depends(get_db), _=Depends(_BILLING_ROLES)):
    query = db.query(models.Bill)
    if status:
        query = query.filter(models.Bill.status == status)
    bills = query.order_by(models.Bill.id.desc()).all()

    result = []
    for bill in bills:
        booking = bill.booking
        if status in (models.BillStatus.due, models.BillStatus.partial) and booking.status == models.BookingStatus.cancelled and not bill.is_group_bill:
            continue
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
def get_bill(booking_id: int, db: Session = Depends(get_db), _=Depends(_BILLING_ROLES)):
    return _get_bill_for_booking(db, booking_id)


@router.get("/booking/{booking_id}/room-service", response_model=list[schemas.OrderOut])
def room_service_orders(booking_id: int, db: Session = Depends(get_db), _=Depends(_BILLING_ROLES)):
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
def update_bill(booking_id: int, payload: schemas.BillUpdate, db: Session = Depends(get_db), _=Depends(_BILLING_ROLES)):
    bill = _get_bill_for_booking(db, booking_id, lock=True)
    if bill.booking.status == models.BookingStatus.cancelled and not bill.is_group_bill:
        raise HTTPException(status_code=400, detail="Cannot edit the bill of a cancelled booking")
    data = payload.model_dump(exclude_unset=True)
    if "billed_to" in data:
        if data["billed_to"] is None:
            raise HTTPException(status_code=400, detail="billed_to cannot be empty")
        if data["billed_to"] == models.BillTo.company and not bill.booking.guest.company_id:
            raise HTTPException(status_code=400, detail="This guest has no company on file to bill")
    for numeric_field in ("extra_charges", "discount_amount", "advance_paid"):
        if numeric_field in data:
            val = 0.0 if data[numeric_field] is None else data[numeric_field]
            if val < 0:
                raise HTTPException(status_code=400, detail=f"{numeric_field} cannot be negative")
            data[numeric_field] = round(val, 2)
    if "tax_percent" in data:
        tax = 0.0 if data["tax_percent"] is None else data["tax_percent"]
        if tax < 0 or tax > 100:
            raise HTTPException(status_code=400, detail="tax_percent must be between 0 and 100")
        data["tax_percent"] = round(tax, 2)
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
def add_payment(booking_id: int, payload: schemas.PaymentCreate, db: Session = Depends(get_db), _=Depends(_BILLING_ROLES)):
    bill = _get_bill_for_booking(db, booking_id, lock=True)
    if bill.booking.status == models.BookingStatus.cancelled and not bill.is_group_bill:
        raise HTTPException(status_code=400, detail="Cannot add a payment to a cancelled booking")
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    if bill.balance_due <= 0:
        raise HTTPException(status_code=400, detail="This bill is already fully paid")
    if payload.amount > bill.balance_due + 0.01:
        raise HTTPException(
            status_code=400,
            detail=f"Payment exceeds balance due ({bill.balance_due:.2f})",
        )
    payment = models.Payment(
        bill_id=bill.id,
        amount=round(payload.amount, 2),
        mode=payload.mode,
        reference=payload.reference,
        notes=(payload.notes or "").strip() or None,
        paid_at=payload.paid_at or hotel_now(),
    )
    db.add(payment)
    db.flush()
    db.refresh(bill)
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    db.commit()
    db.refresh(bill)
    return bill


@router.put("/payments/{payment_id}", response_model=schemas.BillOut)
def update_payment(
    payment_id: int,
    payload: schemas.PaymentUpdate,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    payment = db.query(models.Payment).filter(models.Payment.id == payment_id).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    bill = db.query(models.Bill).filter(models.Bill.id == payment.bill_id).with_for_update().first()
    fields = payload.model_fields_set
    if "amount" in fields:
        if payload.amount is None or payload.amount <= 0:
            raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")
        other_paid = (bill.advance_paid or 0) + sum(p.amount for p in bill.payments if p.id != payment.id)
        max_allowed = round((bill.total_amount or 0) - other_paid, 2)
        if payload.amount > max_allowed + 0.01:
            raise HTTPException(status_code=400, detail=f"Payment exceeds remaining balance ({max_allowed:.2f})")
        payment.amount = round(payload.amount, 2)
    if "mode" in fields and payload.mode is not None:
        payment.mode = payload.mode
    if "reference" in fields:
        payment.reference = (payload.reference or "").strip() or None
    if "notes" in fields:
        payment.notes = (payload.notes or "").strip() or None
    if "paid_at" in fields and payload.paid_at is not None:
        payment.paid_at = payload.paid_at
    db.flush()
    db.refresh(bill)
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    db.commit()
    db.refresh(bill)
    return bill


@router.delete("/payments/{payment_id}", response_model=schemas.BillOut)
def delete_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    payment = db.query(models.Payment).filter(models.Payment.id == payment_id).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    bill = db.query(models.Bill).filter(models.Bill.id == payment.bill_id).with_for_update().first()
    db.delete(payment)
    db.flush()
    db.refresh(bill)
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    db.commit()
    db.refresh(bill)
    return bill
