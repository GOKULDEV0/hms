import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, require_roles
from ..models import AppSetting
from ..schemas import AppSettingOut, AppSettingUpdate, DEFAULT_CHECKLIST
from ..timeutil import set_day_cutoff, validate_hhmm

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _get_or_create(db: Session) -> AppSetting:
    row = db.query(AppSetting).order_by(AppSetting.id.asc()).first()
    if not row:
        row = AppSetting(
            hotel_name="Rockfort Hotel",
            currency_symbol="₹",
            timezone="Asia/Kolkata",
            workday_hours=8.0,
            day_cutoff_time="12:00",
            auto_assign_time="09:00",
            default_checklist_json=json.dumps(DEFAULT_CHECKLIST),
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    set_day_cutoff(row.day_cutoff_time or "12:00")
    return row


def _to_out(row: AppSetting) -> AppSettingOut:
    try:
        checklist = json.loads(row.default_checklist_json) if row.default_checklist_json else list(DEFAULT_CHECKLIST)
    except Exception:
        checklist = list(DEFAULT_CHECKLIST)
    return AppSettingOut(
        hotel_name=row.hotel_name or "Rockfort Hotel",
        address=row.address,
        phone=row.phone,
        email=row.email,
        gstin=row.gstin,
        currency_symbol=row.currency_symbol or "₹",
        timezone=row.timezone or "Asia/Kolkata",
        workday_hours=row.workday_hours or 8.0,
        day_cutoff_time=row.day_cutoff_time or "12:00",
        auto_assign_time=row.auto_assign_time or "09:00",
        last_auto_assign_date=row.last_auto_assign_date,
        default_checklist=checklist,
        invoice_footer=row.invoice_footer,
    )


@router.get("", response_model=AppSettingOut)
def get_settings(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return _to_out(_get_or_create(db))


@router.put("", response_model=AppSettingOut)
def update_settings(
    payload: AppSettingUpdate,
    db: Session = Depends(get_db),
    _=Depends(require_roles("admin", "manager")),
):
    row = _get_or_create(db)
    fields = payload.model_fields_set
    if "hotel_name" in fields:
        name = (payload.hotel_name or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Hotel name cannot be blank")
        row.hotel_name = name
    if "address" in fields:
        row.address = (payload.address or "").strip() or None
    if "phone" in fields:
        row.phone = (payload.phone or "").strip() or None
    if "email" in fields:
        row.email = (payload.email or "").strip() or None
    if "gstin" in fields:
        row.gstin = (payload.gstin or "").strip() or None
    if "currency_symbol" in fields:
        sym = (payload.currency_symbol or "").strip()
        if not sym:
            raise HTTPException(status_code=400, detail="Currency symbol cannot be blank")
        row.currency_symbol = sym
    if "timezone" in fields:
        tz = (payload.timezone or "").strip()
        if not tz:
            raise HTTPException(status_code=400, detail="Timezone cannot be blank")
        row.timezone = tz
    if "workday_hours" in fields:
        if payload.workday_hours is None or payload.workday_hours <= 0 or payload.workday_hours > 24:
            raise HTTPException(status_code=400, detail="Workday hours must be between 0.5 and 24")
        row.workday_hours = payload.workday_hours
    if "day_cutoff_time" in fields:
        valid = validate_hhmm(payload.day_cutoff_time)
        if not valid:
            raise HTTPException(status_code=400, detail="Day cutoff time must be in HH:MM (24-hour) format")
        row.day_cutoff_time = valid
        set_day_cutoff(valid)
    if "auto_assign_time" in fields:
        valid = validate_hhmm(payload.auto_assign_time)
        if not valid:
            raise HTTPException(status_code=400, detail="Auto-assign time must be in HH:MM (24-hour) format")
        row.auto_assign_time = valid
    if "default_checklist" in fields:
        cleaned = [s.strip() for s in (payload.default_checklist or []) if s and s.strip()]
        row.default_checklist_json = json.dumps(cleaned or DEFAULT_CHECKLIST)
    if "invoice_footer" in fields:
        row.invoice_footer = (payload.invoice_footer or "").strip() or None
    db.commit()
    db.refresh(row)
    return _to_out(row)
