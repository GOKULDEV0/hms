import os
import sys
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker, declarative_base

if getattr(sys, "frozen", False):
    # Packaged .exe: PyInstaller extracts code to a temp folder, so the database
    # must live next to the .exe itself (persistent, writable) instead.
    _data_dir = os.path.dirname(sys.executable)
else:
    _data_dir = os.path.dirname(os.path.dirname(__file__))  # backend/

DB_PATH = os.path.join(_data_dir, "hotel.db")


def _database_url() -> str:
    """DATABASE_URL (e.g. a Neon Postgres string) wins; otherwise the local SQLite file."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return f"sqlite:///{DB_PATH}"
    # Hosts hand out "postgres://" or "postgresql://"; SQLAlchemy needs the driver named.
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _database_url()

if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
else:
    # Neon scales its compute to zero when idle and drops connections, so test each
    # pooled connection before use and recycle them before the server does.
    engine = create_engine(DATABASE_URL, pool_pre_ping=True, pool_recycle=240)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
