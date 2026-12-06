from datetime import date, timedelta

from sqlalchemy.orm import Session

from . import models

DAILY_SERVICES = ("Daily laundry", "Housekeeping")
CHECKOUT_SERVICE = "Checkout housekeeping"


def room_services(space: models.Space) -> list[str]:
    return [s for s in (space.service_types or "").split(",") if s]


def sync_daily_services(db: Session, on_date: date) -> None:
    """Create one daily-service row per room per night, from the day after check-in up to
    yesterday (or the checkout day minus one), for every checked-in stay."""
    active = db.query(models.Booking).filter(
        models.Booking.status == models.BookingStatus.checked_in
    ).all()
    for booking in active:
        first_day = booking.check_in_date + timedelta(days=1)
        last_day = min(on_date, booking.check_out_date - timedelta(days=1))
        if first_day > last_day:
            continue
        for bs in booking.spaces:
            space = bs.space
            if not space or space.kind != models.SpaceKind.room:
                continue
            for service in room_services(space):
                if service not in DAILY_SERVICES:
                    continue
                day = first_day
                while day <= last_day:
                    exists = db.query(models.ServiceLog.id).filter(
                        models.ServiceLog.booking_id == booking.id,
                        models.ServiceLog.space_id == space.id,
                        models.ServiceLog.service_type == service,
                        models.ServiceLog.service_date == day,
                    ).first()
                    if not exists:
                        db.add(models.ServiceLog(
                            booking_id=booking.id,
                            space_id=space.id,
                            service_type=service,
                            service_date=day,
                        ))
                    day += timedelta(days=1)
    db.commit()
