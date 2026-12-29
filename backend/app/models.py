import enum
from datetime import datetime, date

from sqlalchemy import (
    Column, Integer, String, Float, Boolean, Date, DateTime,
    ForeignKey, Text, Enum, UniqueConstraint
)
from sqlalchemy.orm import relationship

from .database import Base


# ---------- Users & Roles ----------

class UserRole(str, enum.Enum):
    admin = "admin"
    manager = "manager"
    receptionist = "receptionist"
    housekeeping = "housekeeping"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    username = Column(String, unique=True, nullable=False, index=True)
    password_hash = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.receptionist)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- Location tree: House -> Space (hall / room / bathroom) ----------

class House(Base):
    __tablename__ = "houses"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    building = Column(String, nullable=True)
    floor = Column(String, nullable=True)
    address = Column(String, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    spaces = relationship("Space", back_populates="house", cascade="all, delete-orphan")


class SpaceKind(str, enum.Enum):
    hall = "hall"
    room = "room"
    bathroom = "bathroom"


class BathroomType(str, enum.Enum):
    attached = "attached"
    common = "common"
    none = "none"


class Space(Base):
    """A node in the house's location tree: the common hall, a bookable room, or a bathroom."""
    __tablename__ = "spaces"

    id = Column(Integer, primary_key=True)
    house_id = Column(Integer, ForeignKey("houses.id"), nullable=False)
    parent_space_id = Column(Integer, ForeignKey("spaces.id"), nullable=True)

    kind = Column(Enum(SpaceKind), nullable=False, default=SpaceKind.room)
    name = Column(String, nullable=False)          # e.g. "Room 1", "Common Hall"
    floor = Column(String, nullable=True)

    room_type = Column(String, nullable=True)      # e.g. Single, Double, Deluxe
    bathroom_type = Column(Enum(BathroomType), nullable=True, default=BathroomType.none)
    amenities = Column(Text, nullable=True)
    service_types = Column(Text, nullable=True)    # comma-separated recurring services for this room

    is_bookable = Column(Boolean, default=True)    # rooms are bookable; halls/bathrooms generally are not

    house = relationship("House", back_populates="spaces")
    parent = relationship("Space", remote_side=[id], back_populates="children")
    children = relationship("Space", back_populates="parent")


# ---------- Companies (corporate accounts) ----------

class Company(Base):
    __tablename__ = "companies"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    address = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    email = Column(String, nullable=True)
    gstin = Column(String, nullable=True)
    contact_name = Column(String, nullable=True)
    contact_designation = Column(String, nullable=True)
    contact_phone = Column(String, nullable=True)
    contact_email = Column(String, nullable=True)
    credit_limit = Column(Float, nullable=True)
    payment_due_days = Column(Integer, nullable=True)
    default_discount_percent = Column(Float, default=0)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    rates = relationship("CompanyRate", cascade="all, delete-orphan")


class CompanyRate(Base):
    """Negotiated room-rate discount for a company at a specific house."""
    __tablename__ = "company_rates"

    id = Column(Integer, primary_key=True)
    company_id = Column(Integer, ForeignKey("companies.id"), nullable=False)
    house_id = Column(Integer, ForeignKey("houses.id"), nullable=False)
    discount_percent = Column(Float, default=0)

    house = relationship("House")

    @property
    def house_name(self):
        return self.house.name if self.house else ""


# ---------- Guests ----------

class Guest(Base):
    __tablename__ = "guests"

    id = Column(Integer, primary_key=True)
    full_name = Column(String, nullable=False)
    phone = Column(String, nullable=True)
    email = Column(String, nullable=True)
    id_proof_type = Column(String, nullable=True)
    id_proof_number = Column(String, nullable=True)
    address = Column(String, nullable=True)
    preferences = Column(Text, nullable=True)
    company_id = Column(Integer, ForeignKey("companies.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    company = relationship("Company")

    @property
    def company_name(self):
        return self.company.name if self.company else None


class GuestFeedback(Base):
    __tablename__ = "guest_feedback"

    id = Column(Integer, primary_key=True)
    guest_id = Column(Integer, ForeignKey("guests.id"), nullable=False)
    booking_id = Column(Integer, ForeignKey("bookings.id"), nullable=True)
    rating = Column(Integer, nullable=True)
    comments = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    guest = relationship("Guest")
    booking = relationship("Booking")


# ---------- Bookings ----------

class BookingType(str, enum.Enum):
    whole_house = "whole_house"
    rooms = "rooms"


class BookingStatus(str, enum.Enum):
    booked = "booked"
    checked_in = "checked_in"
    checked_out = "checked_out"
    cancelled = "cancelled"


class Booking(Base):
    __tablename__ = "bookings"

    id = Column(Integer, primary_key=True)
    booking_code = Column(String, unique=True, nullable=False)
    guest_id = Column(Integer, ForeignKey("guests.id"), nullable=False)
    house_id = Column(Integer, ForeignKey("houses.id"), nullable=False)

    booking_type = Column(Enum(BookingType), nullable=False, default=BookingType.rooms)
    check_in_date = Column(Date, nullable=False)
    check_out_date = Column(Date, nullable=False)
    price_per_night = Column(Float, nullable=True)
    stay_amount = Column(Float, nullable=True)  # total room charge typed in directly at booking
    group_code = Column(String, nullable=True)  # shared by the per-room bookings of one whole-house booking
    bill_mode = Column(String, nullable=True)   # "unified" (one bill for the group) or "separate"
    adults = Column(Integer, default=1)
    children = Column(Integer, default=0)
    notes = Column(Text, nullable=True)
    actual_check_in = Column(DateTime, nullable=True)
    actual_check_out = Column(DateTime, nullable=True)
    status = Column(Enum(BookingStatus), nullable=False, default=BookingStatus.booked)

    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    guest = relationship("Guest")
    house = relationship("House")
    spaces = relationship("BookingSpace", back_populates="booking", cascade="all, delete-orphan")
    co_guests = relationship("BookingGuest", back_populates="booking", cascade="all, delete-orphan")
    bill = relationship("Bill", back_populates="booking", uselist=False)


class BookingGuest(Base):
    """Additional guests / members staying under the same booking."""
    __tablename__ = "booking_guests"
    __table_args__ = (
        UniqueConstraint("booking_id", "guest_id", name="uq_booking_guest"),
    )

    id = Column(Integer, primary_key=True)
    booking_id = Column(Integer, ForeignKey("bookings.id"), nullable=False)
    guest_id = Column(Integer, ForeignKey("guests.id"), nullable=False)

    booking = relationship("Booking", back_populates="co_guests")
    guest = relationship("Guest")


class BookingSpace(Base):
    """Which room(s) are included in a booking."""
    __tablename__ = "booking_spaces"

    id = Column(Integer, primary_key=True)
    booking_id = Column(Integer, ForeignKey("bookings.id"), nullable=False)
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=False)

    booking = relationship("Booking", back_populates="spaces")
    space = relationship("Space")


# ---------- Billing ----------

class BillStatus(str, enum.Enum):
    paid = "paid"
    partial = "partial"
    due = "due"


class BillTo(str, enum.Enum):
    guest = "guest"
    company = "company"


class Bill(Base):
    __tablename__ = "bills"

    id = Column(Integer, primary_key=True)
    booking_id = Column(Integer, ForeignKey("bookings.id"), unique=True, nullable=False)

    room_charges = Column(Float, default=0)
    extra_charges = Column(Float, default=0)
    restaurant_charges = Column(Float, default=0)  # room-service food, added by restaurant orders
    tax_percent = Column(Float, default=0)
    tax_amount = Column(Float, default=0)
    discount_amount = Column(Float, default=0)
    advance_paid = Column(Float, default=0)
    total_amount = Column(Float, default=0)
    balance_due = Column(Float, default=0)
    status = Column(Enum(BillStatus), default=BillStatus.due)
    billed_to = Column(Enum(BillTo), default=BillTo.guest)

    created_at = Column(DateTime, default=datetime.utcnow)

    booking = relationship("Booking", back_populates="bill")
    payments = relationship("Payment", back_populates="bill", cascade="all, delete-orphan")

    @property
    def company_name(self):
        guest = self.booking.guest if self.booking else None
        company = guest.company if guest else None
        return company.name if company else None

    @property
    def is_group_bill(self):
        """True for a unified bill covering several rooms; its room charges are the group total."""
        b = self.booking
        return bool(b and b.group_code and b.bill_mode == "unified")


class PaymentMode(str, enum.Enum):
    cash = "cash"
    card = "card"
    upi = "upi"
    online = "online"          # online / net banking
    bank_transfer = "bank_transfer"
    split = "split"


class Payment(Base):
    __tablename__ = "payments"

    id = Column(Integer, primary_key=True)
    bill_id = Column(Integer, ForeignKey("bills.id"), nullable=False)
    amount = Column(Float, nullable=False)
    mode = Column(Enum(PaymentMode), nullable=False)
    reference = Column(String, nullable=True)
    notes = Column(Text, nullable=True)
    paid_at = Column(DateTime, default=datetime.utcnow)

    bill = relationship("Bill", back_populates="payments")


# ---------- Housekeeping ----------

class HousekeepingStatus(str, enum.Enum):
    pending = "pending"
    in_progress = "in_progress"
    done = "done"


class HousekeepingTask(Base):
    __tablename__ = "housekeeping_tasks"

    id = Column(Integer, primary_key=True)
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=False)
    assigned_to = Column(Integer, ForeignKey("employees.id"), nullable=True)
    status = Column(Enum(HousekeepingStatus), default=HousekeepingStatus.pending)
    checklist_json = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    priority = Column(String, default="normal")
    due_date = Column(Date, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    completed_at = Column(DateTime, nullable=True)

    space = relationship("Space")
    employee = relationship("Employee")


class LinenLog(Base):
    __tablename__ = "linen_logs"

    id = Column(Integer, primary_key=True)
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=False)
    item = Column(String, nullable=False)
    qty_sent = Column(Integer, default=0)
    qty_returned = Column(Integer, default=0)
    sent_at = Column(DateTime, default=datetime.utcnow)
    returned_at = Column(DateTime, nullable=True)
    assigned_to = Column(Integer, ForeignKey("employees.id"), nullable=True)
    vendor_name = Column(String, nullable=True)
    cost = Column(Float, nullable=True)
    notes = Column(Text, nullable=True)

    space = relationship("Space")
    employee = relationship("Employee")


# ---------- Staff ----------

class Employee(Base):
    __tablename__ = "employees"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    full_name = Column(String, nullable=False)
    role = Column(String, nullable=False)
    phone = Column(String, nullable=True)
    salary = Column(Float, nullable=True)
    joining_date = Column(Date, nullable=True)
    is_active = Column(Boolean, default=True)
    is_housekeeping_duty = Column(Boolean, default=False)


class AttendanceStatus(str, enum.Enum):
    present = "present"
    absent = "absent"
    half_day = "half_day"
    off = "off"
    hourly = "hourly"


class Attendance(Base):
    __tablename__ = "attendance"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    date = Column(Date, nullable=False, default=date.today)
    status = Column(Enum(AttendanceStatus), default=AttendanceStatus.present)
    hours_worked = Column(Float, nullable=True)


class SalaryPayment(Base):
    __tablename__ = "salary_payments"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    month = Column(String, nullable=False)  # "2026-12"
    amount = Column(Float, nullable=False)
    advance_deducted = Column(Float, default=0)
    # False on payments recorded before advances were tracked; those don't reduce the pending advance.
    advance_tracked = Column(Boolean, default=False)
    mode = Column(String, nullable=True)
    reference = Column(String, nullable=True)
    notes = Column(Text, nullable=True)
    paid_at = Column(DateTime, default=datetime.utcnow)


class EmployeeAdvance(Base):
    """Money given to an employee ahead of salary, recovered through SalaryPayment.advance_deducted."""
    __tablename__ = "employee_advances"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    amount = Column(Float, nullable=False)
    mode = Column(String, nullable=True)
    note = Column(Text, nullable=True)
    given_at = Column(DateTime, default=datetime.utcnow)


# ---------- Inventory ----------

class InventoryItem(Base):
    __tablename__ = "inventory_items"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    unit = Column(String, nullable=True)
    min_threshold = Column(Float, default=0)
    is_active = Column(Boolean, default=True)


class StockTxnType(str, enum.Enum):
    purchase = "purchase"
    consumption = "consumption"
    expense = "expense"  # money spent with no product involved; no stock movement


class StockTransaction(Base):
    __tablename__ = "stock_transactions"

    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("inventory_items.id"), nullable=True)  # null = general expense
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=True)  # null = common store
    txn_type = Column(Enum(StockTxnType), nullable=False)
    qty = Column(Float, nullable=True)
    cost = Column(Float, nullable=True)
    note = Column(String, nullable=True)
    vendor_name = Column(String, nullable=True)
    reference = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- Maintenance ----------

