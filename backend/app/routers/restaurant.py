from fastapi import APIRouter, Depends, HTTPException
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
    item = models.MenuItem(name=payload.name.strip(), price=payload.price, category=payload.category)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.put("/menu/{item_id}", response_model=schemas.MenuItemOut)
def update_menu_item(item_id: int, payload: schemas.MenuItemCreate, db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    # Orders keep the price they were placed at, so changing a price only affects future orders.
    item = db.query(models.MenuItem).filter(models.MenuItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    if not (payload.name or "").strip():
        raise HTTPException(status_code=400, detail="Menu item name is required")
    if payload.price < 0:
        raise HTTPException(status_code=400, detail="Price cannot be negative")
    item.name = payload.name.strip()
    item.price = payload.price
    item.category = payload.category
    db.commit()
    db.refresh(item)
    return item


# ---------- Orders ----------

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
        created_at=order.created_at,
        items=items_out,
        total=round(total, 2),
    )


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

    # Every order is added to a guest's bill, so a checked-in room is required.
    if not payload.booking_id:
        raise HTTPException(status_code=400, detail="Choose the room to add this order to")
    booking = db.query(models.Booking).filter(models.Booking.id == payload.booking_id).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if booking.status != models.BookingStatus.checked_in:
        raise HTTPException(status_code=400, detail="Room service orders can only be added to a checked-in stay")
    if payload.taken_by is not None and not db.query(models.Employee).filter(models.Employee.id == payload.taken_by).first():
        raise HTTPException(status_code=404, detail="Employee not found")
    bill = bill_for_booking(db, booking)
    if not bill:
        raise HTTPException(status_code=400, detail="This booking has no bill to add the order to")

    order = models.RestaurantOrder(
        booking_id=payload.booking_id,
        table_no=payload.table_no,
        taken_by=payload.taken_by,
        status="open",
        created_at=hotel_now(),
    )
    db.add(order)
    db.flush()

    order_total = 0.0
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
        order_total += line.qty * menu_item.price

    bill.restaurant_charges = round((bill.restaurant_charges or 0) + order_total, 2)
    recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    order.status = "billed_to_room"

    db.commit()
    db.refresh(order)
    return _order_to_out(order)


@router.patch("/orders/{order_id}/status", response_model=schemas.OrderOut)
def update_order_status(order_id: int, status: str, db: Session = Depends(get_db), _=Depends(_RESTAURANT_ROLES)):
    if status not in _ALLOWED_ORDER_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid order status. Use one of: {', '.join(sorted(_ALLOWED_ORDER_STATUSES))}")
    order = db.query(models.RestaurantOrder).filter(models.RestaurantOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status == "cancelled" and status != "cancelled":
        raise HTTPException(status_code=400, detail="Cannot reopen a cancelled order")
    if order.status == "closed" and status == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot cancel a closed order")
    if status == "cancelled" and order.status == "billed_to_room" and order.booking_id:
        # Cancelling a room-service order takes its food off the room's bill.
        booking = db.query(models.Booking).filter(models.Booking.id == order.booking_id).first()
        bill = bill_for_booking(db, booking) if booking else None
        if bill:
            total = sum(oi.qty * oi.price for oi in order.items)
            bill.restaurant_charges = max(round((bill.restaurant_charges or 0) - total, 2), 0)
            recompute_bill(db, bill, bill.booking, refresh_room_charges=False)
    order.status = status
    db.commit()
    db.refresh(order)
    return _order_to_out(order)
