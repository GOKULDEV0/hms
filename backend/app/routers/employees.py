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
            id=e.id, full_name=e.full_name, role=e.role, phone=None, salary=None, joining_date=None
        )
        for e in employees
    ]


@router.post("", response_model=schemas.EmployeeOut)
def create_employee(
    payload: schemas.EmployeeCreate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin", "manager")),
):
    employee = models.Employee(**payload.model_dump())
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
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(employee, field, value)
    db.commit()
    db.refresh(employee)
    return employee
