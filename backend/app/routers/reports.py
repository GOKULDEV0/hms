from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles
from ..timeutil import hotel_today
from .inventory import _current_stock, _item_to_out
from ..payroll_logic import advance_totals

router = APIRouter(prefix="/api/reports", tags=["reports"])

_OPS_REPORT_ROLES = require_roles("admin", "manager", "receptionist")
_FINANCE_REPORT_ROLES = require_roles("admin", "manager")


def _bookable_room_ids(db: Session, house_id: int | None = None):
    query = db.query(models.Space.id, models.Space.house_id).filter(
        models.Space.kind == models.SpaceKind.room,
        models.Space.is_bookable == True,  # noqa: E712
    )
    if house_id:
        query = query.filter(models.Space.house_id == house_id)
    return query.all()


def _room_ids_for_booking(db: Session, booking: models.Booking, house_room_ids: dict[int, list[int]]) -> list[int]:
    if booking.booking_type == models.BookingType.whole_house:
        return house_room_ids.get(booking.house_id, [])
    valid_room_ids = set(house_room_ids.get(booking.house_id, []))
    return [bs.space_id for bs in booking.spaces if bs.space_id in valid_room_ids]


@router.get("/dashboard", response_model=schemas.DashboardSummary)
def dashboard_summary(db: Session = Depends(get_db), current_user: models.User = Depends(_OPS_REPORT_ROLES)):
    today = hotel_today()
    can_see_finance = current_user.role in (models.UserRole.admin, models.UserRole.manager)

    checkins_today = db.query(models.Booking).filter(
        models.Booking.check_in_date == today,
        models.Booking.status != models.BookingStatus.cancelled,
    ).count()
    checkouts_today = db.query(models.Booking).filter(
        models.Booking.check_out_date == today,
        models.Booking.status != models.BookingStatus.cancelled,
    ).count()

    rooms = _bookable_room_ids(db)
    total_rooms = len(rooms)
    house_room_ids: dict[int, list[int]] = {}
    for room_id, house_id in rooms:
        house_room_ids.setdefault(house_id, []).append(room_id)

    occupied = set()
    active_bookings = db.query(models.Booking).filter(models.Booking.status == models.BookingStatus.checked_in).all()
    for b in active_bookings:
        for rid in _room_ids_for_booking(db, b, house_room_ids):
            occupied.add(rid)

    pending_dues_total = db.query(func.coalesce(func.sum(models.Bill.balance_due), 0)).join(models.Booking).filter(
        models.Bill.balance_due > 0,
        models.Booking.status != models.BookingStatus.cancelled,
    ).scalar()

    items = db.query(models.InventoryItem).all()
    low_stock_count = sum(1 for i in items if _current_stock(db, i.id) < i.min_threshold)

    pending_housekeeping = db.query(models.HousekeepingTask).filter(
        models.HousekeepingTask.status != models.HousekeepingStatus.done
    ).count()
    open_maintenance_requests = db.query(models.MaintenanceRequest).filter(
        models.MaintenanceRequest.status != models.MaintenanceStatus.resolved
    ).all()
    pending_maintenance = len(open_maintenance_requests)
    open_restaurant_orders = db.query(models.RestaurantOrder).filter(
        models.RestaurantOrder.status == "open"
    ).count()

    month_start = today.replace(day=1)
    month_end_exclusive = date(today.year + 1, 1, 1) if today.month == 12 else date(today.year, today.month + 1, 1)
    tomorrow = today + timedelta(days=1)

    revenue_today = db.query(func.coalesce(func.sum(models.Payment.amount), 0)).filter(
        models.Payment.paid_at >= datetime.combine(today, datetime.min.time()),
        models.Payment.paid_at < datetime.combine(tomorrow, datetime.min.time()),
    ).scalar()
    revenue_month = db.query(func.coalesce(func.sum(models.Payment.amount), 0)).filter(
        models.Payment.paid_at >= datetime.combine(month_start, datetime.min.time()),
        models.Payment.paid_at < datetime.combine(month_end_exclusive, datetime.min.time()),
    ).scalar()

    today_attendance = db.query(models.Attendance).filter(models.Attendance.date == today).all()
    total_employees = db.query(models.Employee).count()
    attendance_today = schemas.AttendanceBreakdown(
        present=sum(1 for a in today_attendance if a.status == models.AttendanceStatus.present),
        absent=sum(1 for a in today_attendance if a.status == models.AttendanceStatus.absent),
        half_day=sum(1 for a in today_attendance if a.status == models.AttendanceStatus.half_day),
        off=sum(1 for a in today_attendance if a.status == models.AttendanceStatus.off),
        hourly=sum(1 for a in today_attendance if a.status == models.AttendanceStatus.hourly),
        not_marked=max(total_employees - len(today_attendance), 0),
    )

    payroll_pending_month = 0.0
    month_str = today.strftime("%Y-%m")
    for emp in db.query(models.Employee).all():
        paid = db.query(func.coalesce(func.sum(
            models.SalaryPayment.amount + func.coalesce(models.SalaryPayment.advance_deducted, 0)
        ), 0)).filter(
            models.SalaryPayment.employee_id == emp.id,
            models.SalaryPayment.month == month_str,
        ).scalar()
        attendance = db.query(models.Attendance).filter(
            models.Attendance.employee_id == emp.id,
            models.Attendance.date >= month_start,
            models.Attendance.date < month_end_exclusive,
        ).all()
        present = sum(1 for a in attendance if a.status == models.AttendanceStatus.present)
        off_days = sum(1 for a in attendance if a.status == models.AttendanceStatus.off)
        half_day = sum(1 for a in attendance if a.status == models.AttendanceStatus.half_day)
        hours_total = sum((a.hours_worked or 0) for a in attendance if a.status == models.AttendanceStatus.hourly)
        days_in_month = (month_end_exclusive - month_start).days
        per_day = (emp.salary or 0) / days_in_month if days_in_month else 0
        calculated_amount = per_day * (present + off_days + half_day * 0.5 + (hours_total / 8.0))
        payroll_pending_month += max(round(calculated_amount - paid, 2), 0)

    total_guests = db.query(models.Guest).count()
    new_guests_month = db.query(models.Guest).filter(
        models.Guest.created_at >= datetime.combine(month_start, datetime.min.time()),
        models.Guest.created_at < datetime.combine(month_end_exclusive, datetime.min.time()),
    ).count()
    active_companies = db.query(models.Company).count()

    company_revenue_month = 0.0
    company_bookings = db.query(models.Booking).join(models.Bill).join(models.Guest, models.Booking.guest_id == models.Guest.id).filter(
        models.Bill.billed_to == models.BillTo.company,
        models.Booking.check_out_date >= month_start,
        models.Booking.check_out_date < month_end_exclusive,
        models.Booking.status.in_([models.BookingStatus.checked_in, models.BookingStatus.checked_out]),
    ).all()
    for b in company_bookings:
        bill = db.query(models.Bill).filter(models.Bill.booking_id == b.id).first()
        if bill:
            company_revenue_month += bill.total_amount

    warranty_cutoff = today + timedelta(days=30)
    assets_expiring = db.query(models.Asset).filter(
        models.Asset.warranty_until.isnot(None),
        models.Asset.warranty_until >= today,
        models.Asset.warranty_until <= warranty_cutoff,
    ).all()

    needs_attention: list[schemas.NeedsAttentionItem] = []

    overdue_bills = db.query(models.Bill).join(models.Booking).filter(
        models.Bill.balance_due > 0,
        models.Booking.status == models.BookingStatus.checked_out,
    ).order_by(models.Bill.balance_due.desc()).limit(5).all()
    for bill in overdue_bills:
        guest_name = bill.booking.guest.full_name if bill.booking and bill.booking.guest else "Guest"
        needs_attention.append(schemas.NeedsAttentionItem(
            category="overdue_bill",
            label=f"{guest_name} · {bill.booking.booking_code if bill.booking else ''}",
            detail=f"₹{round(bill.balance_due, 2)} due",
            link="/billing",
        ))

    for asset in assets_expiring[:5]:
        needs_attention.append(schemas.NeedsAttentionItem(
            category="warranty_expiring",
            label=f"{asset.name} ({asset.space.house.name} · {asset.space.name})",
            detail=f"Warranty ends {asset.warranty_until}",
            link="/maintenance",
        ))

    unassigned = [
        r for r in open_maintenance_requests
        if not r.assigned_to and not r.vendor_name
    ][:5]
    for req in unassigned:
        needs_attention.append(schemas.NeedsAttentionItem(
            category="unassigned_maintenance",
            label=f"{req.issue} ({req.space.house.name} · {req.space.name})",
            detail=f"Reported {req.created_at.date()}",
            link="/maintenance",
        ))

    return schemas.DashboardSummary(
        date=today,
        checkins_today=checkins_today,
        checkouts_today=checkouts_today,
        occupied_rooms=len(occupied),
        total_rooms=total_rooms,
        pending_dues_total=round(pending_dues_total, 2) if can_see_finance else None,
        low_stock_count=low_stock_count,
        pending_housekeeping=pending_housekeeping,
        pending_maintenance=pending_maintenance,
        open_restaurant_orders=open_restaurant_orders,
        revenue_today=round(revenue_today, 2) if can_see_finance else None,
        revenue_month=round(revenue_month, 2) if can_see_finance else None,
        attendance_today=attendance_today,
        payroll_pending_month=round(payroll_pending_month, 2) if can_see_finance else None,
        total_guests=total_guests,
        new_guests_month=new_guests_month,
        active_companies=active_companies,
        company_revenue_month=round(company_revenue_month, 2) if can_see_finance else None,
        assets_warranty_expiring=len(assets_expiring),
        needs_attention=needs_attention if can_see_finance else [n for n in needs_attention if n.category != "overdue_bill"],
    )


