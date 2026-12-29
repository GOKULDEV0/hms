from datetime import date, datetime
from typing import Optional, List

from pydantic import BaseModel, ConfigDict

from .models import (
    UserRole, SpaceKind, BathroomType, BookingType, BookingStatus, BillStatus, BillTo, PaymentMode,
    HousekeepingStatus, AttendanceStatus, StockTxnType, MaintenanceStatus,
)


# ---------- Auth ----------

class LoginRequest(BaseModel):
    username: str
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    full_name: str
    role: UserRole
    is_active: bool


class UserCreate(BaseModel):
    username: str
    password: str
    full_name: str
    role: UserRole = UserRole.receptionist


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class AdminResetPasswordRequest(BaseModel):
    new_password: str


# ---------- House / Space (Room Setup) ----------

class SpaceCreate(BaseModel):
    kind: SpaceKind = SpaceKind.room
    name: str
    floor: Optional[str] = None
    room_type: Optional[str] = None
    bathroom_type: Optional[BathroomType] = BathroomType.none
    bathroom_name: Optional[str] = None
    amenities: Optional[str] = None
    is_bookable: bool = True
    service_types: Optional[List[str]] = None


class SpaceUpdate(BaseModel):
    kind: Optional[SpaceKind] = None
    name: Optional[str] = None
    floor: Optional[str] = None
    room_type: Optional[str] = None
    bathroom_type: Optional[BathroomType] = None
    bathroom_name: Optional[str] = None
    amenities: Optional[str] = None
    is_bookable: Optional[bool] = None
    service_types: Optional[List[str]] = None


class DailyServiceUpdate(BaseModel):
    done: Optional[bool] = None
    assigned_to: Optional[int] = None


class SpaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    house_id: int
    parent_space_id: Optional[int]
    kind: SpaceKind
    name: str
    floor: Optional[str]
    room_type: Optional[str]
    bathroom_type: Optional[BathroomType]
    amenities: Optional[str]
    service_types: Optional[str]
    is_bookable: bool


class HouseCreate(BaseModel):
    name: str
    building: Optional[str] = None
    floor: Optional[str] = None
    address: Optional[str] = None
    notes: Optional[str] = None
    spaces: Optional[List[SpaceCreate]] = None


class HouseUpdate(BaseModel):
    name: Optional[str] = None
    building: Optional[str] = None
    floor: Optional[str] = None
    address: Optional[str] = None
    notes: Optional[str] = None


class HouseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    building: Optional[str]
    floor: Optional[str]
    address: Optional[str]
    notes: Optional[str]
    spaces: List[SpaceOut] = []


# ---------- Companies (corporate accounts) ----------

class CompanyRateCreate(BaseModel):
    house_id: int
    discount_percent: float = 0


class CompanyRateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    house_id: int
    house_name: str
    discount_percent: float


class CompanyCreate(BaseModel):
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    contact_name: Optional[str] = None
    contact_designation: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    credit_limit: Optional[float] = None
    payment_due_days: Optional[int] = None
    default_discount_percent: float = 0
    notes: Optional[str] = None


class CompanyUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    contact_name: Optional[str] = None
    contact_designation: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    credit_limit: Optional[float] = None
    payment_due_days: Optional[int] = None
    default_discount_percent: Optional[float] = None
    notes: Optional[str] = None


class CompanyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    address: Optional[str]
    phone: Optional[str]
    email: Optional[str]
    gstin: Optional[str]
    contact_name: Optional[str]
    contact_designation: Optional[str]
    contact_phone: Optional[str]
    contact_email: Optional[str]
    credit_limit: Optional[float]
    payment_due_days: Optional[int]
    default_discount_percent: float
    notes: Optional[str]
    created_at: datetime
    rates: List[CompanyRateOut] = []


# ---------- Guests ----------

class GuestCreate(BaseModel):
    full_name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    id_proof_type: Optional[str] = None
    id_proof_number: Optional[str] = None
    address: Optional[str] = None
    preferences: Optional[str] = None
    company_id: Optional[int] = None


