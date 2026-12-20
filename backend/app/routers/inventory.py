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
        is_active=True if item.is_active is None else item.is_active,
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


@router.delete("/items/{item_id}")
def delete_item(item_id: int, db: Session = Depends(get_db), _=Depends(require_roles("admin", "manager"))):
    item = db.query(models.InventoryItem).filter(models.InventoryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory item not found")
    txn_count = db.query(models.StockTransaction).filter(models.StockTransaction.item_id == item_id).count()
    if txn_count > 0:
        item.is_active = False
        db.commit()
        return {"ok": True, "archived": True, "detail": f"Item has {txn_count} transaction(s) and was archived instead."}
    db.delete(item)
    db.commit()
    return {"ok": True, "archived": False}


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
            vendor_name=t.vendor_name,
            reference=t.reference,
            created_at=t.created_at,
        ))
    return out


@router.post("/transactions", response_model=schemas.StockTransactionOut)
def create_transaction(payload: schemas.StockTransactionCreate, db: Session = Depends(get_db), _=Depends(_INVENTORY_MANAGE_ROLES)):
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
        vendor_name=(payload.vendor_name or "").strip() or None,
        reference=(payload.reference or "").strip() or None,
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
        vendor_name=txn.vendor_name,
        reference=txn.reference,
        created_at=txn.created_at,
    )


@router.put("/transactions/{txn_id}", response_model=schemas.StockTransactionOut)
def update_transaction(
    txn_id: int,
    payload: schemas.StockTransactionUpdate,
    db: Session = Depends(get_db),
    _=Depends(_INVENTORY_MANAGE_ROLES),
):
    txn = db.query(models.StockTransaction).filter(models.StockTransaction.id == txn_id).with_for_update().first()
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")
    fields = payload.model_fields_set
    new_type = payload.txn_type if "txn_type" in fields and payload.txn_type is not None else txn.txn_type
    new_item_id = payload.item_id if "item_id" in fields else txn.item_id
    new_space_id = payload.space_id if "space_id" in fields else txn.space_id
    new_qty = payload.qty if "qty" in fields else txn.qty
    new_cost = payload.cost if "cost" in fields else txn.cost
    new_note = payload.note if "note" in fields else txn.note

    if new_space_id is not None:
        if not db.query(models.Space).filter(models.Space.id == new_space_id).first():
            raise HTTPException(status_code=404, detail="Room/space not found")
    if new_cost is not None and new_cost < 0:
        raise HTTPException(status_code=400, detail="Cost cannot be negative")

    if new_type == models.StockTxnType.expense:
        if not new_cost or new_cost <= 0:
            raise HTTPException(status_code=400, detail="Enter the expense amount")
        if not (new_note or "").strip():
            raise HTTPException(status_code=400, detail="Describe what this expense was for")
        new_item_id = None
        new_qty = None
    else:
        if new_item_id is None:
            raise HTTPException(status_code=400, detail="Choose a product for this transaction")
        item_obj = db.query(models.InventoryItem).filter(models.InventoryItem.id == new_item_id).first()
        if not item_obj:
            raise HTTPException(status_code=404, detail="Inventory item not found")
        if not new_qty or new_qty <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be greater than zero")

    txn.txn_type = new_type
    txn.item_id = new_item_id
    txn.space_id = new_space_id
    txn.qty = new_qty
    txn.cost = new_cost
    txn.note = new_note
    if "vendor_name" in fields:
        txn.vendor_name = (payload.vendor_name or "").strip() or None
    if "reference" in fields:
        txn.reference = (payload.reference or "").strip() or None
    db.flush()

    if new_item_id is not None and _current_stock(db, new_item_id) < 0:
        db.rollback()
        raise HTTPException(status_code=400, detail="This edit would make stock negative")

    db.commit()
    db.refresh(txn)
    item = db.query(models.InventoryItem).filter(models.InventoryItem.id == txn.item_id).first() if txn.item_id else None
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
        vendor_name=txn.vendor_name,
        reference=txn.reference,
        created_at=txn.created_at,
    )


@router.delete("/transactions/{txn_id}")
def delete_transaction(
    txn_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    txn = db.query(models.StockTransaction).filter(models.StockTransaction.id == txn_id).first()
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")
    item_id = txn.item_id
    db.delete(txn)
    db.flush()
    if item_id is not None and _current_stock(db, item_id) < 0:
        db.rollback()
        raise HTTPException(status_code=400, detail="Cannot delete this purchase because stock has already been consumed")
    db.commit()
    return {"ok": True}
