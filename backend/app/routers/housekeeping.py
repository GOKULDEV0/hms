import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..schemas import DEFAULT_CHECKLIST
from ..timeutil import hotel_now

router = APIRouter(prefix="/api/housekeeping", tags=["housekeeping"])


def _task_to_out(task: models.HousekeepingTask) -> schemas.HousekeepingTaskOut:
    try:
        checklist = json.loads(task.checklist_json) if task.checklist_json else []
    except (ValueError, TypeError):
        checklist = []
    return schemas.HousekeepingTaskOut(
        id=task.id,
        space_id=task.space_id,
        space_name=task.space.name,
        house_name=task.space.house.name,
        assigned_to=task.assigned_to,
        assigned_name=task.employee.full_name if task.assigned_to and task.employee else None,
        status=task.status,
        checklist=[schemas.ChecklistItem(**c) for c in checklist],
        notes=task.notes,
        priority=task.priority or "normal",
        due_date=task.due_date,
        created_at=task.created_at,
        completed_at=task.completed_at,
    )


def _check_employee(db: Session, employee_id: int | None):
    if employee_id is not None and not db.query(models.Employee).filter(models.Employee.id == employee_id).first():
        raise HTTPException(status_code=404, detail="Employee not found")


@router.get("/tasks", response_model=list[schemas.HousekeepingTaskOut])
def list_tasks(
    house_id: int | None = None,
    status: models.HousekeepingStatus | None = None,
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    query = db.query(models.HousekeepingTask).join(models.Space)
    if house_id:
        query = query.filter(models.Space.house_id == house_id)
    if status:
        query = query.filter(models.HousekeepingTask.status == status)
    tasks = query.order_by(models.HousekeepingTask.id.desc()).all()
    return [_task_to_out(t) for t in tasks]


@router.post("/tasks", response_model=schemas.HousekeepingTaskOut)
def create_task(payload: schemas.HousekeepingTaskCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Room/space not found")
    _check_employee(db, payload.assigned_to)

    labels = payload.checklist if payload.checklist is not None else DEFAULT_CHECKLIST
    checklist = [{"label": label, "done": False} for label in labels]

    task = models.HousekeepingTask(
        space_id=payload.space_id,
        assigned_to=payload.assigned_to,
        checklist_json=json.dumps(checklist),
        notes=payload.notes,
        priority=payload.priority or "normal",
        due_date=payload.due_date,
        created_at=hotel_now(),
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return _task_to_out(task)


@router.patch("/tasks/{task_id}", response_model=schemas.HousekeepingTaskOut)
def update_task(task_id: int, payload: schemas.HousekeepingTaskUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    task = db.query(models.HousekeepingTask).filter(models.HousekeepingTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    fields = payload.model_fields_set
    if "space_id" in fields and payload.space_id is not None:
        space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Room/space not found")
        task.space_id = payload.space_id
    if "assigned_to" in fields:
        _check_employee(db, payload.assigned_to)
        task.assigned_to = payload.assigned_to
    if "notes" in fields:
        task.notes = (payload.notes or "").strip() or None
    if "priority" in fields and payload.priority is not None:
        task.priority = payload.priority
    if "due_date" in fields:
        task.due_date = payload.due_date
    if "checklist" in fields and payload.checklist is not None:
        task.checklist_json = json.dumps([c.model_dump() for c in payload.checklist])
    if "status" in fields and payload.status is not None:
        task.status = payload.status
        if payload.status == models.HousekeepingStatus.done:
            task.completed_at = hotel_now()
        else:
            task.completed_at = None

    db.commit()
    db.refresh(task)
    return _task_to_out(task)


@router.delete("/tasks/{task_id}")
def delete_task(task_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    task = db.query(models.HousekeepingTask).filter(models.HousekeepingTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(task)
    db.commit()
    return {"ok": True}


# ---------- Linen ----------

def _linen_to_out(log: models.LinenLog) -> schemas.LinenLogOut:
    space = log.space
    return schemas.LinenLogOut(
        id=log.id,
        space_id=log.space_id,
        item=log.item,
        qty_sent=log.qty_sent or 0,
        qty_returned=log.qty_returned or 0,
        sent_at=log.sent_at,
        returned_at=log.returned_at,
        house_id=space.house_id if space else None,
        space_name=space.name if space else None,
        house_name=space.house.name if space and space.house else None,
        assigned_to=log.assigned_to,
        assigned_name=log.employee.full_name if log.employee else None,
        vendor_name=log.vendor_name,
        cost=log.cost,
        notes=log.notes,
    )


@router.get("/linen", response_model=list[schemas.LinenLogOut])
def list_linen(house_id: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    query = db.query(models.LinenLog)
    if house_id:
        query = query.join(models.Space).filter(models.Space.house_id == house_id)
    return [_linen_to_out(log) for log in query.order_by(models.LinenLog.id.desc()).all()]


@router.post("/linen", response_model=schemas.LinenLogOut)
def create_linen_log(payload: schemas.LinenLogCreate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Room/space not found")
    _check_employee(db, payload.assigned_to)
    item_name = (payload.item or "").strip()
    if not item_name:
        raise HTTPException(status_code=400, detail="Linen item name is required")
    if payload.qty_sent <= 0:
        raise HTTPException(status_code=400, detail="Quantity sent must be greater than zero")
    if payload.cost is not None and payload.cost < 0:
        raise HTTPException(status_code=400, detail="Cost cannot be negative")
    log = models.LinenLog(
        space_id=payload.space_id,
        item=item_name,
        qty_sent=payload.qty_sent,
        assigned_to=payload.assigned_to,
        vendor_name=(payload.vendor_name or "").strip() or None,
        cost=payload.cost,
        notes=(payload.notes or "").strip() or None,
        sent_at=hotel_now(),
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return _linen_to_out(log)


@router.put("/linen/{log_id}", response_model=schemas.LinenLogOut)
def update_linen(log_id: int, payload: schemas.LinenLogUpdate, db: Session = Depends(get_db), _=Depends(get_current_user)):
    log = db.query(models.LinenLog).filter(models.LinenLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Linen log not found")
    fields = payload.model_fields_set
    if "space_id" in fields and payload.space_id is not None:
        space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Room/space not found")
        log.space_id = payload.space_id
    if "item" in fields:
        name = (payload.item or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Linen item name cannot be blank")
        log.item = name
    if "qty_sent" in fields:
        if payload.qty_sent is None or payload.qty_sent <= 0:
            raise HTTPException(status_code=400, detail="Quantity sent must be greater than zero")
        log.qty_sent = payload.qty_sent
    if "qty_returned" in fields:
        val = 0 if payload.qty_returned is None else payload.qty_returned
        if val < 0 or val > (log.qty_sent or 0):
            raise HTTPException(status_code=400, detail=f"Returned quantity must be between 0 and {log.qty_sent or 0}")
        log.qty_returned = val
        log.returned_at = hotel_now() if val > 0 else None
    elif (log.qty_returned or 0) > (log.qty_sent or 0):
        raise HTTPException(status_code=400, detail="Quantity sent cannot be less than quantity already returned")
    if "assigned_to" in fields:
        _check_employee(db, payload.assigned_to)
        log.assigned_to = payload.assigned_to
    if "vendor_name" in fields:
        log.vendor_name = (payload.vendor_name or "").strip() or None
    if "cost" in fields:
        if payload.cost is not None and payload.cost < 0:
            raise HTTPException(status_code=400, detail="Cost cannot be negative")
        log.cost = payload.cost
    if "notes" in fields:
        log.notes = (payload.notes or "").strip() or None
    db.commit()
    db.refresh(log)
    return _linen_to_out(log)


@router.delete("/linen/{log_id}")
def delete_linen(log_id: int, db: Session = Depends(get_db), _=Depends(get_current_user)):
    log = db.query(models.LinenLog).filter(models.LinenLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Linen log not found")
    db.delete(log)
    db.commit()
    return {"ok": True}


@router.patch("/linen/{log_id}/return", response_model=schemas.LinenLogOut)
def return_linen(log_id: int, payload: schemas.LinenReturn, db: Session = Depends(get_db), _=Depends(get_current_user)):
    log = db.query(models.LinenLog).filter(models.LinenLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Linen log not found")
    if payload.qty_returned < 0 or payload.qty_returned > (log.qty_sent or 0):
        raise HTTPException(status_code=400, detail=f"Returned quantity must be between 0 and {log.qty_sent or 0}")
    log.qty_returned = payload.qty_returned
    log.returned_at = hotel_now() if payload.qty_returned > 0 else None
    db.commit()
    db.refresh(log)
    return _linen_to_out(log)


@router.patch("/linen/{log_id}/assign", response_model=schemas.LinenLogOut)
def assign_linen(log_id: int, payload: schemas.LinenAssign, db: Session = Depends(get_db), _=Depends(get_current_user)):
    log = db.query(models.LinenLog).filter(models.LinenLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Linen log not found")
    _check_employee(db, payload.assigned_to)
    log.assigned_to = payload.assigned_to
    db.commit()
    db.refresh(log)
    return _linen_to_out(log)