class MaintenanceStatus(str, enum.Enum):
    reported = "reported"
    in_progress = "in_progress"
    resolved = "resolved"


class ServiceLog(Base):
    """One day's instance of a recurring room service (daily laundry / housekeeping) during a stay."""
    __tablename__ = "service_logs"
    __table_args__ = (
        UniqueConstraint("booking_id", "space_id", "service_type", "service_date", name="uq_service_log_day"),
    )

    id = Column(Integer, primary_key=True)
    booking_id = Column(Integer, ForeignKey("bookings.id"), nullable=False)
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=False)
    service_type = Column(String, nullable=False)
    service_date = Column(Date, nullable=False)
    done = Column(Boolean, default=False)
    assigned_to = Column(Integer, ForeignKey("employees.id"), nullable=True)

    booking = relationship("Booking")
    space = relationship("Space")
    employee = relationship("Employee")


class MaintenanceRequest(Base):
    __tablename__ = "maintenance_requests"

    id = Column(Integer, primary_key=True)
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=False)
    asset_id = Column(Integer, ForeignKey("assets.id"), nullable=True)
    category = Column(String, nullable=True, default="General")
    issue = Column(Text, nullable=False)
    status = Column(Enum(MaintenanceStatus), default=MaintenanceStatus.reported)
    assigned_to = Column(Integer, ForeignKey("employees.id"), nullable=True)
    vendor_name = Column(String, nullable=True)
    priority = Column(String, default="normal")
    repair_cost = Column(Float, nullable=True)
    resolution_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)

    space = relationship("Space")
    employee = relationship("Employee")
    asset = relationship("Asset")


