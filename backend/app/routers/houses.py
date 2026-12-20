from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user, require_roles

router = APIRouter(prefix="/api/houses", tags=["houses"])


def _link_bathroom(db: Session, room: models.Space, bathroom_name: str | None):
    room.parent_space_id = None
    if room.bathroom_type in (None, models.BathroomType.none):
        return
    name = (bathroom_name or "").strip()
    if room.bathroom_type == models.BathroomType.attached:
        bath = models.Space(
            house_id=room.house_id,
            kind=models.SpaceKind.bathroom,
            name=name or f"{room.name} Bath",
            bathroom_type=models.BathroomType.attached,
            is_bookable=False,
        )
        db.add(bath)
        db.flush()
    else:
        if not name:
            raise HTTPException(status_code=400, detail="Choose or name the common bathroom this room shares")
        bath = db.query(models.Space).filter(
            models.Space.house_id == room.house_id,
            models.Space.kind == models.SpaceKind.bathroom,
            models.Space.name == name,
            models.Space.bathroom_type != models.BathroomType.attached,
        ).first()
        if not bath:
            bath = models.Space(
                house_id=room.house_id,
                kind=models.SpaceKind.bathroom,
                name=name,
                bathroom_type=models.BathroomType.common,
                is_bookable=False,
            )
            db.add(bath)
            db.flush()
    room.parent_space_id = bath.id


def _drop_orphan_attached(db: Session, bath: models.Space | None):
    if bath is None or bath.bathroom_type != models.BathroomType.attached:
        return
    db.flush()
    still_used = db.query(models.Space).filter(models.Space.parent_space_id == bath.id).count()
    if not still_used:
        _clear_space_dependents(db, [bath.id])
        db.delete(bath)


def _clear_space_dependents(db: Session, space_ids: list[int]):
    """Remove child rows referencing these spaces so deletes satisfy Postgres foreign keys."""
    if not space_ids:
        return
    db.query(models.BookingSpace).filter(models.BookingSpace.space_id.in_(space_ids)).delete(synchronize_session=False)
    db.query(models.HousekeepingTask).filter(models.HousekeepingTask.space_id.in_(space_ids)).delete(synchronize_session=False)
    db.query(models.LinenLog).filter(models.LinenLog.space_id.in_(space_ids)).delete(synchronize_session=False)
    db.query(models.MaintenanceRequest).filter(models.MaintenanceRequest.space_id.in_(space_ids)).delete(synchronize_session=False)
    db.query(models.Asset).filter(models.Asset.space_id.in_(space_ids)).delete(synchronize_session=False)
    db.query(models.StockTransaction).filter(models.StockTransaction.space_id.in_(space_ids)).delete(synchronize_session=False)
    db.query(models.ServiceLog).filter(models.ServiceLog.space_id.in_(space_ids)).delete(synchronize_session=False)


def _join_services(services: list[str] | None) -> str | None:
    cleaned = [s.strip() for s in (services or []) if s and s.strip()]
    return ",".join(cleaned) or None


def _create_space(db: Session, house_id: int, data: dict) -> models.Space:
    services = data.pop("service_types", None)
    bathroom_name = data.pop("bathroom_name", None)
    data["service_types"] = _join_services(services) if data.get("kind") == models.SpaceKind.room else None
    space = models.Space(house_id=house_id, **data)
    db.add(space)
    db.flush()
    if space.kind == models.SpaceKind.room:
        _link_bathroom(db, space, bathroom_name)
    return space