@router.get("/occupancy", response_model=schemas.OccupancyReport)
def occupancy_report(
    from_date: date,
    to_date: date,
    db: Session = Depends(get_db),
    _=Depends(_OPS_REPORT_ROLES),
):
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="to_date must be on or after from_date")
    days = (to_date - from_date).days + 1
    to_date_exclusive = to_date + timedelta(days=1)

    houses = db.query(models.House).all()
    bookings = db.query(models.Booking).filter(
        models.Booking.status != models.BookingStatus.cancelled,
        models.Booking.check_in_date < to_date_exclusive,
        models.Booking.check_out_date > from_date,
    ).all()

    rooms = _bookable_room_ids(db)
    house_room_ids: dict[int, list[int]] = {}
    for room_id, house_id in rooms:
        house_room_ids.setdefault(house_id, []).append(room_id)

    result = []
    total_booked = 0
    total_possible = 0
    for house in houses:
        room_count = len(house_room_ids.get(house.id, []))
        possible = room_count * days
        booked = 0
        for b in bookings:
            if b.house_id != house.id:
                continue
            overlap_start = max(b.check_in_date, from_date)
            overlap_end = min(b.check_out_date, to_date_exclusive)
            nights = max((overlap_end - overlap_start).days, 0)
            room_n = room_count if b.booking_type == models.BookingType.whole_house else len(
                [bs for bs in b.spaces if bs.space_id in set(house_room_ids.get(house.id, []))]
            )
            booked += nights * room_n
        pct = round(booked / possible * 100, 1) if possible else 0.0
        result.append(schemas.HouseOccupancy(
            house_id=house.id,
            house_name=house.name,
            total_rooms=room_count,
            booked_room_nights=booked,
            possible_room_nights=possible,
            occupancy_pct=pct,
        ))
        total_booked += booked
        total_possible += possible

    overall_pct = round(total_booked / total_possible * 100, 1) if total_possible else 0.0
    return schemas.OccupancyReport(
        from_date=from_date, to_date=to_date, houses=result, overall_occupancy_pct=overall_pct
    )


