import json
import random
import string
from datetime import date, datetime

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


def _new_booking(db: Session, *, house_id: int, guest: models.Guest, booking_type, check_in: date, check_out: date,
                 space_ids: list[int], stay_amount: float | None = None, price_per_night: float | None = None,
                 group_code: str | None = None, bill_mode: str | None = None,
                 billed_to: models.BillTo = models.BillTo.guest, own_bill: bool = True,
                 created_by: int | None = None) -> models.Booking:
    """Adds one booking (its rooms, and its bill when own_bill) to the session. Does not commit."""
    if stay_amount is not None:
        if stay_amount < 0:
            raise HTTPException(status_code=400, detail="Stay amount cannot be negative")
        # The typed stay total is what gets billed; keep the nightly figure for reference.
        nights = max((check_out - check_in).days, 1)
        price_per_night = round(stay_amount / nights, 2)
    elif price_per_night is not None and price_per_night < 0:
        raise HTTPException(status_code=400, detail="Price per night cannot be negative")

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
        status=models.BookingStatus.booked,
        created_by=created_by,
        created_at=hotel_now(),
    )
    db.add(booking)
    db.flush()

    for sid in space_ids:
        db.add(models.BookingSpace(booking_id=booking.id, space_id=sid))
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
        stay_amount=payload.stay_amount, price_per_night=payload.price_per_night, billed_to=billed_to,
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
            stay_amount=r.stay_amount, group_code=group_code, bill_mode=payload.bill_mode,
            billed_to=payload.billed_to, own_bill=(not unified or i == 0),
            created_by=current_user.id,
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
    """Attach guest name and room names for display (not stored columns)."""
    booking.guest_name = booking.guest.full_name if booking.guest else None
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
                      db: Session = Depends(get_db), _=Depends(get_current_user)):
    """Rooms of a house with whether each is free for the given stay dates."""
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    if check_out <= check_in:
        raise HTTPException(status_code=400, detail="Check-out date must be after check-in date")

    overlapping = _active_bookings_overlapping(db, house_id, check_in, check_out)
    whole_house = next((b for b in overlapping if b.booking_type == models.BookingType.whole_house), None)

    result = []
    for room in [s for s in house.spaces if s.kind == models.SpaceKind.room]:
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


@router.post("/{booking_id}/check-in", response_model=schemas.BookingOut)
def check_in(booking_id: int, db: Session = Depends(get_db), _=Depends(_FRONT_DESK_ROLES)):
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status != models.BookingStatus.booked:
        raise HTTPException(status_code=400, detail=f"Cannot check in a booking with status {booking.status.value}")
    booking.status = models.BookingStatus.checked_in
    booking.actual_check_in = hotel_now()
    db.commit()
    db.refresh(booking)
    return _with_details(booking)


def _auto_create_cleaning_tasks(db: Session, booking: models.Booking):
    """After checkout, queue a pending cleaning task for each booked room that has the
    'Checkout housekeeping' service set (and for the house's shared halls/bathrooms on a
    whole-house stay), skipping any space that already has an active (not-done) task."""
    if booking.booking_type == models.BookingType.whole_house:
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