class Asset(Base):
    __tablename__ = "assets"

    id = Column(Integer, primary_key=True)
    space_id = Column(Integer, ForeignKey("spaces.id"), nullable=False)
    name = Column(String, nullable=False)
    purchase_date = Column(Date, nullable=True)
    purchase_price = Column(Float, nullable=True)
    vendor_name = Column(String, nullable=True)
    warranty_until = Column(Date, nullable=True)
    warranty_number = Column(String, nullable=True)
    serial_number = Column(String, nullable=True)
    notes = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)

    space = relationship("Space")


# ---------- Restaurant / Room Service ----------

class MenuItem(Base):
    __tablename__ = "menu_items"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    price = Column(Float, nullable=False)
    category = Column(String, nullable=True)
    is_available = Column(Boolean, default=True)


class RestaurantOrder(Base):
    __tablename__ = "restaurant_orders"

    id = Column(Integer, primary_key=True)
    booking_id = Column(Integer, ForeignKey("bookings.id"), nullable=True)  # null = walk-in
    table_no = Column(String, nullable=True)
    status = Column(String, default="open")
    taken_by = Column(Integer, ForeignKey("employees.id"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    items = relationship("RestaurantOrderItem", cascade="all, delete-orphan")
    employee = relationship("Employee")
    booking = relationship("Booking")


class RestaurantOrderItem(Base):
    __tablename__ = "restaurant_order_items"

    id = Column(Integer, primary_key=True)
    order_id = Column(Integer, ForeignKey("restaurant_orders.id"), nullable=False)
    menu_item_id = Column(Integer, ForeignKey("menu_items.id"), nullable=False)
    qty = Column(Integer, default=1)
    menu_item = relationship("MenuItem")
    price = Column(Float, nullable=False)


# ---------- Notifications ----------

class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True)
    type = Column(String, nullable=False)  # checkout_due / pending_due / task_pending / low_stock
    message = Column(String, nullable=False)
    related_id = Column(Integer, nullable=True)
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- App Settings (Hotel Profile) ----------

class AppSetting(Base):
    __tablename__ = "app_settings"

    id = Column(Integer, primary_key=True)
    hotel_name = Column(String, nullable=False, default="Rockfort Hotel")
    address = Column(Text, nullable=True)
    phone = Column(String, nullable=True)
    email = Column(String, nullable=True)
    gstin = Column(String, nullable=True)
    currency_symbol = Column(String, nullable=False, default="₹")
    timezone = Column(String, nullable=False, default="Asia/Kolkata")
    workday_hours = Column(Float, nullable=False, default=8.0)
    day_cutoff_time = Column(String, nullable=False, default="12:00")
    auto_assign_time = Column(String, nullable=False, default="09:00")
    last_auto_assign_date = Column(Date, nullable=True)
    default_checklist_json = Column(Text, nullable=True)
    invoice_footer = Column(Text, nullable=True)


class OutsideWorker(Base):
    """A contract housekeeper who is not on the payroll; paid per house cleaned."""
    __tablename__ = "outside_workers"

    id = Column(Integer, primary_key=True)
    full_name = Column(String, nullable=False)
    phone = Column(String, nullable=True)
    is_active = Column(Boolean, default=True)


class OutsideCleaning(Base):
    """One house cleaned by an outside worker on a date, with the amount agreed for it."""
    __tablename__ = "outside_cleanings"

    id = Column(Integer, primary_key=True)
    work_date = Column(Date, nullable=False, index=True)
    house_id = Column(Integer, ForeignKey("houses.id"), nullable=False)
    worker_id = Column(Integer, ForeignKey("outside_workers.id"), nullable=False)
    amount = Column(Float, nullable=False, default=0)
    is_paid = Column(Boolean, default=False)
    payment_mode = Column(String, nullable=True)   # cash / upi / bank
    notes = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    house = relationship("House")
    worker = relationship("OutsideWorker")