@router.get("/daily")
def daily_report(
    from_date: date,
    to_date: date,
    db: Session = Depends(get_db),
    _=Depends(_OPS_REPORT_ROLES),
):
    """Per-day occupied rooms (all houses) and payments received, for the charts and CSV export."""
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="to_date must be on or after from_date")
    rooms = _bookable_room_ids(db)
    total_rooms = len(rooms)
    bookable_ids = {room_id for room_id, _ in rooms}
    rooms_per_house: dict[int, int] = {}
    for _room_id, house_id in rooms:
        rooms_per_house[house_id] = rooms_per_house.get(house_id, 0) + 1

    bookings = db.query(models.Booking).filter(
        models.Booking.status != models.BookingStatus.cancelled,
        models.Booking.check_in_date <= to_date,
        models.Booking.check_out_date > from_date,
    ).all()

    end_exclusive = datetime.combine(to_date + timedelta(days=1), datetime.min.time())
    payments = db.query(models.Payment).filter(
        models.Payment.paid_at >= datetime.combine(from_date, datetime.min.time()),
        models.Payment.paid_at < end_exclusive,
    ).all()
    paid_by_day: dict[date, float] = {}
    for p in payments:
        paid_by_day[p.paid_at.date()] = paid_by_day.get(p.paid_at.date(), 0.0) + p.amount

    days = []
    current = from_date
    while current <= to_date:
        occupied = 0
        for b in bookings:
            if not (b.check_in_date <= current < b.check_out_date):
                continue
            if b.booking_type == models.BookingType.whole_house:
                occupied += rooms_per_house.get(b.house_id, 0)
            else:
                occupied += len([bs for bs in b.spaces if bs.space_id in bookable_ids])
        pct = round(occupied / total_rooms * 100, 1) if total_rooms else 0.0
        days.append({
            "date": current.isoformat(),
            "occupied_rooms": occupied,
            "total_rooms": total_rooms,
            "occupancy_pct": pct,
            "payments_received": round(paid_by_day.get(current, 0.0), 2),
        })
        current += timedelta(days=1)
    return {"from_date": from_date.isoformat(), "to_date": to_date.isoformat(), "days": days}


