from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user, require_roles
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

_INVENTORY_MANAGE_ROLES = require_roles("admin", "manager", "receptionist")


def _current_stock(db: Session, item_id: int) -> float:
    purchased = db.query(func.coalesce(func.sum(models.StockTransaction.qty), 0)).filter(
        models.StockTransaction.item_id == item_id,
        models.StockTransaction.txn_type == models.StockTxnType.purchase,
    ).scalar()
    consumed = db.query(func.coalesce(func.sum(models.StockTransaction.qty), 0)).filter(
        models.StockTransaction.item_id == item_id,
        models.StockTransaction.txn_type == models.StockTxnType.consumption,
    ).scalar()
    return round(purchased - consumed, 3)


def _item_to_out(db: Session, item: models.InventoryItem) -> schemas.InventoryItemOut:
    stock = _current_stock(db, item.id)
    return schemas.InventoryItemOut(
        id=item.id,
        name=item.name,
        unit=item.unit,
        min_threshold=item.min_threshold,
        current_stock=stock,
        low_stock=stock < item.min_threshold,
    )


@router.get("/items", response_model=list[schemas.InventoryItemOut])
def list_items(db: Session = Depends(get_db), _=Depends(get_current_user)):
    items = db.query(models.InventoryItem).order_by(models.InventoryItem.name).all()
    return [_item_to_out(db, i) for i in items]


@router.post("/items", response_model=schemas.InventoryItemOut)
def create_item(payload: schemas.InventoryItemCreate, db: Session = Depends(get_db), _=Depends(_INVENTORY_MANAGE_ROLES)):
    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Product name cannot be empty")
    if payload.min_threshold < 0:
        raise HTTPException(status_code=400, detail="Low-stock threshold cannot be negative")
    item = models.InventoryItem(
        name=name,
        unit=(payload.unit or "").strip() or None,
        min_threshold=payload.min_threshold,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _item_to_out(db, item)


@router.put("/items/{item_id}", response_model=schemas.InventoryItemOut)
def update_item(item_id: int, payload: schemas.InventoryItemUpdate, db: Session = Depends(get_db), _=Depends(_INVENTORY_MANAGE_ROLES)):
    item = db.query(models.InventoryItem).filter(models.InventoryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory item not found")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Product name cannot be empty")
        data["name"] = name
    if "unit" in data:
        data["unit"] = (data["unit"] or "").strip() or None
    if "min_threshold" in data:
        if data["min_threshold"] is None or data["min_threshold"] < 0:
            raise HTTPException(status_code=400, detail="Low-stock threshold cannot be negative")
    for field, value in data.items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)
    return _item_to_out(db, item)


@router.get("/low-stock", response_model=list[schemas.InventoryItemOut])
def low_stock_items(db: Session = Depends(get_db), _=Depends(get_current_user)):
    items = db.query(models.InventoryItem).order_by(models.InventoryItem.name).all()
    out = [_item_to_out(db, i) for i in items]
    return [o for o in out if o.low_stock]


@router.get("/transactions", response_model=list[schemas.StockTransactionOut])
def list_transactions(
    item_id: int | None = None,
    house_id: int | None = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    query = db.query(models.StockTransaction)
    if item_id:
        query = query.filter(models.StockTransaction.item_id == item_id)
    if house_id:
        query = query.join(models.Space, models.StockTransaction.space_id == models.Space.id).filter(
            models.Space.house_id == house_id
        )
    txns = query.order_by(models.StockTransaction.id.desc()).all()

    out = []
    for t in txns:
        space = db.query(models.Space).filter(models.Space.id == t.space_id).first() if t.space_id else None
        item = db.query(models.InventoryItem).filter(models.InventoryItem.id == t.item_id).first() if t.item_id else None
        out.append(schemas.StockTransactionOut(
            id=t.id,
            item_id=t.item_id,
            item_name=item.name if item else "",
            space_id=t.space_id,
            space_name=space.name if space else None,
            house_name=space.house.name if space else None,
            txn_type=t.txn_type,
            qty=t.qty,
            cost=t.cost,
            note=t.note,
            created_at=t.created_at,
        ))
    return out


@router.post("/transactions", response_model=schemas.StockTransactionOut)
def create_transaction(payload: schemas.StockTransactionCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    if payload.space_id:
        space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Room/space not found")

    if payload.cost is not None and payload.cost < 0:
        raise HTTPException(status_code=400, detail="Cost cannot be negative")

    if payload.txn_type == models.StockTxnType.expense:
        # General expense: money spent with no product, so no item and no stock movement.
        if not payload.cost or payload.cost <= 0:
            raise HTTPException(status_code=400, detail="Enter the expense amount")
        if not (payload.note or "").strip():
            raise HTTPException(status_code=400, detail="Describe what this expense was for")
        item = None
        item_id = None
        qty = None
    else:
        if payload.item_id is None:
            raise HTTPException(status_code=400, detail="Choose a product for this transaction")
        item = db.query(models.InventoryItem).filter(models.InventoryItem.id == payload.item_id).with_for_update().first()
        if not item:
            raise HTTPException(status_code=404, detail="Inventory item not found")
        if not payload.qty or payload.qty <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be greater than zero")
        if payload.txn_type == models.StockTxnType.consumption:
            stock = _current_stock(db, payload.item_id)
            if payload.qty > stock:
                raise HTTPException(status_code=400, detail=f"Not enough stock: only {stock} {item.unit or 'units'} available")
        item_id = payload.item_id
        qty = payload.qty

    txn = models.StockTransaction(
        item_id=item_id,
        space_id=payload.space_id,
        txn_type=payload.txn_type,
        qty=qty,
        cost=payload.cost,
        note=payload.note,
        created_at=hotel_now(),
    )
    db.add(txn)
    db.commit()
    db.refresh(txn)

    space = db.query(models.Space).filter(models.Space.id == txn.space_id).first() if txn.space_id else None
    return schemas.StockTransactionOut(
        id=txn.id,
        item_id=txn.item_id,
        item_name=item.name if item else "",
        space_id=txn.space_id,
        space_name=space.name if space else None,
        house_name=space.house.name if space else None,
        txn_type=txn.txn_type,
        qty=txn.qty,
        cost=txn.cost,
        note=txn.note,
        created_at=txn.created_at,
    )
