"""Run once to create the first admin login: python seed.py"""
from app.database import Base, engine, SessionLocal
from app import models
from app.security import hash_password

Base.metadata.create_all(bind=engine)

db = SessionLocal()
try:
    if not db.query(models.User).filter(models.User.username == "admin").first():
        admin = models.User(
            username="admin",
            password_hash=hash_password("admin123"),
            full_name="Owner / Admin",
            role=models.UserRole.admin,
        )
        db.add(admin)
        db.commit()
        print("Created admin user -> username: admin  password: admin123")
    else:
        print("Admin user already exists.")
finally:
    db.close()