@router.get("/revenue", response_model=schemas.RevenueReport)
def revenue_report(
    from_date: date,
    to_date: date,
    db: Session = Depends(get_db),
    _=Depends(_FINANCE_REPORT_ROLES),
):
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="to_date must be on or after from_date")
    to_date_exclusive = to_date + timedelta(days=1)

    bookings = db.query(models.Booking).filter(
        models.Booking.check_out_date >= from_date,
        models.Booking.check_out_date <= to_date,
        models.Booking.status.in_([models.BookingStatus.checked_in, models.BookingStatus.checked_out]),
    ).all()

    houses_map: dict[int, schemas.HouseRevenue] = {}
    total_revenue = 0.0
    for b in bookings:
        bill = db.query(models.Bill).filter(models.Bill.booking_id == b.id).first()
        if not bill:
            continue
        total_revenue += bill.total_amount
        hr = houses_map.get(b.house_id)
        if not hr:
            house = db.query(models.House).filter(models.House.id == b.house_id).first()
            hr = schemas.HouseRevenue(house_id=b.house_id, house_name=house.name if house else "?", revenue=0, bookings_count=0)
        hr.revenue = round(hr.revenue + bill.total_amount, 2)
        hr.bookings_count += 1
        houses_map[b.house_id] = hr

    total_payments_received = db.query(func.coalesce(func.sum(models.Payment.amount), 0)).filter(
        models.Payment.paid_at >= datetime.combine(from_date, datetime.min.time()),
        models.Payment.paid_at < datetime.combine(to_date_exclusive, datetime.min.time()),
    ).scalar()

    outstanding_dues = db.query(func.coalesce(func.sum(models.Bill.balance_due), 0)).join(models.Booking).filter(
        models.Bill.balance_due > 0,
        models.Booking.status != models.BookingStatus.cancelled,
    ).scalar()

    return schemas.RevenueReport(
        from_date=from_date,
        to_date=to_date,
        total_revenue=round(total_revenue, 2),
        total_payments_received=round(total_payments_received, 2),
        outstanding_dues=round(outstanding_dues, 2),
        houses=list(houses_map.values()),
    )


def workday_hours_setting(db: Session) -> float:
    setting = db.query(models.AppSetting).order_by(models.AppSetting.id.asc()).first()
    return setting.workday_hours if setting and setting.workday_hours else 8.0


