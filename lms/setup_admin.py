from getpass import getpass
from sqlalchemy import select
from lms.app.main import Base, SessionLocal, User, engine, passwords

Base.metadata.create_all(engine)
with SessionLocal() as db:
    if db.scalar(select(User).where(User.role == "admin")):
        print("An administrator account already exists.")
    else:
        name=input("Administrator name: ").strip()
        email=input("Administrator email: ").strip().lower()
        password=getpass("Password (minimum 12 characters): ")
        if len(password)<12: raise SystemExit("Password must be at least 12 characters.")
        db.add(User(name=name,email=email,password_hash=passwords.hash(password),role="admin"));db.commit()
        print("Administrator account created. Start the LMS and sign in.")
