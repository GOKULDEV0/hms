import json
import random
import string
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import and_
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user, require_roles
from ..billing_logic import recompute_bill, apply_company_discount, bill_for_booking
from ..service_logic import CHECKOUT_SERVICE, room_services
from ..timeutil import hotel_now, hotel_today

router = APIRouter(prefix="/api/bookings", tags=["bookings"])

_FRONT_DESK_ROLES = require_roles("admin", "manager", "receptionist")


def _generate_booking_code(db: Session) -> str:
    prefix = f"BK{hotel_today().strftime('%y%m%d')}"
    for _ in range(20):
        code = f"{prefix}{''.join(random.choices(string.digits, k=5))}"
        if not db.query(models.Booking.id).filter(models.Booking.booking_code == code).first():
            return code
    return f"{prefix}{''.join(random.choices(string.digits, k=8))}"


def _generate_group_code(db: Session) -> str:
    prefix = f"GRP{hotel_today().strftime('%y%m%d')}"
    for _ in range(20):
        code = f"{prefix}{''.join(random.choices(string.digits, k=5))}"
        if not db.query(models.Booking.id).filter(models.Booking.group_code == code).first():
            return code
    return f"{prefix}{''.join(random.choices(string.digits, k=8))}"


def _active_bookings_overlapping(db: Session, house_id: int, check_in: date, check_out: date, exclude_booking_id: int | None = None):
    query = db.query(models.Booking).filter(
        models.Booking.house_id == house_id,
        models.Booking.status.in_([models.BookingStatus.booked, models.BookingStatus.checked_in]),
        models.Booking.check_in_date < check_out,
        models.Booking.check_out_date > check_in,
    )
    if exclude_booking_id:
        query = query.filter(models.Booking.id != exclude_booking_id)
    return query.all()


def _check_billed_to(guest: models.Guest, billed_to: models.BillTo) -> None:
    if billed_to == models.BillTo.company and not guest.company_id:
        raise HTTPException(status_code=400, detail=f"{guest.full_name} has no company on file to bill")


def _validate_additional_guests(db: Session, primary_guest_id: int, raw_ids: list[int] | None) -> list[int]:
    if not raw_ids:
        return []
    deduped = [gid for gid in dict.fromkeys(raw_ids) if gid != primary_guest_id]
    if not deduped:
        return []
    found = {row[0] for row in db.query(models.Guest.id).filter(models.Guest.id.in_(deduped)).all()}
    missing = [gid for gid in deduped if gid not in found]
    if missing:
        raise HTTPException(status_code=404, detail=f"Additional guest not found: {missing[0]}")
    return deduped


def _new_booking(db: Session, *, house_id: int, guest: models.Guest, booking_type, check_in: date, check_out: date,
                 space_ids: list[int], stay_amount: float | None = None, price_per_night: float | None = None,
                 additional_guest_ids: list[int] | None = None,
                 group_code: str | None = None, bill_mode: str | None = None,
                 billed_to: models.BillTo = models.BillTo.guest, own_bill: bool = True,
                 adults: int = 1, children: int = 0, notes: str | None = None,
                 created_by: int | None = None) -> models.Booking:
    """Adds one booking (its rooms, co-guests, and its bill when own_bill) to the session. Does not commit."""
    nights = max((check_out - check_in).days, 1)
    if stay_amount is not None:
        if stay_amount < 0:
            raise HTTPException(status_code=400, detail="Stay amount cannot be negative")
        if price_per_night is not None:
            if price_per_night < 0:
                raise HTTPException(status_code=400, detail="Price per night cannot be negative")
        else:
            price_per_night = round(stay_amount / nights, 2)
    elif price_per_night is not None:
        if price_per_night < 0:
            raise HTTPException(status_code=400, detail="Price per night cannot be negative")
        stay_amount = round(price_per_night * nights, 2)

    extra_guest_ids = _validate_additional_guests(db, guest.id, additional_guest_ids)

    booking = models.Booking(
        booking_code=_generate_booking_code(db),
        guest_id=guest.id,
        house_id=house_id,
        booking_type=booking_type,
        check_in_date=check_in,
        check_out_date=check_out,
        price_per_night=price_per_night,
        stay_amount=stay_amount,
        group_code=group_code,
        bill_mode=bill_mode,
        adults=max(adults or 1, 1 + len(extra_guest_ids)),
        children=max(children or 0, 0),
        notes=(notes or "").strip() or None,
        status=models.BookingStatus.booked,
        created_by=created_by,
        created_at=hotel_now(),
    )
    db.add(booking)
    db.flush()

    for sid in space_ids:
        db.add(models.BookingSpace(booking_id=booking.id, space_id=sid))
    for gid in extra_guest_ids:
        db.add(models.BookingGuest(booking_id=booking.id, guest_id=gid))
    db.flush()
    db.refresh(booking)

    if own_bill:
        bill = models.Bill(booking_id=booking.id, billed_to=billed_to, created_at=hotel_now())
        db.add(bill)
        db.flush()
        recompute_bill(db, bill, booking)
        apply_company_discount(db, bill, booking)
    return booking


