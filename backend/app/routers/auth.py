from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import verify_password, hash_password, create_access_token
from ..deps import get_current_user, require_roles

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=schemas.Token)
def login(payload: schemas.LoginRequest, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.username == payload.username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is disabled")
    token = create_access_token({"sub": str(user.id), "role": user.role.value})
    return schemas.Token(access_token=token)


@router.get("/me", response_model=schemas.UserOut)
def me(current_user: models.User = Depends(get_current_user)):
    return current_user


@router.get("/users", response_model=list[schemas.UserOut])
def list_users(
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin")),
):
    return db.query(models.User).order_by(models.User.id).all()


@router.post("/users", response_model=schemas.UserOut)
def create_user(
    payload: schemas.UserCreate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin")),
):
    username = (payload.username or "").strip()
    if not username:
        raise HTTPException(status_code=400, detail="Username is required")
    if db.query(models.User).filter(models.User.username == username).first():
        raise HTTPException(status_code=400, detail="Username already exists")
    if not payload.password or len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if not (payload.full_name or "").strip():
        raise HTTPException(status_code=400, detail="Full name is required")
    user = models.User(
        username=username,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.put("/users/{user_id}", response_model=schemas.UserOut)
def update_user(
    user_id: int,
    payload: schemas.UserUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin")),
):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    fields = payload.model_fields_set
    if "full_name" in fields:
        name = (payload.full_name or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Full name cannot be blank")
        user.full_name = name
    if "role" in fields and payload.role is not None:
        if user.id == current_user.id and payload.role != models.UserRole.admin:
            raise HTTPException(status_code=400, detail="You cannot remove your own admin role")
        if user.role == models.UserRole.admin and payload.role != models.UserRole.admin:
            active_admins = db.query(models.User).filter(
                models.User.role == models.UserRole.admin,
                models.User.is_active == True,
                models.User.id != user.id,
            ).count()
            if active_admins == 0:
                raise HTTPException(status_code=400, detail="At least one active admin is required")
        user.role = payload.role
    if "is_active" in fields and payload.is_active is not None:
        if user.id == current_user.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="You cannot disable your own account")
        if user.role == models.UserRole.admin and not payload.is_active:
            active_admins = db.query(models.User).filter(
                models.User.role == models.UserRole.admin,
                models.User.is_active == True,
                models.User.id != user.id,
            ).count()
            if active_admins == 0:
                raise HTTPException(status_code=400, detail="At least one active admin is required")
        user.is_active = payload.is_active
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/{user_id}/reset-password")
def admin_reset_password(
    user_id: int,
    payload: schemas.AdminResetPasswordRequest,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin")),
):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if not payload.new_password or len(payload.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}


@router.delete("/users/{user_id}")
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin")),
):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account")
    if user.role == models.UserRole.admin:
        other_admins = db.query(models.User).filter(
            models.User.role == models.UserRole.admin,
            models.User.id != user.id,
        ).count()
        if other_admins == 0:
            raise HTTPException(status_code=400, detail="Cannot delete the last admin account")
    db.query(models.Booking).filter(models.Booking.created_by == user.id).update({"created_by": None}, synchronize_session=False)
    db.query(models.Employee).filter(models.Employee.user_id == user.id).update({"user_id": None}, synchronize_session=False)
    db.delete(user)
    db.commit()
    return {"ok": True}


@router.post("/change-password")
def change_password(
    payload: schemas.ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if not payload.new_password or len(payload.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters")
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}
