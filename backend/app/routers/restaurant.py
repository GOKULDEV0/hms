from fastapi import APIRouter, Depends, HTTPException, Body
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles
from ..billing_logic import recompute_bill, bill_for_booking
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/restaurant", tags=["restaurant"])

_RESTAURANT_ROLES = require_roles("admin", "manager", "receptionist")
_ALLOWED_ORDER_STATUSES = {"open", "billed_to_room", "closed", "cancelled"}


# ---------- Menu ----------

@router.get("/menu", response_model=list[schemas.MenuItemOut])
def list_menu(db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    return db.query(models.MenuItem).order_by(models.MenuItem.category, models.MenuItem.name).all()


@router.post("/menu", response_model=schemas.MenuItemOut)
def create_menu_item(payload: schemas.MenuItemCreate, db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    if not (payload.name or "").strip():
        raise HTTPException(status_code=400, detail="Menu item name is required")
    if payload.price < 0:
        raise HTTPException(status_code=400, detail="Price cannot be negative")
    item = models.MenuItem(
        name=payload.name.strip(),
        price=payload.price,
        category=(payload.category or "").strip() or None,
        is_available=True if payload.is_available is None else payload.is_available,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.put("/menu/{item_id}", response_model=schemas.MenuItemOut)
def update_menu_item(item_id: int, payload: schemas.MenuItemUpdate, db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    # Orders keep the price they were placed at, so changing a price only affects future orders.
    item = db.query(models.MenuItem).filter(models.MenuItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Menu item name is required")
        item.name = name
    if "price" in data:
        if data["price"] is None or data["price"] < 0:
            raise HTTPException(status_code=400, detail="Price cannot be negative")
        item.price = data["price"]
    if "category" in data:
        item.category = (data["category"] or "").strip() or None
    if "is_available" in data and data["is_available"] is not None:
        item.is_available = data["is_available"]
    db.commit()
    db.refresh(item)
    return item


@router.delete("/menu/{item_id}")
def delete_menu_item(item_id: int, db: Session = Depends(get_db), _=Depends(require_roles("admin", "manager"))):
    item = db.query(models.MenuItem).filter(models.MenuItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    used = db.query(models.RestaurantOrderItem).filter(models.RestaurantOrderItem.menu_item_id == item_id).count()
    if used > 0:
        item.is_available = False
        db.commit()
        return {"ok": True, "archived": True, "detail": f"Item appears in {used} past order line(s) and was marked unavailable instead."}
    db.delete(item)
    db.commit()
    return {"ok": True, "archived": False}


# ---------- Helpers ----------

def _sync_bill_restaurant_charges(db: Session, booking_id: int | None):
    if not booking_id:
        return
    booking = db.query(models.Booking).filter(models.Booking.id == booking_id).first()
    if not booking:
        return
    bill = bill_for_booking(db, booking)
    if not bill:
        return
    if bill.booking.group_code and bill.booking.bill_mode == "unified":
        member_ids = [
            b.id for b in db.query(models.Booking.id).filter(models.Booking.group_code == bill.booking.group_code).all()
        ]
    else:
        member_ids = [bill.booking_id]

    orders = db.query(models.RestaurantOrder).filter(
        models.RestaurantOrder.booking_id.in_(member_ids),
        models.RestaurantOrder.status != "cancelled",
    ).all()
    total = 0.0
    for o in orders:
        if o.status == "billed_to_room" or o.booking_id is not None:
            total += sum(oi.qty * oi.price for oi in o.items)
    bill.restaurant_charges = round(total, 2)
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)


def _order_to_out(order: models.RestaurantOrder) -> schemas.OrderOut:
    items_out = []
    total = 0.0
    for oi in order.items:
        menu_item = oi.menu_item if hasattr(oi, "menu_item") else None
        items_out.append(schemas.OrderItemOut(
            id=oi.id,
            menu_item_id=oi.menu_item_id,
            menu_item_name=menu_item.name if menu_item else "",
            qty=oi.qty,
            price=oi.price,
        ))
        total += oi.qty * oi.price
    booking = order.booking
    return schemas.OrderOut(
        id=order.id,
        booking_id=order.booking_id,
        booking_code=booking.booking_code if booking else None,
        room_label=", ".join(bs.space.name for bs in booking.spaces if bs.space) if booking else None,
        guest_name=booking.guest.full_name if booking and booking.guest else None,
        table_no=order.table_no,
        status=order.status,
        taken_by=order.taken_by,
        taken_by_name=order.employee.full_name if order.employee else None,
        notes=order.notes,
        created_at=order.created_at,
        items=items_out,
        total=round(total, 2),
    )


# ---------- Orders ----------

@router.get("/orders", response_model=list[schemas.OrderOut])
def list_orders(
    booking_id: int | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
    _=Depends(_RESTAURANT_ROLES),
):
    query = db.query(models.RestaurantOrder)
    if booking_id:
        query = query.filter(models.RestaurantOrder.booking_id == booking_id)
    if status:
        query = query.filter(models.RestaurantOrder.status == status)
    orders = query.order_by(models.RestaurantOrder.id.desc()).all()
    return [_order_to_out(o) for o in orders]


@router.post("/orders", response_model=schemas.OrderOut)
def create_order(payload: schemas.OrderCreate, db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Order must have at least one item")
    if payload.taken_by is not None and not db.query(models.Employee).filter(models.Employee.id == payload.taken_by).first():
        raise HTTPException(status_code=404, detail="Employee not found")

    if payload.booking_id:
        booking = db.query(models.Booking).filter(models.Booking.id == payload.booking_id).first()
        if not booking:
            raise HTTPException(status_code=404, detail="Booking not found")
        if booking.status != models.BookingStatus.checked_in:
            raise HTTPException(status_code=400, detail="Room service orders can only be added to a checked-in stay")
        bill = bill_for_booking(db, booking)
        if not bill:
            raise HTTPException(status_code=400, detail="This booking has no bill to add the order to")
        initial_status = "billed_to_room"
    else:
        if not (payload.table_no or "").strip():
            raise HTTPException(status_code=400, detail="Choose a checked-in room or enter a table number for walk-in orders")
        initial_status = "open"

    order = models.RestaurantOrder(
        booking_id=payload.booking_id,
        table_no=(payload.table_no or "").strip() or None,
        taken_by=payload.taken_by,
        notes=(payload.notes or "").strip() or None,
        status=initial_status,
        created_at=hotel_now(),
    )
    db.add(order)
    db.flush()

    for line in payload.items:
        menu_item = db.query(models.MenuItem).filter(models.MenuItem.id == line.menu_item_id).first()
        if not menu_item:
            raise HTTPException(status_code=404, detail=f"Menu item {line.menu_item_id} not found")
        if line.qty <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be greater than zero")
        db.add(models.RestaurantOrderItem(
            order_id=order.id,
            menu_item_id=menu_item.id,
            qty=line.qty,
            price=menu_item.price,
        ))
    db.flush()
    db.refresh(order)

    if payload.booking_id:
        _sync_bill_restaurant_charges(db, payload.booking_id)

    db.commit()
    db.refresh(order)
    return _order_to_out(order)


@router.put("/orders/{order_id}", response_model=schemas.OrderOut)
def update_order(order_id: int, payload: schemas.OrderUpdate, db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    order = db.query(models.RestaurantOrder).filter(models.RestaurantOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot edit a cancelled order")
    fields = payload.model_fields_set
    old_booking_id = order.booking_id

    if "taken_by" in fields:
        if payload.taken_by is not None and not db.query(models.Employee).filter(models.Employee.id == payload.taken_by).first():
            raise HTTPException(status_code=404, detail="Employee not found")
        order.taken_by = payload.taken_by
    if "table_no" in fields:
        order.table_no = (payload.table_no or "").strip() or None
    if "notes" in fields:
        order.notes = (payload.notes or "").strip() or None
    if "booking_id" in fields and payload.booking_id != order.booking_id:
        if payload.booking_id is not None:
            booking = db.query(models.Booking).filter(models.Booking.id == payload.booking_id).first()
            if not booking:
                raise HTTPException(status_code=404, detail="Booking not found")
            if booking.status != models.BookingStatus.checked_in:
                raise HTTPException(status_code=400, detail="Can only link to a checked-in stay")
            order.booking_id = payload.booking_id
            order.status = "billed_to_room"
        else:
            if not order.table_no:
                raise HTTPException(status_code=400, detail="Enter a table number when removing the room link")
            order.booking_id = None
            order.status = "open"

    if "items" in fields and payload.items is not None:
        if not payload.items:
            raise HTTPException(status_code=400, detail="Order must have at least one item")
        existing_prices = {oi.menu_item_id: oi.price for oi in order.items}
        db.query(models.RestaurantOrderItem).filter(models.RestaurantOrderItem.order_id == order.id).delete(synchronize_session=False)
        for line in payload.items:
            menu_item = db.query(models.MenuItem).filter(models.MenuItem.id == line.menu_item_id).first()
            if not menu_item:
                raise HTTPException(status_code=404, detail=f"Menu item {line.menu_item_id} not found")
            if line.qty <= 0:
                raise HTTPException(status_code=400, detail="Quantity must be greater than zero")
            db.add(models.RestaurantOrderItem(
                order_id=order.id,
                menu_item_id=menu_item.id,
                qty=line.qty,
                price=existing_prices.get(menu_item.id, menu_item.price),
            ))

    db.flush()
    db.refresh(order)
    if old_booking_id:
        _sync_bill_restaurant_charges(db, old_booking_id)
    if order.booking_id and order.booking_id != old_booking_id:
        _sync_bill_restaurant_charges(db, order.booking_id)

    db.commit()
    db.refresh(order)
    return _order_to_out(order)


@router.patch("/orders/{order_id}/status", response_model=schemas.OrderOut)
def update_order_status(
    order_id: int,
    status: str | None = None,
    payload: schemas.OrderStatusUpdate | None = Body(default=None),
    db: Session = Depends(get_db),
    _=Depends(_RESTAURANT_ROLES),
):
    new_status = status or (payload.status if payload else None)
    if not new_status or new_status not in _ALLOWED_ORDER_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid order status. Use one of: {', '.join(sorted(_ALLOWED_ORDER_STATUSES))}")
    order = db.query(models.RestaurantOrder).filter(models.RestaurantOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status == "cancelled" and new_status != "cancelled":
        raise HTTPException(status_code=400, detail="Cannot reopen a cancelled order")
    if order.status == "closed" and new_status == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot cancel a closed order")
    order.status = new_status
    db.flush()
    if order.booking_id:
        _sync_bill_restaurant_charges(db, order.booking_id)
    db.commit()
    db.refresh(order)
    return _order_to_out(order)


@router.delete("/orders/{order_id}")
def delete_order(
    order_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    order = db.query(models.RestaurantOrder).filter(models.RestaurantOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    booking_id = order.booking_id
    db.query(models.RestaurantOrderItem).filter(models.RestaurantOrderItem.order_id == order.id).delete(synchronize_session=False)
    db.delete(order)
    db.flush()
    if booking_id:
        _sync_bill_restaurant_charges(db, booking_id)
    db.commit()
    return {"ok": True}