@router.post("", response_model=schemas.BookingOut)
def create_booking(
    payload: schemas.BookingCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(_FRONT_DESK_ROLES),
):
    house = db.query(models.House).filter(models.House.id == payload.house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    guest = db.query(models.Guest).filter(models.Guest.id == payload.guest_id).first()
    if not guest:
        raise HTTPException(status_code=404, detail="Guest not found")
    if payload.check_out_date <= payload.check_in_date:
        raise HTTPException(status_code=400, detail="Check-out date must be after check-in date")

    overlapping = _active_bookings_overlapping(db, payload.house_id, payload.check_in_date, payload.check_out_date)
    bookable_room_ids = [s.id for s in house.spaces if s.kind == models.SpaceKind.room and s.is_bookable]

    if payload.booking_type == models.BookingType.whole_house:
        if not bookable_room_ids:
            raise HTTPException(status_code=400, detail="This house has no bookable rooms")
        if overlapping:
            raise HTTPException(status_code=409, detail="This house already has a booking in that date range")
        space_ids = bookable_room_ids
    else:
        if not payload.space_ids:
            raise HTTPException(status_code=400, detail="Select at least one room")
        valid_room_ids = set(bookable_room_ids)
        for sid in payload.space_ids:
            if sid not in valid_room_ids:
                raise HTTPException(status_code=400, detail=f"Room {sid} is not a bookable room in this house")

        # block if any overlapping booking is whole_house, or shares a requested room
        for b in overlapping:
            if b.booking_type == models.BookingType.whole_house:
                raise HTTPException(status_code=409, detail="The whole house is already booked for that date range")
            taken_ids = {bs.space_id for bs in b.spaces}
            if taken_ids.intersection(payload.space_ids):
                raise HTTPException(status_code=409, detail="One or more selected rooms are already booked for that date range")
        space_ids = list(dict.fromkeys(payload.space_ids))

    billed_to = payload.billed_to or models.BillTo.guest
    _check_billed_to(guest, billed_to)
    booking = _new_booking(
        db, house_id=payload.house_id, guest=guest, booking_type=payload.booking_type,
        check_in=payload.check_in_date, check_out=payload.check_out_date, space_ids=space_ids,
        stay_amount=payload.stay_amount, price_per_night=payload.price_per_night,
        additional_guest_ids=payload.additional_guest_ids, billed_to=billed_to,
        adults=payload.adults, children=payload.children, notes=payload.notes,
        created_by=current_user.id,
    )
    db.commit()
    db.refresh(booking)
    return _with_details(booking)


@router.post("/group", response_model=list[schemas.BookingOut])
def create_group_booking(
    payload: schemas.BookingGroupCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(_FRONT_DESK_ROLES),
):
    """A whole-house booking entered as one booking per room, each with its own guest.
    Unified: one bill for all rooms, billed to the first room's guest (or its company).
    Separate: one bill per room."""
    house = db.query(models.House).filter(models.House.id == payload.house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    if payload.check_out_date <= payload.check_in_date:
        raise HTTPException(status_code=400, detail="Check-out date must be after check-in date")
    if not payload.rooms:
        raise HTTPException(status_code=400, detail="Add at least one room")
    if payload.bill_mode not in ("unified", "separate"):
        raise HTTPException(status_code=400, detail="Bill mode must be unified or separate")

    space_ids = [r.space_id for r in payload.rooms]
    if len(set(space_ids)) != len(space_ids):
        raise HTTPException(status_code=400, detail="A room can only be booked once")
    valid_room_ids = {s.id for s in house.spaces if s.kind == models.SpaceKind.room and s.is_bookable}
    for sid in space_ids:
        if sid not in valid_room_ids:
            raise HTTPException(status_code=400, detail=f"Room {sid} is not a bookable room in this house")

    overlapping = _active_bookings_overlapping(db, payload.house_id, payload.check_in_date, payload.check_out_date)
    for b in overlapping:
        if b.booking_type == models.BookingType.whole_house:
            raise HTTPException(status_code=409, detail="The whole house is already booked for that date range")
        if {bs.space_id for bs in b.spaces}.intersection(space_ids):
            raise HTTPException(status_code=409, detail="One or more selected rooms are already booked for that date range")

    guests = {}  # space_id -> guest for that room
    for r in payload.rooms:
        guest = db.query(models.Guest).filter(models.Guest.id == r.guest_id).first()
        if not guest:
            raise HTTPException(status_code=404, detail="Guest not found")
        guests[r.space_id] = guest

    unified = payload.bill_mode == "unified"
    if unified:
        _check_billed_to(guests[payload.rooms[0].space_id], payload.billed_to)
    else:
        for guest in guests.values():
            _check_billed_to(guest, payload.billed_to)

    group_code = _generate_group_code(db)
    bookings = []
    for i, r in enumerate(payload.rooms):
        bookings.append(_new_booking(
            db, house_id=payload.house_id, guest=guests[r.space_id], booking_type=models.BookingType.rooms,
            check_in=payload.check_in_date, check_out=payload.check_out_date, space_ids=[r.space_id],
            stay_amount=r.stay_amount, price_per_night=r.price_per_night,
            additional_guest_ids=r.additional_guest_ids,
            group_code=group_code, bill_mode=payload.bill_mode,
            billed_to=payload.billed_to, own_bill=(not unified or i == 0),
            notes=payload.notes, created_by=current_user.id,
        ))

    if unified:
        # All rooms are flushed now, so the unified bill picks up the whole group's charges.
        primary = bookings[0]
        bill = db.query(models.Bill).filter(models.Bill.booking_id == primary.id).first()
        recompute_bill(db, bill, primary)
        apply_company_discount(db, bill, primary)

    db.commit()
    return [_with_details(b) for b in bookings]


def _with_details(booking: models.Booking) -> models.Booking:
    """Attach guest name(s) and room names for display (not stored columns)."""
    primary_name = booking.guest.full_name if booking.guest else None
    booking.guest_name = primary_name
    co_rows = [bg for bg in (booking.co_guests or []) if bg.guest]
    booking.additional_guest_ids = [bg.guest_id for bg in co_rows]
    booking.additional_guest_names = [bg.guest.full_name for bg in co_rows]
    booking.guest_names = ([primary_name] if primary_name else []) + booking.additional_guest_names
    booking.house_name = booking.house.name if booking.house else None
    booking.room_names = [bs.space.name for bs in booking.spaces if bs.space]
    booking.room_ids = [bs.space_id for bs in booking.spaces]
    return booking


@router.get("", response_model=list[schemas.BookingOut])
def list_bookings(house_id: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Booking)
    if house_id:
        query = query.filter(models.Booking.house_id == house_id)
    return [_with_details(b) for b in query.order_by(models.Booking.id.desc()).all()]


@router.get("/availability")
def room_availability(house_id: int, check_in: date, check_out: date,
                      exclude_booking_id: int | None = None,
                      db: Session = Depends(get_db), _=Depends(get_current_user)):
    """Rooms of a house with whether each is free for the given stay dates."""
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    if check_out <= check_in:
        raise HTTPException(status_code=400, detail="Check-out date must be after check-in date")

    overlapping = _active_bookings_overlapping(db, house_id, check_in, check_out, exclude_booking_id=exclude_booking_id)
    whole_house = next((b for b in overlapping if b.booking_type == models.BookingType.whole_house), None)

    result = []
    for room in [s for s in house.spaces if s.kind == models.SpaceKind.room and s.is_bookable]:
        blocker = whole_house
        if blocker is None:
            for b in overlapping:
                if any(bs.space_id == room.id for bs in b.spaces):
                    blocker = b
                    break
        result.append({
            "space_id": room.id,
            "name": room.name,
            "available": blocker is None,
            "booked_by": blocker.guest.full_name if blocker and blocker.guest else None,
            "booked_from": blocker.check_in_date.isoformat() if blocker else None,
            "booked_to": blocker.check_out_date.isoformat() if blocker else None,
        })
    return {"whole_house_booked": whole_house is not None, "rooms": result}


@router.get("/{booking_id}", response_model=schemas.BookingOut)
def get_booking(booking_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    return _with_details(booking)


@router.put("/{booking_id}", response_model=schemas.BookingOut)
def update_booking(
    booking_id: int,
    payload: schemas.BookingUpdate,
    db: Session = Depends(get_db),
    _=Depends(_FRONT_DESK_ROLES),
):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status == models.BookingStatus.cancelled:
        raise HTTPException(status_code=400, detail="Cannot edit a cancelled booking")

    fields = payload.model_fields_set
    new_check_in = payload.check_in_date if "check_in_date" in fields and payload.check_in_date is not None else booking.check_in_date
    new_check_out = payload.check_out_date if "check_out_date" in fields and payload.check_out_date is not None else booking.check_out_date
    if new_check_out <= new_check_in:
        raise HTTPException(status_code=400, detail="Check-out date must be after check-in date")

    new_type = payload.booking_type if "booking_type" in fields and payload.booking_type is not None else booking.booking_type
    current_space_ids = [bs.space_id for bs in booking.spaces]
    house = booking.house
    bookable_room_ids = [s.id for s in house.spaces if s.kind == models.SpaceKind.room and s.is_bookable]

    if new_type == models.BookingType.whole_house:
        new_space_ids = bookable_room_ids
    elif "space_ids" in fields and payload.space_ids is not None:
        if not payload.space_ids:
            raise HTTPException(status_code=400, detail="Select at least one room")
        valid_ids = set(bookable_room_ids)
        for sid in payload.space_ids:
            if sid not in valid_ids:
                raise HTTPException(status_code=400, detail=f"Room {sid} is not a bookable room in this house")
        new_space_ids = list(dict.fromkeys(payload.space_ids))
    else:
        new_space_ids = current_space_ids

    if booking.status in (models.BookingStatus.booked, models.BookingStatus.checked_in):
        overlapping = _active_bookings_overlapping(
            db, booking.house_id, new_check_in, new_check_out, exclude_booking_id=booking.id
        )
        if new_type == models.BookingType.whole_house and overlapping:
            raise HTTPException(status_code=409, detail="This house already has another booking in that date range")
        for b in overlapping:
            if b.booking_type == models.BookingType.whole_house:
                raise HTTPException(status_code=409, detail="The whole house is already booked for that date range")
            taken = {bs.space_id for bs in b.spaces}
            if taken.intersection(new_space_ids):
                raise HTTPException(status_code=409, detail="One or more selected rooms are already booked for that date range")

    if "guest_id" in fields and payload.guest_id is not None:
        guest = db.query(models.Guest).filter(models.Guest.id == payload.guest_id).first()
        if not guest:
            raise HTTPException(status_code=404, detail="Guest not found")
        bill = bill_for_booking(db, booking)
        if bill and bill.billed_to == models.BillTo.company and not guest.company_id and not bill.is_group_bill:
            raise HTTPException(status_code=400, detail=f"{guest.full_name} has no company on file for a company-billed stay")
        booking.guest_id = payload.guest_id

    booking.check_in_date = new_check_in
    booking.check_out_date = new_check_out
    booking.booking_type = new_type

    nights = max((new_check_out - new_check_in).days, 1)
    if "stay_amount" in fields and "price_per_night" in fields:
        if payload.stay_amount is not None and payload.stay_amount < 0:
            raise HTTPException(status_code=400, detail="Stay amount cannot be negative")
        if payload.price_per_night is not None and payload.price_per_night < 0:
            raise HTTPException(status_code=400, detail="Price per night cannot be negative")
        booking.stay_amount = round(payload.stay_amount, 2) if payload.stay_amount is not None else None
        booking.price_per_night = round(payload.price_per_night, 2) if payload.price_per_night is not None else None
        if booking.stay_amount is not None and booking.price_per_night is None:
            booking.price_per_night = round(booking.stay_amount / nights, 2)
        elif booking.price_per_night is not None and booking.stay_amount is None:
            booking.stay_amount = round(booking.price_per_night * nights, 2)
    elif "stay_amount" in fields:
        if payload.stay_amount is not None and payload.stay_amount < 0:
            raise HTTPException(status_code=400, detail="Stay amount cannot be negative")
        booking.stay_amount = round(payload.stay_amount, 2) if payload.stay_amount is not None else None
        if booking.stay_amount is not None:
            booking.price_per_night = round(booking.stay_amount / nights, 2)
    elif "price_per_night" in fields:
        if payload.price_per_night is not None and payload.price_per_night < 0:
            raise HTTPException(status_code=400, detail="Price per night cannot be negative")
        booking.price_per_night = round(payload.price_per_night, 2) if payload.price_per_night is not None else None
        if booking.price_per_night is not None:
            booking.stay_amount = round(booking.price_per_night * nights, 2)

    if "additional_guest_ids" in fields:
        extra_guest_ids = _validate_additional_guests(db, booking.guest_id, payload.additional_guest_ids)
        db.query(models.BookingGuest).filter(models.BookingGuest.booking_id == booking.id).delete(synchronize_session=False)
        for gid in extra_guest_ids:
            db.add(models.BookingGuest(booking_id=booking.id, guest_id=gid))
        db.expire(booking, ["co_guests"])

    if "adults" in fields and payload.adults is not None:
        if payload.adults < 1:
            raise HTTPException(status_code=400, detail="Adults must be at least 1")
        booking.adults = payload.adults
    if "children" in fields and payload.children is not None:
        if payload.children < 0:
            raise HTTPException(status_code=400, detail="Children cannot be negative")
        booking.children = payload.children
    if "notes" in fields:
        booking.notes = (payload.notes or "").strip() or None

    if set(new_space_ids) != set(current_space_ids):
        db.query(models.BookingSpace).filter(models.BookingSpace.booking_id == booking.id).delete(synchronize_session=False)
        for sid in new_space_ids:
            db.add(models.BookingSpace(booking_id=booking.id, space_id=sid))

    db.flush()
    db.refresh(booking)

    bill = bill_for_booking(db, booking)
    if bill:
        recompute_bill(db, bill, bill.booking)

    db.commit()
    db.refresh(booking)
    return _with_details(booking)


@router.delete("/{booking_id}")
def delete_booking(
    booking_id: int,
    force: bool = False,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status != models.BookingStatus.cancelled and not force:
        raise HTTPException(
            status_code=400,
            detail="Cancel this booking before deleting it, or pass force=true.",
        )
    db.query(models.GuestFeedback).filter(models.GuestFeedback.booking_id == booking.id).delete(synchronize_session=False)
    db.query(models.ServiceLog).filter(models.ServiceLog.booking_id == booking.id).delete(synchronize_session=False)
    db.query(models.BookingSpace).filter(models.BookingSpace.booking_id == booking.id).delete(synchronize_session=False)
    db.query(models.BookingGuest).filter(models.BookingGuest.booking_id == booking.id).delete(synchronize_session=False)
    for order in db.query(models.RestaurantOrder).filter(models.RestaurantOrder.booking_id == booking.id).all():
        db.query(models.RestaurantOrderItem).filter(models.RestaurantOrderItem.order_id == order.id).delete(synchronize_session=False)
        db.delete(order)
    group_code = booking.group_code
    is_unified = booking.bill_mode == "unified"
    if booking.bill:
        # If deleting the primary booking of a unified group, reassign the bill to another member if one exists.
        other = None
        if group_code and is_unified:
            other = db.query(models.Booking).filter(
                models.Booking.group_code == group_code,
                models.Booking.id != booking.id,
            ).first()
        if other:
            booking.bill.booking_id = other.id
            db.flush()
            recompute_bill(db, booking.bill, other)
        else:
            db.query(models.Payment).filter(models.Payment.bill_id == booking.bill.id).delete(synchronize_session=False)
            db.delete(booking.bill)
    elif group_code and is_unified:
        bill = bill_for_booking(db, booking)
        if bill and bill.booking_id != booking.id:
            db.flush()
            recompute_bill(db, bill, bill.booking)
    db.delete(booking)
    db.commit()
    return {"ok": True}


def _resolve_arrival(payload: schemas.CheckInIn | None) -> datetime:
    at = payload.check_in_at if payload and payload.check_in_at else hotel_now()
    if at.tzinfo is not None:
        at = at.replace(tzinfo=None)
    if at > hotel_now() + timedelta(minutes=5):
        raise HTTPException(status_code=400, detail="Check-in time cannot be in the future")
    return at


def _apply_arrival(db: Session, booking: models.Booking, at: datetime) -> None:
    """Record the real arrival time and re-base the stay on the arrival's business day.

    If the guest arrives on a different (hotel-cutoff) day than planned, the check-in date moves
    to that day, the nights are recounted and the stay amount follows the nightly rate."""
    arrival_day = hotel_today(now=at)
    old_in, out = booking.check_in_date, booking.check_out_date
    if arrival_day != old_in:
        if arrival_day >= out:
            raise HTTPException(
                status_code=400,
                detail=f"Arrival day {arrival_day.isoformat()} is on or after the planned check-out ({out.isoformat()}). Edit the booking dates first.",
            )
        if arrival_day < old_in:
            for b in _active_bookings_overlapping(db, booking.house_id, arrival_day, old_in, exclude_booking_id=booking.id):
                mine = {bs.space_id for bs in booking.spaces}
                if (b.booking_type == models.BookingType.whole_house
                        or booking.booking_type == models.BookingType.whole_house
                        or mine & {bs.space_id for bs in b.spaces}):
                    raise HTTPException(
                        status_code=409,
                        detail=f"Cannot check in early: the room is booked by {b.guest.full_name} ({b.booking_code}) before the planned date.",
                    )
        old_nights = max((out - old_in).days, 1)
        new_nights = max((out - arrival_day).days, 1)
        rate = booking.price_per_night
        if rate is None and booking.stay_amount is not None:
            rate = round(booking.stay_amount / old_nights, 2)
        booking.check_in_date = arrival_day
        if rate is not None:
            booking.price_per_night = rate
            booking.stay_amount = round(rate * new_nights, 2)
    booking.status = models.BookingStatus.checked_in
    booking.actual_check_in = at
    db.flush()
    db.refresh(booking)
    bill = bill_for_booking(db, booking)
    if bill:
        recompute_bill(db, bill, bill.booking)


@router.post("/{booking_id}/check-in", response_model=schemas.BookingOut)
def check_in(booking_id: int, payload: schemas.CheckInIn | None = None, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status != models.BookingStatus.booked:
        raise HTTPException(status_code=400, detail=f"Cannot check in a booking with status {booking.status.value}")
    my_spaces = {bs.space_id for bs in booking.spaces}
    if my_spaces:
        occupied_elsewhere = (
            db.query(models.Booking)
            .join(models.BookingSpace, models.BookingSpace.booking_id == models.Booking.id)
            .filter(
                models.Booking.id != booking.id,
                models.Booking.status == models.BookingStatus.checked_in,
                models.BookingSpace.space_id.in_(my_spaces),
            )
            .first()
        )
        if occupied_elsewhere:
            raise HTTPException(
                status_code=409,
                detail=f"Room is still occupied by {occupied_elsewhere.guest.full_name} ({occupied_elsewhere.booking_code}). Check them out first.",
            )
    _apply_arrival(db, booking, _resolve_arrival(payload))
    db.commit()
    db.refresh(booking)
    return _with_details(booking)


def _auto_create_cleaning_tasks(db: Session, booking: models.Booking):
    """After checkout, queue a pending cleaning task for each booked room that has the
    'Checkout housekeeping' service set (and for the house's shared halls/bathrooms on a
    whole-house stay or once all rooms in a group stay have checked out), skipping any space
    that already has an active (not-done) task."""
    include_shared = booking.booking_type == models.BookingType.whole_house
    if not include_shared and booking.group_code:
        still_active = db.query(models.Booking).filter(
            models.Booking.group_code == booking.group_code,
            models.Booking.id != booking.id,
            models.Booking.status.in_([models.BookingStatus.booked, models.BookingStatus.checked_in]),
        ).count()
        include_shared = still_active == 0

    if include_shared:
        spaces = db.query(models.Space).filter(models.Space.house_id == booking.house_id).all()
    else:
        spaces = [bs.space for bs in booking.spaces if bs.space is not None]

    for space in spaces:
        if space.kind == models.SpaceKind.room and CHECKOUT_SERVICE not in room_services(space):
            continue
        existing = db.query(models.HousekeepingTask).filter(
            models.HousekeepingTask.space_id == space.id,
            models.HousekeepingTask.status != models.HousekeepingStatus.done,
        ).first()
        if existing:
            continue
        checklist = [{"label": label, "done": False} for label in schemas.DEFAULT_CHECKLIST]
        db.add(models.HousekeepingTask(
            space_id=space.id,
            checklist_json=json.dumps(checklist),
            notes=f"Auto-created after checkout of booking {booking.booking_code}",
            created_at=hotel_now(),
        ))


@router.post("/{booking_id}/check-out", response_model=schemas.BookingOut)
def check_out(booking_id: int, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status != models.BookingStatus.checked_in:
        raise HTTPException(status_code=400, detail=f"Cannot check out a booking with status {booking.status.value}")
    booking.status = models.BookingStatus.checked_out
    booking.actual_check_out = hotel_now()
    _auto_create_cleaning_tasks(db, booking)
    db.commit()
    db.refresh(booking)
    return _with_details(booking)


@router.post("/{booking_id}/cancel", response_model=schemas.BookingOut)
def cancel_booking(booking_id: int, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status == models.BookingStatus.checked_out:
        raise HTTPException(status_code=400, detail="Cannot cancel a completed stay")
    if booking.status == models.BookingStatus.checked_in:
        raise HTTPException(status_code=400, detail="Check out this guest before cancelling")
    if booking.status == models.BookingStatus.cancelled:
        return _with_details(booking)
    booking.status = models.BookingStatus.cancelled
    db.flush()
    db.query(models.ServiceLog).filter(models.ServiceLog.booking_id == booking.id).delete(synchronize_session=False)
    bill = bill_for_booking(db, booking)
    if bill:
        if booking.group_code and booking.bill_mode == "unified":
            live_members = db.query(models.Booking).filter(
                models.Booking.group_code == booking.group_code,
                models.Booking.status != models.BookingStatus.cancelled,
            ).count()
            if live_members == 0:
                bill.room_charges = 0
                bill.extra_charges = 0
                bill.restaurant_charges = 0
                bill.discount_amount = 0
                recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
            else:
                recompute_bill(db, bill, bill.booking)
                apply_company_discount(db, bill, bill.booking)
        else:
            bill.room_charges = 0
            bill.extra_charges = 0
            bill.restaurant_charges = 0
            bill.discount_amount = 0
            recompute_bill(db, bill, booking, refresh_room_charges=False)
    db.commit()
    db.refresh(booking)
    return _with_details(booking)


@router.post("/group/{group_code}/check-in", response_model=list[schemas.BookingOut])
def group_check_in(group_code: str, payload: schemas.CheckInIn | None = None, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    members = db.query(models.Booking).filter(models.Booking.group_code == group_code).all()
    if not members:
        raise HTTPException(status_code=404, detail="Group booking not found")
    now = _resolve_arrival(payload)
    for b in members:
        if b.status == models.BookingStatus.booked:
            _apply_arrival(db, b, now)
    db.commit()
    return [_with_details(b) for b in members]


@router.post("/group/{group_code}/check-out", response_model=list[schemas.BookingOut])
def group_check_out(group_code: str, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    members = db.query(models.Booking).filter(models.Booking.group_code == group_code).all()
    if not members:
        raise HTTPException(status_code=404, detail="Group booking not found")
    now = hotel_now()
    for b in members:
        if b.status == models.BookingStatus.checked_in:
            b.status = models.BookingStatus.checked_out
            b.actual_check_out = now
            db.flush()
            _auto_create_cleaning_tasks(db, b)
    db.commit()
    return [_with_details(b) for b in members]


@router.post("/group/{group_code}/cancel", response_model=list[schemas.BookingOut])
def group_cancel(group_code: str, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    members = db.query(models.Booking).filter(models.Booking.group_code == group_code).all()
    if not members:
        raise HTTPException(status_code=404, detail="Group booking not found")
    for b in members:
        if b.status == models.BookingStatus.checked_in:
            raise HTTPException(status_code=400, detail="Check out checked-in guests before cancelling the group")
        if b.status == models.BookingStatus.booked:
            b.status = models.BookingStatus.cancelled
            db.query(models.ServiceLog).filter(models.ServiceLog.booking_id == b.id).delete(synchronize_session=False)
            bill = bill_for_booking(db, b)
            if bill and not (b.group_code and b.bill_mode == "unified"):
                bill.room_charges = 0
                bill.extra_charges = 0
                bill.restaurant_charges = 0
                bill.discount_amount = 0
                recompute_bill(db, bill, b, refresh_room_charges=False)
    db.flush()
    primary = next((b for b in members if b.bill), None)
    if primary and primary.bill_mode == "unified":
        bill = primary.bill
        live = sum(1 for m in members if m.status != models.BookingStatus.cancelled)
        if live == 0:
            bill.room_charges = 0
            bill.extra_charges = 0
            bill.restaurant_charges = 0
            bill.discount_amount = 0
            recompute_bill(db, bill, primary, refresh_room_charges=False)
        else:
            recompute_bill(db, bill, primary)
            apply_company_discount(db, bill, primary)
    db.commit()
    return [_with_details(b) for b in members]


@router.get("/status-board/{house_id}")
def status_board(house_id: int, on_date: date | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    """Live room status board for a house on a given date (default today)."""
    on_date = on_date or hotel_today()
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")

    active = db.query(models.Booking).filter(
        models.Booking.house_id == house_id,
        models.Booking.status.in_([models.BookingStatus.booked, models.BookingStatus.checked_in]),
        models.Booking.check_in_date <= on_date,
        models.Booking.check_out_date > on_date,
    ).all()

    occupied_space_ids = set()
    booked_space_ids = set()
    house_occupied = False
    house_booked = False
    for b in active:
        is_in = b.status == models.BookingStatus.checked_in
        if b.booking_type == models.BookingType.whole_house:
            if is_in:
                house_occupied = True
            else:
                house_booked = True
        for bs in b.spaces:
            if is_in:
                occupied_space_ids.add(bs.space_id)
            else:
                booked_space_ids.add(bs.space_id)

    rooms = [s for s in house.spaces if s.kind == models.SpaceKind.room and s.is_bookable]
    board = []
    for r in rooms:
        if house_occupied or r.id in occupied_space_ids:
            status = "occupied"
        elif house_booked or r.id in booked_space_ids:
            status = "booked"
        else:
            status = "vacant"
        board.append({
            "space_id": r.id,
            "name": r.name,
            "status": status,
        })

    return {"house_id": house_id, "house_name": house.name, "date": on_date.isoformat(), "rooms": board}
