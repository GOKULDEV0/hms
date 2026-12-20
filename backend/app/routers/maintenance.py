from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/maintenance", tags=["maintenance"])


def _check_employee(db: Session, employee_id: int | None):
    if employee_id is not None and not db.query(models.Employee).filter(models.Employee.id == employee_id).first():
        raise HTTPException(status_code=404, detail="Employee not found")


def _request_to_out(req: models.MaintenanceRequest) -> schemas.MaintenanceRequestOut:
    return schemas.MaintenanceRequestOut(
        id=req.id,
        space_id=req.space_id,
        space_name=req.space.name,
        house_name=req.space.house.name,
        asset_id=req.asset_id,
        asset_name=req.asset.name if req.asset_id and req.asset else None,
        category=req.category or "General",
        issue=req.issue,
        status=req.status,
        assigned_to=req.assigned_to,
        assigned_name=req.employee.full_name if req.assigned_to and req.employee else None,
        vendor_name=req.vendor_name,
        priority=req.priority or "normal",
        repair_cost=req.repair_cost,
        resolution_notes=req.resolution_notes,
        created_at=req.created_at,
        resolved_at=req.resolved_at,
    )


@router.get("/requests", response_model=list[schemas.MaintenanceRequestOut])
def list_requests(
    house_id: int | None = None,
    status: models.MaintenanceStatus | None = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    query = db.query(models.MaintenanceRequest).join(models.Space)
    if house_id:
        query = query.filter(models.Space.house_id == house_id)
    if status:
        query = query.filter(models.MaintenanceRequest.status == status)
    requests = query.order_by(models.MaintenanceRequest.id.desc()).all()
    return [_request_to_out(r) for r in requests]


@router.post("/requests", response_model=schemas.MaintenanceRequestOut)
def create_request(payload: schemas.MaintenanceRequestCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Room/space not found")
    if payload.asset_id is not None:
        asset = db.query(models.Asset).filter(models.Asset.id == payload.asset_id).first()
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")
        if asset.space_id != payload.space_id:
            raise HTTPException(status_code=400, detail="Asset does not belong to the selected room/space")
    _check_employee(db, payload.assigned_to)
    if not (payload.issue or "").strip():
        raise HTTPException(status_code=400, detail="Issue description is required")
    if payload.repair_cost is not None and payload.repair_cost < 0:
        raise HTTPException(status_code=400, detail="Repair cost cannot be negative")
    req = models.MaintenanceRequest(
        space_id=payload.space_id,
        asset_id=payload.asset_id,
        category=(payload.category or "General").strip() or "General",
        issue=payload.issue.strip(),
        assigned_to=payload.assigned_to,
        vendor_name=(payload.vendor_name or "").strip() or None,
        priority=payload.priority or "normal",
        repair_cost=payload.repair_cost,
        created_at=hotel_now(),
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return _request_to_out(req)


@router.patch("/requests/{request_id}", response_model=schemas.MaintenanceRequestOut)
def update_request(request_id: int, payload: schemas.MaintenanceRequestUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    req = db.query(models.MaintenanceRequest).filter(models.MaintenanceRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Maintenance request not found")

    fields = payload.model_fields_set
    if "space_id" in fields and payload.space_id is not None:
        space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Room/space not found")
        req.space_id = payload.space_id
    if "asset_id" in fields:
        if payload.asset_id is not None:
            asset = db.query(models.Asset).filter(models.Asset.id == payload.asset_id).first()
            if not asset:
                raise HTTPException(status_code=404, detail="Asset not found")
            if asset.space_id != req.space_id:
                raise HTTPException(status_code=400, detail="Asset does not belong to the selected room/space")
        req.asset_id = payload.asset_id
    if "issue" in fields:
        issue = (payload.issue or "").strip()
        if not issue:
            raise HTTPException(status_code=400, detail="Issue description cannot be blank")
        req.issue = issue
    if "category" in fields:
        req.category = (payload.category or "General").strip() or "General"
    if "assigned_to" in fields:
        _check_employee(db, payload.assigned_to)
        req.assigned_to = payload.assigned_to
    if "vendor_name" in fields:
        req.vendor_name = (payload.vendor_name or "").strip() or None
    if "priority" in fields and payload.priority is not None:
        req.priority = payload.priority
    if "repair_cost" in fields:
        if payload.repair_cost is not None and payload.repair_cost < 0:
            raise HTTPException(status_code=400, detail="Repair cost cannot be negative")
        req.repair_cost = payload.repair_cost
    if "resolution_notes" in fields:
        req.resolution_notes = (payload.resolution_notes or "").strip() or None
    if "status" in fields and payload.status is not None:
        req.status = payload.status
        if payload.status == models.MaintenanceStatus.resolved:
            req.resolved_at = hotel_now()
        else:
            req.resolved_at = None

    db.commit()
    db.refresh(req)
    return _request_to_out(req)


@router.delete("/requests/{request_id}")
def delete_request(request_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    req = db.query(models.MaintenanceRequest).filter(models.MaintenanceRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Maintenance request not found")
    db.delete(req)
    db.commit()
    return {"ok": True}


# ---------- Assets ----------

def _asset_to_out(asset: models.Asset) -> schemas.AssetOut:
    return schemas.AssetOut(
        id=asset.id,
        space_id=asset.space_id,
        space_name=asset.space.name,
        house_name=asset.space.house.name,
        name=asset.name,
        purchase_date=asset.purchase_date,
        purchase_price=asset.purchase_price,
        vendor_name=asset.vendor_name,
        warranty_until=asset.warranty_until,
        warranty_number=asset.warranty_number,
        serial_number=asset.serial_number,
        notes=asset.notes,
        is_active=True if asset.is_active is None else asset.is_active,
    )


@router.get("/assets", response_model=list[schemas.AssetOut])
def list_assets(house_id: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.Asset).join(models.Space)
    if house_id:
        query = query.filter(models.Space.house_id == house_id)
    assets = query.order_by(models.Asset.id.desc()).all()
    return [_asset_to_out(a) for a in assets]


@router.put("/assets/{asset_id}", response_model=schemas.AssetOut)
def update_asset(asset_id: int, payload: schemas.AssetUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    asset = db.query(models.Asset).filter(models.Asset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    data = payload.model_dump(exclude_unset=True)
    if "space_id" in data:
        if data["space_id"] is None:
            raise HTTPException(status_code=400, detail="Choose the area for this asset")
        space = db.query(models.Space).filter(models.Space.id == data["space_id"]).first()
        if not space:
            raise HTTPException(status_code=404, detail="Room/space not found")
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Asset name cannot be empty")
        data["name"] = name
    if "purchase_price" in data and data["purchase_price"] is not None and data["purchase_price"] < 0:
        raise HTTPException(status_code=400, detail="Purchase price cannot be negative")
    for field, value in data.items():
        setattr(asset, field, value)
    db.commit()
    db.refresh(asset)
    return _asset_to_out(asset)


@router.post("/assets", response_model=schemas.AssetOut)
def create_asset(payload: schemas.AssetCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Room/space not found")
    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Asset name cannot be empty")
    if payload.purchase_price is not None and payload.purchase_price < 0:
        raise HTTPException(status_code=400, detail="Purchase price cannot be negative")
    data = payload.model_dump()
    data["name"] = name
    asset = models.Asset(**data)
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return _asset_to_out(asset)


@router.delete("/assets/{asset_id}")
def delete_asset(asset_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    asset = db.query(models.Asset).filter(models.Asset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    req_count = db.query(models.MaintenanceRequest).filter(models.MaintenanceRequest.asset_id == asset_id).count()
    if req_count > 0:
        asset.is_active = False
        db.commit()
        return {"ok": True, "archived": True, "detail": f"Asset has {req_count} issue(s) on record and was retired instead."}
    db.delete(asset)
    db.commit()
    return {"ok": True, "archived": False}