def payroll_row(db: Session, emp: models.Employee, month: str, start: date, end: date, workday_hours: float) -> schemas.EmployeePayroll:
    payments = db.query(models.SalaryPayment).filter(
        models.SalaryPayment.employee_id == emp.id,
        models.SalaryPayment.month == month,
    ).all()
    paid = sum((p.amount or 0) + (p.advance_deducted or 0) for p in payments)
    attendance = db.query(models.Attendance).filter(
        models.Attendance.employee_id == emp.id,
        models.Attendance.date >= start,
        models.Attendance.date < end,
    ).all()
    present = sum(1 for a in attendance if a.status == models.AttendanceStatus.present)
    absent = sum(1 for a in attendance if a.status == models.AttendanceStatus.absent)
    half_day = sum(1 for a in attendance if a.status == models.AttendanceStatus.half_day)
    off_days = sum(1 for a in attendance if a.status == models.AttendanceStatus.off)
    hourly = sum(1 for a in attendance if a.status == models.AttendanceStatus.hourly)
    hours_total = sum((a.hours_worked or 0) for a in attendance if a.status == models.AttendanceStatus.hourly)

    days_in_month = (end - start).days
    per_day = (emp.salary or 0) / days_in_month if days_in_month else 0
    worked_units = present + off_days + half_day * 0.5 + (hours_total / workday_hours)
    calculated_amount = round(per_day * worked_units, 2)

    return schemas.EmployeePayroll(
        employee_id=emp.id,
        full_name=emp.full_name,
        role=emp.role,
        salary=emp.salary,
        paid_this_month=round(paid, 2),
        days_present=present,
        days_absent=absent,
        days_half_day=half_day,
        days_off=off_days,
        days_hourly=hourly,
        hours_worked_total=round(hours_total, 2),
        calculated_amount=calculated_amount,
        balance=round(calculated_amount - paid, 2),
        advance_pending=advance_totals(db, emp.id)["pending"],
    )


@router.get("/payroll", response_model=schemas.PayrollReport)
def payroll_report(month: str, db: Session = Depends(get_db), _=Depends(_FINANCE_REPORT_ROLES)):
    import re
    if not month or not re.match(r"^\d{4}-\d{2}$", month):
        raise HTTPException(status_code=400, detail="month must be in YYYY-MM format")
    try:
        year, mon = map(int, month.split("-"))
        start = date(year, mon, 1)
        end = date(year + 1, 1, 1) if mon == 12 else date(year, mon + 1, 1)
    except ValueError:
        raise HTTPException(status_code=400, detail="month must be in YYYY-MM format")

    workday_hours = workday_hours_setting(db)
    employees = db.query(models.Employee).order_by(models.Employee.full_name).all()
    result = [payroll_row(db, emp, month, start, end, workday_hours) for emp in employees]
    total_paid = sum(r.paid_this_month for r in result)

    return schemas.PayrollReport(month=month, total_paid=round(total_paid, 2), employees=result)


@router.get("/inventory", response_model=schemas.InventoryReport)
def inventory_report(
    from_date: date | None = None,
    to_date: date | None = None,
    db: Session = Depends(get_db),
    _=Depends(_OPS_REPORT_ROLES),
):
    if from_date and to_date and to_date < from_date:
        raise HTTPException(status_code=400, detail="to_date must be on or after from_date")
    items = db.query(models.InventoryItem).order_by(models.InventoryItem.name).all()
    low_stock = [_item_to_out(db, i) for i in items]
    low_stock = [i for i in low_stock if i.low_stock]

    query = db.query(models.StockTransaction)
    if from_date:
        query = query.filter(models.StockTransaction.created_at >= datetime.combine(from_date, datetime.min.time()))
    if to_date:
        query = query.filter(models.StockTransaction.created_at < datetime.combine(to_date + timedelta(days=1), datetime.min.time()))
    txns = query.all()

    purchase_cost = sum((t.cost or 0) for t in txns if t.txn_type == models.StockTxnType.purchase)
    consumption_cost = sum((t.cost or 0) for t in txns if t.txn_type == models.StockTxnType.consumption)
    expense_cost = sum((t.cost or 0) for t in txns if t.txn_type == models.StockTxnType.expense)

    return schemas.InventoryReport(
        low_stock_items=low_stock,
        purchase_cost=round(purchase_cost, 2),
        consumption_cost=round(consumption_cost, 2),
        expense_cost=round(expense_cost, 2),
    )
