"""Tests for the staff password-reset and help flows."""

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models import Member, User
from app.security import create_token, hash_password, verify_password


def _make_client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        admin = User(name="Admin", email="admin@usability.test", password_hash=hash_password("admin-password-123"), role="admin")
        student = User(name="Student", email="student@usability.test", password_hash=hash_password("old-password-123"), role="member")
        db.add_all([admin, student])
        db.flush()
        member = Member(user_id=student.id, member_code="USABILITY-1")
        db.add(member)
        db.commit()
        admin_token = create_token(admin)
        student_token = create_token(student)
        member_id = member.id
        student_id = student.id

    def override_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    client = TestClient(app)
    return client, engine, admin_token, student_token, member_id, student_id


def test_staff_can_reset_a_member_password():
    client, engine, admin_token, _, member_id, student_id = _make_client()
    try:
        client.cookies.set("lms_token", admin_token)
        page = client.get(f"/members/{member_id}/reset-password")
        assert page.status_code == 200
        assert "Reset member password" in page.text

        response = client.post(
            f"/members/{member_id}/reset-password",
            data={"new_password": "new-password-123", "confirm_password": "new-password-123"},
            headers={"Origin": "http://testserver"},
            follow_redirects=False,
        )
        assert response.status_code == 303
        with Session(engine) as db:
            updated = db.get(User, student_id)
            assert verify_password("new-password-123", updated.password_hash)
    finally:
        app.dependency_overrides.clear()


def test_member_cannot_reset_another_password():
    client, _, _, student_token, member_id, _ = _make_client()
    try:
        client.cookies.set("lms_token", student_token)
        response = client.get(f"/members/{member_id}/reset-password")
        assert response.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_help_page_is_public():
    client, _, _, _, _, _ = _make_client()
    try:
        response = client.get("/help")
        assert response.status_code == 200
        assert "Help &amp; accessibility" in response.text
        assert "Forgot your password?" in response.text
    finally:
        app.dependency_overrides.clear()
