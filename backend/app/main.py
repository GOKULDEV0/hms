import os
import sys
import threading
import time as time_mod

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from .database import Base, engine, SessionLocal
from . import models
from .security import hash_password
from .routers import auth, houses, guests, bookings, billing, companies, employees, housekeeping, staff, inventory, maintenance, restaurant, reports, notifications, services, feedback, settings, outside_housekeeping, me

Base.metadata.create_all(bind=engine)


_NEW_COLUMNS = [
    ("bookings", "adults", "INTEGER DEFAULT 1", "INTEGER DEFAULT 1"),
    ("bookings", "children", "INTEGER DEFAULT 0", "INTEGER DEFAULT 0"),
    ("bookings", "notes", "TEXT", "TEXT"),
    ("payments", "notes", "TEXT", "TEXT"),
    ("housekeeping_tasks", "priority", "VARCHAR DEFAULT 'normal'", "VARCHAR DEFAULT 'normal'"),
    ("housekeeping_tasks", "due_date", "DATE", "DATE"),
    ("linen_logs", "vendor_name", "VARCHAR", "VARCHAR"),
    ("linen_logs", "cost", "FLOAT", "DOUBLE PRECISION"),
    ("linen_logs", "notes", "TEXT", "TEXT"),
    ("employees", "is_active", "BOOLEAN DEFAULT 1", "BOOLEAN DEFAULT TRUE"),
    ("employees", "is_housekeeping_duty", "BOOLEAN DEFAULT 0", "BOOLEAN DEFAULT FALSE"),
    ("app_settings", "day_cutoff_time", "VARCHAR DEFAULT '12:00'", "VARCHAR DEFAULT '12:00'"),
    ("app_settings", "auto_assign_time", "VARCHAR DEFAULT '09:00'", "VARCHAR DEFAULT '09:00'"),
    ("app_settings", "last_auto_assign_date", "DATE", "DATE"),
    ("salary_payments", "mode", "VARCHAR", "VARCHAR"),
    ("salary_payments", "reference", "VARCHAR", "VARCHAR"),
    ("salary_payments", "notes", "TEXT", "TEXT"),
    ("salary_payments", "advance_tracked", "BOOLEAN DEFAULT 0", "BOOLEAN DEFAULT FALSE"),
    ("inventory_items", "is_active", "BOOLEAN DEFAULT 1", "BOOLEAN DEFAULT TRUE"),
    ("stock_transactions", "vendor_name", "VARCHAR", "VARCHAR"),
    ("stock_transactions", "reference", "VARCHAR", "VARCHAR"),
    ("maintenance_requests", "priority", "VARCHAR DEFAULT 'normal'", "VARCHAR DEFAULT 'normal'"),
    ("maintenance_requests", "category", "VARCHAR DEFAULT 'General'", "VARCHAR DEFAULT 'General'"),
    ("maintenance_requests", "repair_cost", "FLOAT", "DOUBLE PRECISION"),
    ("maintenance_requests", "resolution_notes", "TEXT", "TEXT"),
    ("assets", "is_active", "BOOLEAN DEFAULT 1", "BOOLEAN DEFAULT TRUE"),
    ("menu_items", "is_available", "BOOLEAN DEFAULT 1", "BOOLEAN DEFAULT TRUE"),
    ("restaurant_orders", "notes", "TEXT", "TEXT"),
]


