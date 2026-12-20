from sqlalchemy.orm import Session

from . import models


def _stay_charge(booking: models.Booking) -> float:
    """Room charge is the stay amount typed in at booking time. Older bookings without one
    fall back to the manually-entered nightly rate times nights stayed."""
    if booking.stay_amount is not None:
        return round(booking.stay_amount, 2)
    nights = max((booking.check_out_date - booking.check_in_date).days, 1)
    return round((booking.price_per_night or 0) * nights, 2)


def bill_for_booking(db: Session, booking: models.Booking) -> models.Bill | None:
    """The bill that carries a booking's charges. Rooms in a unified group share the group's one bill."""
    bill = db.query(models.Bill).filter(models.Bill.booking_id == booking.id).first()
    if bill or not booking.group_code or booking.bill_mode != "unified":
        return bill
    return (
        db.query(models.Bill)
        .join(models.Booking, models.Bill.booking_id == models.Booking.id)
        .filter(
            models.Booking.group_code == booking.group_code,
            models.Booking.bill_mode == "unified",
        )
        .first()
    )


def room_charges_for_booking(db: Session, booking: models.Booking) -> float:
    """A unified group bill carries the charges of every live room in its group; otherwise
    the booking's own stay charge is used."""
    if booking.group_code and booking.bill_mode == "unified":
        members = db.query(models.Booking).filter(
            models.Booking.group_code == booking.group_code,
            models.Booking.status != models.BookingStatus.cancelled,
        ).all()
        return round(sum(_stay_charge(m) for m in members), 2)
    return _stay_charge(booking)


def company_discount_percent_for_booking(db: Session, booking: models.Booking) -> float:
    """Negotiated discount % for the guest's company at this house, falling back to the
    company's default discount if no house-specific rate was set."""
    guest = booking.guest
    if not guest or not guest.company_id:
        return 0.0
    rate = db.query(models.CompanyRate).filter(
        models.CompanyRate.company_id == guest.company_id,
        models.CompanyRate.house_id == booking.house_id,
    ).first()
    if rate:
        return rate.discount_percent or 0.0
    company = guest.company
    return (company.default_discount_percent or 0.0) if company else 0.0


def apply_company_discount(db: Session, bill: models.Bill, booking: models.Booking) -> None:
    """Set the bill's discount from each live room guest's company rate, then recompute totals."""
    if booking.group_code and booking.bill_mode == "unified":
        members = db.query(models.Booking).filter(
            models.Booking.group_code == booking.group_code,
            models.Booking.status != models.BookingStatus.cancelled,
        ).all()
        discount = sum(
            _stay_charge(m) * company_discount_percent_for_booking(db, m) / 100
            for m in members
        )
        bill.discount_amount = round(discount, 2)
    else:
        pct = company_discount_percent_for_booking(db, booking)
        bill.discount_amount = round((bill.room_charges or 0) * pct / 100, 2) if pct else 0
    recompute_bill(db, bill, booking, refresh_room_charges=False)


def recompute_bill(db: Session, bill: models.Bill, booking: models.Booking, refresh_room_charges: bool = True) -> None:
    if refresh_room_charges:
        bill.room_charges = room_charges_for_booking(db, booking)

    room_charges = bill.room_charges or 0
    extra = bill.extra_charges or 0
    restaurant = bill.restaurant_charges or 0
    discount = bill.discount_amount or 0
    taxable = max(room_charges + extra + restaurant - discount, 0)
    bill.tax_amount = round(taxable * (bill.tax_percent or 0) / 100, 2)
    bill.total_amount = round(taxable + bill.tax_amount, 2)

    paid_total = (bill.advance_paid or 0) + sum(p.amount for p in bill.payments)
    bill.balance_due = round(bill.total_amount - paid_total, 2)

    if bill.balance_due <= 0 and (bill.total_amount > 0 or paid_total > 0):
        bill.status = models.BillStatus.paid
    elif paid_total > 0:
        bill.status = models.BillStatus.partial
    else:
        bill.status = models.BillStatus.due