class GuestUpdate(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    id_proof_type: Optional[str] = None
    id_proof_number: Optional[str] = None
    address: Optional[str] = None
    preferences: Optional[str] = None
    company_id: Optional[int] = None


class GuestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    full_name: str
    phone: Optional[str]
    email: Optional[str]
    id_proof_type: Optional[str]
    id_proof_number: Optional[str]
    address: Optional[str]
    preferences: Optional[str]
    company_id: Optional[int]
    company_name: Optional[str] = None
    created_at: datetime


class GuestFeedbackCreate(BaseModel):
    guest_id: int
    booking_id: Optional[int] = None
    rating: int
    comments: Optional[str] = None


class GuestFeedbackUpdate(BaseModel):
    rating: Optional[int] = None
    comments: Optional[str] = None
    booking_id: Optional[int] = None


class GuestFeedbackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    guest_id: int
    guest_name: Optional[str] = None
    booking_id: Optional[int] = None
    booking_code: Optional[str] = None
    rating: Optional[int] = None
    comments: Optional[str] = None
    created_at: datetime


# ---------- Bookings ----------

class BookingCreate(BaseModel):
    guest_id: int
    additional_guest_ids: List[int] = []
    house_id: int
    booking_type: BookingType
    space_ids: List[int] = []  # ignored when booking_type == whole_house
    check_in_date: date
    check_out_date: date
    price_per_night: Optional[float] = None
    stay_amount: Optional[float] = None  # total room charge for the whole stay, typed directly
    billed_to: Optional[BillTo] = None   # guest or company; defaults to guest
    adults: int = 1
    children: int = 0
    notes: Optional[str] = None


class CheckInIn(BaseModel):
    """Optional body for check-in: when the guest actually arrived (hotel local time)."""
    check_in_at: Optional[datetime] = None


class BookingUpdate(BaseModel):
    guest_id: Optional[int] = None
    additional_guest_ids: Optional[List[int]] = None
    booking_type: Optional[BookingType] = None
    space_ids: Optional[List[int]] = None
    check_in_date: Optional[date] = None
    check_out_date: Optional[date] = None
    price_per_night: Optional[float] = None
    stay_amount: Optional[float] = None
    adults: Optional[int] = None
    children: Optional[int] = None
    notes: Optional[str] = None


class GroupRoomIn(BaseModel):
    space_id: int
    guest_id: int
    additional_guest_ids: List[int] = []
    price_per_night: Optional[float] = None
    stay_amount: Optional[float] = None


class BookingGroupCreate(BaseModel):
    """A whole-house booking: one guest and one stay amount per room."""
    house_id: int
    check_in_date: date
    check_out_date: date
    bill_mode: str = "separate"          # "unified" or "separate"
    billed_to: BillTo = BillTo.guest     # guest or company
    rooms: List[GroupRoomIn] = []
    notes: Optional[str] = None


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    booking_code: str
    guest_id: int
    house_id: int
    house_name: Optional[str] = None
    booking_type: BookingType
    check_in_date: date
    check_out_date: date
    price_per_night: Optional[float]
    stay_amount: Optional[float] = None
    group_code: Optional[str] = None
    bill_mode: Optional[str] = None
    adults: Optional[int] = 1
    children: Optional[int] = 0
    notes: Optional[str] = None
    actual_check_in: Optional[datetime]
    actual_check_out: Optional[datetime]
    status: BookingStatus
    guest_name: Optional[str] = None
    additional_guest_ids: List[int] = []
    additional_guest_names: List[str] = []
    guest_names: List[str] = []
    room_names: List[str] = []
    room_ids: List[int] = []
    created_at: Optional[datetime] = None


# ---------- Billing ----------

class PaymentCreate(BaseModel):
    amount: float
    mode: PaymentMode
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: Optional[datetime] = None


class PaymentUpdate(BaseModel):
    amount: Optional[float] = None
    mode: Optional[PaymentMode] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: Optional[datetime] = None


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    amount: float
    mode: PaymentMode
    reference: Optional[str]
    notes: Optional[str] = None
    paid_at: datetime


class BillUpdate(BaseModel):
    room_charges: Optional[float] = None  # edits the booking's stay amount (not for unified group bills)
    extra_charges: Optional[float] = None
    tax_percent: Optional[float] = None
    discount_amount: Optional[float] = None
    advance_paid: Optional[float] = None
    billed_to: Optional[BillTo] = None


class BillOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    booking_id: int
    room_charges: float
    extra_charges: float
    restaurant_charges: float = 0
    tax_percent: float
    tax_amount: float
    discount_amount: float
    advance_paid: float
    total_amount: float
    balance_due: float
    status: BillStatus
    billed_to: BillTo
    company_name: Optional[str] = None
    is_group_bill: bool = False
    payments: List[PaymentOut] = []


class BillSummaryOut(BaseModel):
    bill_id: int
    booking_id: int
    booking_code: str
    guest_name: str
    house_name: str
    check_in_date: date
    check_out_date: date
    total_amount: float
    balance_due: float
    status: BillStatus
    billed_to: BillTo
    company_name: Optional[str] = None


# ---------- Employees / Staff Management ----------

class EmployeeCreate(BaseModel):
    full_name: str
    role: str
    phone: Optional[str] = None
    salary: Optional[float] = None
    joining_date: Optional[date] = None
    user_id: Optional[int] = None
    is_active: bool = True
    is_housekeeping_duty: bool = False


class EmployeeUpdate(BaseModel):
    full_name: Optional[str] = None
    role: Optional[str] = None
    phone: Optional[str] = None
    salary: Optional[float] = None
    joining_date: Optional[date] = None
    user_id: Optional[int] = None
    is_active: Optional[bool] = None
    is_housekeeping_duty: Optional[bool] = None


class EmployeeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_id: Optional[int] = None
    full_name: str
    role: str
    phone: Optional[str]
    salary: Optional[float]
    joining_date: Optional[date]
    is_active: bool = True
    is_housekeeping_duty: bool = False


class AttendanceEntry(BaseModel):
    employee_id: int
    status: AttendanceStatus
    hours_worked: Optional[float] = None


class AttendanceBulkCreate(BaseModel):
    date: date
    entries: List[AttendanceEntry]


class AttendanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    employee_id: int
    date: date
    status: AttendanceStatus
    hours_worked: Optional[float] = None


class SalaryPaymentCreate(BaseModel):
    employee_id: int
    month: str  # "2026-12"
    amount: float
    advance_deducted: float = 0
    mode: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: Optional[datetime] = None


class SalaryPaymentUpdate(BaseModel):
    month: Optional[str] = None
    amount: Optional[float] = None
    advance_deducted: Optional[float] = None
    mode: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: Optional[datetime] = None


class SalaryPaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    employee_id: int
    month: str
    amount: float
    advance_deducted: float
    mode: Optional[str] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    paid_at: datetime


class AdvanceCreate(BaseModel):
    employee_id: int
    amount: float
    mode: Optional[str] = None
    note: Optional[str] = None
    given_at: Optional[datetime] = None


class AdvanceUpdate(BaseModel):
    amount: Optional[float] = None
    mode: Optional[str] = None
    note: Optional[str] = None
    given_at: Optional[datetime] = None


class AdvanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    employee_id: int
    amount: float
    mode: Optional[str] = None
    note: Optional[str] = None
    given_at: datetime


# ---------- Housekeeping ----------

class ChecklistItem(BaseModel):
    label: str
    done: bool = False


DEFAULT_CHECKLIST = ["Bedsheet changed", "Bathroom cleaned", "Amenities refilled"]


class HousekeepingTaskCreate(BaseModel):
    space_id: int
    assigned_to: Optional[int] = None
    checklist: Optional[List[str]] = None
    notes: Optional[str] = None
    priority: Optional[str] = "normal"
    due_date: Optional[date] = None


class HousekeepingTaskUpdate(BaseModel):
    space_id: Optional[int] = None
    status: Optional[HousekeepingStatus] = None
    assigned_to: Optional[int] = None
    checklist: Optional[List[ChecklistItem]] = None
    notes: Optional[str] = None
    priority: Optional[str] = None
    due_date: Optional[date] = None


class HousekeepingTaskOut(BaseModel):
    id: int
    space_id: int
    space_name: str
    house_name: str
    assigned_to: Optional[int]
    assigned_name: Optional[str]
    status: HousekeepingStatus
    checklist: List[ChecklistItem]
    notes: Optional[str]
    priority: Optional[str] = "normal"
    due_date: Optional[date] = None
    created_at: datetime
    completed_at: Optional[datetime]


class LinenLogCreate(BaseModel):
    space_id: int
    item: str
    qty_sent: int
    assigned_to: Optional[int] = None
    vendor_name: Optional[str] = None
    cost: Optional[float] = None
    notes: Optional[str] = None


class LinenLogUpdate(BaseModel):
    space_id: Optional[int] = None
    item: Optional[str] = None
    qty_sent: Optional[int] = None
    qty_returned: Optional[int] = None
    assigned_to: Optional[int] = None
    vendor_name: Optional[str] = None
    cost: Optional[float] = None
    notes: Optional[str] = None


class LinenLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    space_id: int
    item: str
    qty_sent: int
    qty_returned: int
    sent_at: datetime
    returned_at: Optional[datetime]
    house_id: Optional[int] = None
    space_name: Optional[str] = None
    house_name: Optional[str] = None
    assigned_to: Optional[int] = None
    assigned_name: Optional[str] = None
    vendor_name: Optional[str] = None
    cost: Optional[float] = None
    notes: Optional[str] = None


class LinenReturn(BaseModel):
    qty_returned: int


class LinenAssign(BaseModel):
    assigned_to: Optional[int] = None


# ---------- Inventory ----------

class InventoryItemCreate(BaseModel):
    name: str
    unit: Optional[str] = None
    min_threshold: float = 0


class InventoryItemUpdate(BaseModel):
    name: Optional[str] = None
    unit: Optional[str] = None
    min_threshold: Optional[float] = None
    is_active: Optional[bool] = None


class InventoryItemOut(BaseModel):
    id: int
    name: str
    unit: Optional[str]
    min_threshold: float
    current_stock: float
    low_stock: bool
    is_active: bool = True


class StockTransactionCreate(BaseModel):
    item_id: Optional[int] = None  # required for purchase/consumption, ignored for expense
    space_id: Optional[int] = None
    txn_type: StockTxnType
    qty: Optional[float] = None  # required for purchase/consumption
    cost: Optional[float] = None  # the amount; required for expense
    note: Optional[str] = None
    vendor_name: Optional[str] = None
    reference: Optional[str] = None


class StockTransactionUpdate(BaseModel):
    item_id: Optional[int] = None
    space_id: Optional[int] = None
    txn_type: Optional[StockTxnType] = None
    qty: Optional[float] = None
    cost: Optional[float] = None
    note: Optional[str] = None
    vendor_name: Optional[str] = None
    reference: Optional[str] = None


class StockTransactionOut(BaseModel):
    id: int
    item_id: Optional[int]
    item_name: str
    space_id: Optional[int]
    space_name: Optional[str]
    house_name: Optional[str]
    txn_type: StockTxnType
    qty: Optional[float]
    cost: Optional[float]
    note: Optional[str]
    vendor_name: Optional[str] = None
    reference: Optional[str] = None
    created_at: datetime


# ---------- Maintenance ----------

class MaintenanceRequestCreate(BaseModel):
    space_id: int
    asset_id: Optional[int] = None
    category: Optional[str] = "General"
    issue: str
    assigned_to: Optional[int] = None
    vendor_name: Optional[str] = None
    priority: Optional[str] = "normal"
    repair_cost: Optional[float] = None


class MaintenanceRequestUpdate(BaseModel):
    space_id: Optional[int] = None
    asset_id: Optional[int] = None
    category: Optional[str] = None
    issue: Optional[str] = None
    status: Optional[MaintenanceStatus] = None
    assigned_to: Optional[int] = None
    vendor_name: Optional[str] = None
    priority: Optional[str] = None
    repair_cost: Optional[float] = None
    resolution_notes: Optional[str] = None


class MaintenanceRequestOut(BaseModel):
    id: int
    space_id: int
    space_name: str
    house_name: str
    asset_id: Optional[int] = None
    asset_name: Optional[str] = None
    category: Optional[str] = "General"
    issue: str
    status: MaintenanceStatus
    assigned_to: Optional[int]
    assigned_name: Optional[str]
    vendor_name: Optional[str]
    priority: Optional[str] = "normal"
    repair_cost: Optional[float] = None
    resolution_notes: Optional[str] = None
    created_at: datetime
    resolved_at: Optional[datetime]


class AssetCreate(BaseModel):
    space_id: int
    name: str
    purchase_date: Optional[date] = None
    purchase_price: Optional[float] = None
    vendor_name: Optional[str] = None
    warranty_until: Optional[date] = None
    warranty_number: Optional[str] = None
    serial_number: Optional[str] = None
    notes: Optional[str] = None


class AssetUpdate(BaseModel):
    space_id: Optional[int] = None
    name: Optional[str] = None
    purchase_date: Optional[date] = None
    purchase_price: Optional[float] = None
    vendor_name: Optional[str] = None
    warranty_until: Optional[date] = None
    warranty_number: Optional[str] = None
    serial_number: Optional[str] = None
    notes: Optional[str] = None
    is_active: Optional[bool] = None


class AssetOut(BaseModel):
    id: int
    space_id: int
    space_name: str
    house_name: str
    name: str
    purchase_date: Optional[date]
    purchase_price: Optional[float]
    vendor_name: Optional[str]
    warranty_until: Optional[date]
    warranty_number: Optional[str]
    serial_number: Optional[str]
    notes: Optional[str]
    is_active: bool = True


# ---------- Restaurant / Room Service ----------

class MenuItemCreate(BaseModel):
    name: str
    price: float
    category: Optional[str] = None
    is_available: bool = True


class MenuItemUpdate(BaseModel):
    name: Optional[str] = None
    price: Optional[float] = None
    category: Optional[str] = None
    is_available: Optional[bool] = None


class MenuItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    price: float
    category: Optional[str]
    is_available: bool = True


class OrderItemCreate(BaseModel):
    menu_item_id: int
    qty: int = 1


class OrderItemOut(BaseModel):
    id: int
    menu_item_id: int
    menu_item_name: str
    qty: int
    price: float


class OrderCreate(BaseModel):
    booking_id: Optional[int] = None
    table_no: Optional[str] = None
    taken_by: Optional[int] = None
    notes: Optional[str] = None
    items: List[OrderItemCreate]


class OrderUpdate(BaseModel):
    booking_id: Optional[int] = None
    table_no: Optional[str] = None
    taken_by: Optional[int] = None
    notes: Optional[str] = None
    items: Optional[List[OrderItemCreate]] = None


class OrderStatusUpdate(BaseModel):
    status: str


class OrderOut(BaseModel):
    id: int
    booking_id: Optional[int]
    booking_code: Optional[str] = None
    room_label: Optional[str] = None  # room name(s) of the booking, e.g. "1002"
    guest_name: Optional[str] = None
    table_no: Optional[str]
    status: str
    taken_by: Optional[int]
    taken_by_name: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    items: List[OrderItemOut]
    total: float


# ---------- Reports & Dashboard ----------

class AttendanceBreakdown(BaseModel):
    present: int
    absent: int
    half_day: int
    off: int = 0
    hourly: int = 0
    not_marked: int


class NeedsAttentionItem(BaseModel):
    category: str
    label: str
    detail: str
    link: str


class DashboardSummary(BaseModel):
    date: date
    checkins_today: int
    checkouts_today: int
    occupied_rooms: int
    total_rooms: int
    pending_dues_total: Optional[float] = None
    low_stock_count: int
    pending_housekeeping: int
    pending_maintenance: int
    open_restaurant_orders: int
    revenue_today: Optional[float] = None
    revenue_month: Optional[float] = None
    attendance_today: AttendanceBreakdown
    payroll_pending_month: Optional[float] = None
    total_guests: int
    new_guests_month: int
    active_companies: int
    company_revenue_month: Optional[float] = None
    assets_warranty_expiring: int
    needs_attention: list["NeedsAttentionItem"]


class HouseOccupancy(BaseModel):
    house_id: int
    house_name: str
    total_rooms: int
    booked_room_nights: int
    possible_room_nights: int
    occupancy_pct: float


class OccupancyReport(BaseModel):
    from_date: date
    to_date: date
    houses: List[HouseOccupancy]
    overall_occupancy_pct: float


class HouseRevenue(BaseModel):
    house_id: int
    house_name: str
    revenue: float
    bookings_count: int


class RevenueReport(BaseModel):
    from_date: date
    to_date: date
    total_revenue: float
    total_payments_received: float
    outstanding_dues: float
    houses: List[HouseRevenue]


class EmployeePayroll(BaseModel):
    employee_id: int
    full_name: str
    role: str
    salary: Optional[float]
    paid_this_month: float
    days_present: int
    days_absent: int
    days_half_day: int
    days_off: int = 0
    days_hourly: int = 0
    hours_worked_total: float = 0
    calculated_amount: float = 0
    balance: float = 0
    advance_pending: float = 0


class PayrollReport(BaseModel):
    month: str
    total_paid: float
    employees: List[EmployeePayroll]


# ---------- Staff work log ----------

class WorkLogEntry(BaseModel):
    type: str  # housekeeping / maintenance / restaurant
    id: int
    employee_id: Optional[int]
    employee_name: Optional[str]
    description: str
    status: str
    date: datetime


class InventoryReport(BaseModel):
    low_stock_items: List[InventoryItemOut]
    purchase_cost: float
    consumption_cost: float
    expense_cost: float = 0


# ---------- Notifications ----------

class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    type: str
    message: str
    related_id: Optional[int]
    is_read: bool
    created_at: datetime


# ---------- App Settings ----------

class AppSettingUpdate(BaseModel):
    hotel_name: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    currency_symbol: Optional[str] = None
    timezone: Optional[str] = None
    workday_hours: Optional[float] = None
    day_cutoff_time: Optional[str] = None
    auto_assign_time: Optional[str] = None
    default_checklist: Optional[List[str]] = None
    invoice_footer: Optional[str] = None


class AppSettingOut(BaseModel):
    hotel_name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    currency_symbol: str = "₹"
    timezone: str = "Asia/Kolkata"
    workday_hours: float = 8.0
    day_cutoff_time: str = "12:00"
    auto_assign_time: str = "09:00"
    last_auto_assign_date: Optional[date] = None
    default_checklist: List[str] = []
    invoice_footer: Optional[str] = None