def _migrate_schema():
    """Add columns introduced after the DB file was first created (no Alembic in this project)."""
    if engine.dialect.name != "sqlite":
        with engine.connect() as conn:
            # ALTER TABLE locks the whole table even when the column already exists, which can
            # deadlock against a server that is still running during a redeploy, so only add missing ones.
            existing = {
                (row[0], row[1]) for row in conn.exec_driver_sql(
                    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()"
                )
            }
            for table, col, _sq_type, pg_type in _NEW_COLUMNS:
                if (table, col) not in existing:
                    conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {pg_type}")
            conn.commit()
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.exec_driver_sql("ALTER TYPE attendancestatus ADD VALUE IF NOT EXISTS 'off'")
        return
    with engine.connect() as conn:
        guest_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(guests)")}
        if "company_id" not in guest_cols:
            conn.exec_driver_sql("ALTER TABLE guests ADD COLUMN company_id INTEGER")
        bill_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(bills)")}
        if "billed_to" not in bill_cols:
            conn.exec_driver_sql("ALTER TABLE bills ADD COLUMN billed_to VARCHAR DEFAULT 'guest'")
        attendance_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(attendance)")}
        if "hours_worked" not in attendance_cols:
            conn.exec_driver_sql("ALTER TABLE attendance ADD COLUMN hours_worked FLOAT")
        order_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(restaurant_orders)")}
        if "taken_by" not in order_cols:
            conn.exec_driver_sql("ALTER TABLE restaurant_orders ADD COLUMN taken_by INTEGER")
        asset_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(assets)")}
        if "warranty_number" not in asset_cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN warranty_number VARCHAR")
        if "serial_number" not in asset_cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN serial_number VARCHAR")
        if "purchase_price" not in asset_cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN purchase_price FLOAT")
        if "vendor_name" not in asset_cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN vendor_name VARCHAR")
        maint_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(maintenance_requests)")}
        if "asset_id" not in maint_cols:
            conn.exec_driver_sql("ALTER TABLE maintenance_requests ADD COLUMN asset_id INTEGER")
        house_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(houses)")}
        if "floor" not in house_cols:
            conn.exec_driver_sql("ALTER TABLE houses ADD COLUMN floor VARCHAR")
        if "building" not in house_cols:
            conn.exec_driver_sql("ALTER TABLE houses ADD COLUMN building VARCHAR")
        booking_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(bookings)")}
        if "price_per_night" not in booking_cols:
            conn.exec_driver_sql("ALTER TABLE bookings ADD COLUMN price_per_night FLOAT")
        if "stay_amount" not in booking_cols:
            conn.exec_driver_sql("ALTER TABLE bookings ADD COLUMN stay_amount FLOAT")
        if "group_code" not in booking_cols:
            conn.exec_driver_sql("ALTER TABLE bookings ADD COLUMN group_code VARCHAR")
        if "bill_mode" not in booking_cols:
            conn.exec_driver_sql("ALTER TABLE bookings ADD COLUMN bill_mode VARCHAR")
        space_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(spaces)")}
        if "service_types" not in space_cols:
            conn.exec_driver_sql("ALTER TABLE spaces ADD COLUMN service_types TEXT")
        bill_cols2 = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(bills)")}
        if "restaurant_charges" not in bill_cols2:
            conn.exec_driver_sql("ALTER TABLE bills ADD COLUMN restaurant_charges FLOAT DEFAULT 0")
        stock_cols = {row[1]: row[3] for row in conn.exec_driver_sql("PRAGMA table_info(stock_transactions)")}
        if stock_cols.get("item_id") == 1:
            # SQLite cannot drop NOT NULL in place, so rebuild the table to allow general expenses (no product).
            conn.exec_driver_sql("ALTER TABLE stock_transactions RENAME TO stock_transactions_old")
            models.StockTransaction.__table__.create(bind=conn)
            conn.exec_driver_sql(
                "INSERT INTO stock_transactions (id, item_id, space_id, txn_type, qty, cost, note, created_at) "
                "SELECT id, item_id, space_id, txn_type, qty, cost, note, created_at FROM stock_transactions_old"
            )
            conn.exec_driver_sql("DROP TABLE stock_transactions_old")
        service_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(service_logs)")}
        if "assigned_to" not in service_cols:
            conn.exec_driver_sql("ALTER TABLE service_logs ADD COLUMN assigned_to INTEGER REFERENCES employees(id)")
        linen_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(linen_logs)")}
        if "assigned_to" not in linen_cols:
            conn.exec_driver_sql("ALTER TABLE linen_logs ADD COLUMN assigned_to INTEGER REFERENCES employees(id)")
        cols_cache = {}
        for table, col, sq_type, _pg_type in _NEW_COLUMNS:
            if table not in cols_cache:
                cols_cache[table] = {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})")}
            if col not in cols_cache[table]:
                conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {col} {sq_type}")
                cols_cache[table].add(col)
        conn.commit()


_migrate_schema()


def _seed_admin_if_missing():
    db = SessionLocal()
    try:
        if not db.query(models.User).filter(models.User.username == "admin").first():
            # Local/desktop keeps the documented default; a real deployment must choose its own.
            admin_password = os.environ.get("ADMIN_PASSWORD")
            if not admin_password:
                if os.environ.get("APP_ENV") == "production":
                    raise RuntimeError("ADMIN_PASSWORD must be set to create the first admin when APP_ENV=production")
                admin_password = "admin123"
            db.add(models.User(
                username="admin",
                password_hash=hash_password(admin_password),
                full_name="Owner / Admin",
                role=models.UserRole.admin,
            ))
            db.commit()
    finally:
        db.close()


_seed_admin_if_missing()


def _init_clock_and_scheduler():
    from .timeutil import hotel_now, set_day_cutoff
    from .service_logic import run_auto_assign

    def _tick():
        db = SessionLocal()
        try:
            cfg = db.query(models.AppSetting).order_by(models.AppSetting.id.asc()).first()
            if cfg:
                set_day_cutoff(cfg.day_cutoff_time or "12:00")
            run_auto_assign(db, hotel_now().date(), force=False)
        except Exception:
            db.rollback()
        finally:
            db.close()

    _tick()

    def _loop():
        while True:
            time_mod.sleep(60)
            _tick()

    t = threading.Thread(target=_loop, daemon=True, name="hk-auto-assign")
    t.start()


_init_clock_and_scheduler()

_is_prod = os.environ.get("APP_ENV") == "production"
app = FastAPI(
    title="Rockfort Hotel Management System API",
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)

_cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
if _is_prod:
    if _cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=_cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins or ["http://127.0.0.1:5173", "http://localhost:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(auth.router)
app.include_router(houses.router)
app.include_router(guests.router)
app.include_router(companies.router)
app.include_router(bookings.router)
app.include_router(billing.router)
app.include_router(employees.router)
app.include_router(housekeeping.router)
app.include_router(outside_housekeeping.router)
app.include_router(staff.router)
app.include_router(inventory.router)
app.include_router(maintenance.router)
app.include_router(restaurant.router)
app.include_router(reports.router)
app.include_router(notifications.router)
app.include_router(services.router)
app.include_router(feedback.router)
app.include_router(settings.router)
app.include_router(me.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


class SPAStaticFiles(StaticFiles):
    """Serve the built React app, falling back to index.html for client-side routes."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as ex:
            if ex.status_code == 404 and not path.startswith("api/") and path != "api":
                return await super().get_response("index.html", scope)
            raise


if getattr(sys, "frozen", False):
    FRONTEND_DIST = os.path.join(sys._MEIPASS, "frontend_dist")
else:
    FRONTEND_DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "frontend", "dist")

if os.path.isdir(FRONTEND_DIST):
    app.mount("/", SPAStaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