@router.get("", response_model=list[schemas.HouseOut])
def list_houses(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.query(models.House).order_by(models.House.id).all()


@router.post("", response_model=schemas.HouseOut)
def create_house(
    payload: schemas.HouseCreate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    if not (payload.name or "").strip():
        raise HTTPException(status_code=400, detail="House name is required")
    data = payload.model_dump()
    data["name"] = data["name"].strip()
    spaces_payload = data.pop("spaces", None) or []
    house = models.House(**data)
    db.add(house)
    db.flush()
    for space_data in spaces_payload:
        if not (space_data.get("name") or "").strip():
            raise HTTPException(status_code=400, detail="Space name is required")
        space_data["name"] = space_data["name"].strip()
        _create_space(db, house.id, space_data)
    db.commit()
    db.refresh(house)
    return house


@router.put("/{house_id}", response_model=schemas.HouseOut)
def update_house(
    house_id: int,
    payload: schemas.HouseUpdate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="House name cannot be blank")
        data["name"] = name
    for key, value in data.items():
        setattr(house, key, value)
    db.commit()
    db.refresh(house)
    return house


@router.delete("/{house_id}")
def delete_house(
    house_id: int,
    force: bool = False,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")

    bookings = db.query(models.Booking).filter(models.Booking.house_id == house_id).all()
    if bookings and not force:
        raise HTTPException(
            status_code=400,
            detail=f"This house has {len(bookings)} booking(s) on record. Pass force=true to delete them too.",
        )

    for booking in bookings:
        db.query(models.GuestFeedback).filter(models.GuestFeedback.booking_id == booking.id).delete(synchronize_session=False)
        db.query(models.ServiceLog).filter(models.ServiceLog.booking_id == booking.id).delete(synchronize_session=False)
        db.query(models.BookingSpace).filter(models.BookingSpace.booking_id == booking.id).delete(synchronize_session=False)
        db.query(models.BookingGuest).filter(models.BookingGuest.booking_id == booking.id).delete(synchronize_session=False)
        if booking.bill:
            db.query(models.Payment).filter(models.Payment.bill_id == booking.bill.id).delete(synchronize_session=False)
            db.delete(booking.bill)
        for order in db.query(models.RestaurantOrder).filter(models.RestaurantOrder.booking_id == booking.id).all():
            db.query(models.RestaurantOrderItem).filter(models.RestaurantOrderItem.order_id == order.id).delete(synchronize_session=False)
            db.delete(order)
        db.delete(booking)
    db.flush()

    db.query(models.CompanyRate).filter(models.CompanyRate.house_id == house_id).delete(synchronize_session=False)
    space_ids = [s.id for s in house.spaces]
    _clear_space_dependents(db, space_ids)

    db.delete(house)  # cascades to Space rows via relationship
    db.commit()
    return {"ok": True}


@router.get("/{house_id}", response_model=schemas.HouseOut)
def get_house(house_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    return house


@router.post("/{house_id}/spaces", response_model=schemas.SpaceOut)
def add_space(
    house_id: int,
    payload: schemas.SpaceCreate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    if not (payload.name or "").strip():
        raise HTTPException(status_code=400, detail="Space name is required")
    data = payload.model_dump()
    data["name"] = data["name"].strip()
    space = _create_space(db, house_id, data)
    db.commit()
    db.refresh(space)
    return space


@router.get("/{house_id}/spaces", response_model=list[schemas.SpaceOut])
def list_spaces(house_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    house = db.query(models.House).filter(models.House.id == house_id).first()
    if not house:
        raise HTTPException(status_code=404, detail="House not found")
    return db.query(models.Space).filter(models.Space.house_id == house_id).all()


@router.put("/spaces/{space_id}", response_model=schemas.SpaceOut)
def update_space(
    space_id: int,
    payload: schemas.SpaceUpdate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    space = db.query(models.Space).filter(models.Space.id == space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Space not found")

    data = payload.model_dump(exclude_unset=True)
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Space name cannot be blank")
        data["name"] = name
    bathroom_name = data.pop("bathroom_name", None)
    if "service_types" in data:
        target_kind = data.get("kind", space.kind)
        data["service_types"] = _join_services(data["service_types"]) if target_kind == models.SpaceKind.room else None
    for key, value in data.items():
        if key == "kind" and value is None:
            continue
        if key == "is_bookable" and value is None:
            continue
        setattr(space, key, value)

    if space.kind == models.SpaceKind.room and ("bathroom_type" in data or bathroom_name is not None):
        old_bath = (
            db.query(models.Space).filter(models.Space.id == space.parent_space_id).first()
            if space.parent_space_id else None
        )
        if space.bathroom_type == models.BathroomType.attached and old_bath and old_bath.bathroom_type == models.BathroomType.attached:
            if bathroom_name and bathroom_name.strip():
                old_bath.name = bathroom_name.strip()
        else:
            _link_bathroom(db, space, bathroom_name)
            _drop_orphan_attached(db, old_bath)

    db.commit()
    db.refresh(space)
    return space


@router.delete("/spaces/{space_id}")
def delete_space(
    space_id: int,
    force: bool = False,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    space = db.query(models.Space).filter(models.Space.id == space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Space not found")
    booking_count = db.query(models.BookingSpace).filter(models.BookingSpace.space_id == space_id).count()
    if booking_count > 0 and not force:
        raise HTTPException(
            status_code=400,
            detail=f"This space has {booking_count} booking link(s) on record. Pass force=true to delete it anyway.",
        )
    old_bath = (
        db.query(models.Space).filter(models.Space.id == space.parent_space_id).first()
        if space.parent_space_id else None
    )
    db.query(models.Space).filter(models.Space.parent_space_id == space_id).update(
        {"parent_space_id": None}, synchronize_session=False
    )
    _clear_space_dependents(db, [space_id])
    db.delete(space)
    _drop_orphan_attached(db, old_bath)
    db.commit()
    return {"ok": True}
