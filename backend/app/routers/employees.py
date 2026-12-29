from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles, get_current_user

router = APIRouter(prefix="/api/employees", tags=["employees"])


@router.get("", response_model=list[schemas.EmployeeOut])
def list_employees(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    employees = db.query(models.Employee).order_by(models.Employee.full_name).all()
    if current_user.role in (models.UserRole.admin, models.UserRole.manager):
        return employees
    # Keep staff dropdowns working for all roles without leaking salary/phone PII.
    return [
        schemas.EmployeeOut(
            id=e.id, user_id=e.user_id if e.user_id == current_user.id else None,
            full_name=e.full_name, role=e.role,
            phone=None, salary=None, joining_date=None,
            is_active=True if e.is_active is None else e.is_active,
            is_housekeeping_duty=bool(e.is_housekeeping_duty),
        )
        for e in employees
    ]


@router.get("/{employee_id}", response_model=schemas.EmployeeOut)
def get_employee(
    employee_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    employee = db.query(models.Employee).filter(models.Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    return employee


@router.post("", response_model=schemas.EmployeeOut)
def create_employee(
    payload: schemas.EmployeeCreate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    full_name = (payload.full_name or "").strip()
    role = (payload.role or "").strip()
    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required")
    if not role:
        raise HTTPException(status_code=400, detail="Role is required")
    if payload.salary is not None and payload.salary < 0:
        raise HTTPException(status_code=400, detail="Salary cannot be negative")
    data = payload.model_dump()
    data["full_name"] = full_name
    data["role"] = role
    employee = models.Employee(**data)
    db.add(employee)
    db.commit()
    db.refresh(employee)
    return employee


@router.put("/{employee_id}", response_model=schemas.EmployeeOut)
def update_employee(
    employee_id: int,
    payload: schemas.EmployeeUpdate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    employee = db.query(models.Employee).filter(models.Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    data = payload.model_dump(exclude_unset=True)
    if "full_name" in data:
        name = (data["full_name"] or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Full name cannot be blank")
        data["full_name"] = name
    if "role" in data:
        role = (data["role"] or "").strip()
        if not role:
            raise HTTPException(status_code=400, detail="Role cannot be blank")
        data["role"] = role
    if "salary" in data and data["salary"] is not None and data["salary"] < 0:
        raise HTTPException(status_code=400, detail="Salary cannot be negative")
    for field, value in data.items():
        setattr(employee, field, value)
    db.commit()
    db.refresh(employee)
    return employee


@router.delete("/{employee_id}")
def delete_employee(
    employee_id: int,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    employee = db.query(models.Employee).filter(models.Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    has_records = (
        db.query(models.Attendance).filter(models.Attendance.employee_id == employee_id).first()
        or db.query(models.SalaryPayment).filter(models.SalaryPayment.employee_id == employee_id).first()
        or db.query(models.EmployeeAdvance).filter(models.EmployeeAdvance.employee_id == employee_id).first()
    )
    if has_records:
        employee.is_active = False
        db.commit()
        return {"ok": True, "archived": True, "detail": "Employee has attendance/payroll history and was deactivated instead."}
    db.query(models.HousekeepingTask).filter(models.HousekeepingTask.assigned_to == employee_id).update({"assigned_to": None}, synchronize_session=False)
    db.query(models.LinenLog).filter(models.LinenLog.assigned_to == employee_id).update({"assigned_to": None}, synchronize_session=False)
    db.query(models.ServiceLog).filter(models.ServiceLog.assigned_to == employee_id).update({"assigned_to": None}, synchronize_session=False)
    db.query(models.MaintenanceRequest).filter(models.MaintenanceRequest.assigned_to == employee_id).update({"assigned_to": None}, synchronize_session=False)
    db.query(models.RestaurantOrder).filter(models.RestaurantOrder.taken_by == employee_id).update({"taken_by": None}, synchronize_session=False)
    db.delete(employee)
    db.commit()
    return {"ok": True, "archived": False}
