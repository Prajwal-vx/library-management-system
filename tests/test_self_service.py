"""Self-service borrowing, returning, and live-update tests."""

from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.models import AuditLog, Copy, Loan, Member, Shelf, Title, User
from app.routes.api import live_snapshot
from app.routes.web import _safe_next_path
from app.security import create_token, hash_password
from app.services import issue_copy


def _make_client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        librarian = User(name="Librarian", email="staff@selfservice.test",
                         password_hash=hash_password("staff-password-123"), role="librarian")
        student = User(name="Student", email="student@selfservice.test",
                       password_hash=hash_password("student-password-123"), role="member")
        other = User(name="Other Student", email="other@selfservice.test",
                     password_hash=hash_password("other-password-123"), role="member")
        db.add_all([librarian, student, other])
        db.flush()
        member = Member(user_id=student.id, member_code="SELF-1", borrow_limit=2)
        other_member = Member(user_id=other.id, member_code="SELF-2", borrow_limit=2)
        shelf = Shelf(section="Science", aisle="A2", shelf_code="A2-04")
        title = Title(title="The Pragmatic Programmer", author="Hunt & Thomas", isbn="9780135957059")
        db.add_all([member, other_member, shelf, title])
        db.flush()
        first = Copy(title_id=title.id, barcode="SELF-COPY-1", shelf_id=shelf.id)
        second = Copy(title_id=title.id, barcode="SELF-COPY-2", shelf_id=shelf.id)
        db.add_all([first, second])
        db.commit()
        values = {
            "student_token": create_token(student),
            "other_token": create_token(other),
            "member_id": member.id,
            "student_id": student.id,
            "other_member_id": other_member.id,
            "librarian_id": librarian.id,
            "librarian_token": create_token(librarian),
            "title_id": title.id,
            "first_barcode": first.barcode,
            "first_copy_id": first.id,
            "second_barcode": second.barcode,
        }

    def override_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    client = TestClient(app)
    return client, engine, values


def _post(client, path, data, token):
    client.cookies.set("lms_token", token)
    return client.post(path, data=data, headers={"Origin": "http://testserver"},
                       follow_redirects=False)


def test_member_can_borrow_and_return_a_copy():
    client, engine, values = _make_client()
    try:
        client.cookies.set("lms_token", values["student_token"])
        page = client.get(f"/copy/{values['first_barcode']}")
        assert page.status_code == 200
        assert "Borrow this book" in page.text
        by_id = client.get(f"/c/{values['first_copy_id']}")
        assert by_id.status_code == 200
        assert values["first_barcode"] in by_id.text

        borrowed = _post(client, "/self-service/borrow",
                         {"barcode": values["first_barcode"]}, values["student_token"])
        assert borrowed.status_code == 303
        assert f"/copy/{values['first_barcode']}" in borrowed.headers["location"]

        with Session(engine) as db:
            loan = db.query(Loan).filter(Loan.status == "active").one()
            assert loan.member_id == values["member_id"]
            assert loan.issued_by == values["student_id"] and loan.issued_by != values["librarian_id"]
            assert db.get(Copy, loan.copy_id).status == "issued"
            assert any("self_service" in (event.details or "")
                       for event in db.query(AuditLog).filter(AuditLog.action == "loan.issued"))

        client.cookies.set("lms_token", values["student_token"])
        page = client.get(f"/copy/{values['first_barcode']}")
        assert "Return this book" in page.text

        returned = _post(client, "/self-service/return",
                         {"barcode": values["first_barcode"], "condition": "ok"},
                         values["student_token"])
        assert returned.status_code == 303

        with Session(engine) as db:
            loan = db.query(Loan).one()
            assert loan.status == "returned"
            assert loan.return_date == date.today()
            assert db.query(Copy).filter(Copy.barcode == values["first_barcode"]).one().status == "available"
            assert any("self_service" in (event.details or "")
                       for event in db.query(AuditLog).filter(AuditLog.action == "loan.returned"))
    finally:
        app.dependency_overrides.clear()


def test_member_cannot_return_another_students_loan():
    client, engine, values = _make_client()
    try:
        with Session(engine) as db:
            copy = db.query(Copy).filter(Copy.barcode == values["first_barcode"]).one()
            librarian = db.get(User, values["librarian_id"])
            other = db.get(Member, values["other_member_id"])
            issue_copy(db, other, copy, librarian)
            db.commit()

        response = _post(client, "/self-service/return",
                         {"barcode": values["first_barcode"], "condition": "ok"},
                         values["student_token"])
        assert response.status_code == 303
        assert "error=" in response.headers["location"]
        with Session(engine) as db:
            assert db.query(Loan).one().status == "active"
    finally:
        app.dependency_overrides.clear()


def test_borrow_limit_is_enforced_for_self_service():
    client, engine, values = _make_client()
    try:
        with Session(engine) as db:
            member = db.get(Member, values["member_id"])
            member.borrow_limit = 1
            librarian = db.get(User, values["librarian_id"])
            copy = db.query(Copy).filter(Copy.barcode == values["first_barcode"]).one()
            issue_copy(db, member, copy, librarian)
            db.commit()

        response = _post(client, "/self-service/borrow",
                         {"barcode": values["second_barcode"]}, values["student_token"])
        assert response.status_code == 303
        assert "error=" in response.headers["location"]
        with Session(engine) as db:
            assert db.query(Loan).count() == 1
    finally:
        app.dependency_overrides.clear()


def test_self_service_can_be_turned_off(monkeypatch):
    client, _, values = _make_client()
    try:
        monkeypatch.setattr(settings, "self_service_enabled", False)
        response = _post(client, "/self-service/borrow",
                         {"barcode": values["first_barcode"]}, values["student_token"])
        assert response.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_copy_page_sends_signed_out_students_to_login_then_back():
    client, _, values = _make_client()
    try:
        response = client.get(f"/copy/{values['first_barcode']}", follow_redirects=False)
        assert response.status_code == 303
        assert response.headers["location"].startswith("/login?")
        assert "next=%2Fcopy%2FSELF-COPY-1" in response.headers["location"]
    finally:
        app.dependency_overrides.clear()


def test_scan_page_renders_for_members():
    client, _, values = _make_client()
    try:
        client.cookies.set("lms_token", values["student_token"])
        response = client.get("/scan")
        assert response.status_code == 200
        assert "Scan a copy" in response.text
        home = client.get("/")
        assert home.status_code == 200
        assert "Scan &amp; borrow" in home.text
        assert "Live updates on" in home.text
    finally:
        app.dependency_overrides.clear()


def test_staff_pages_show_live_circulation_status():
    client, _, values = _make_client()
    try:
        client.cookies.set("lms_token", values["librarian_token"])
        dashboard = client.get("/")
        assert dashboard.status_code == 200
        circulation = client.get("/circulation")
        assert circulation.status_code == 200
        assert "Live updates on" in circulation.text
    finally:
        app.dependency_overrides.clear()


def test_live_snapshot_changes_when_a_loan_is_issued():
    _, engine, values = _make_client()
    try:
        with Session(engine) as db:
            student = db.query(User).filter(User.email == "student@selfservice.test").one()
            before = live_snapshot(db, student)
            copy = db.query(Copy).filter(Copy.barcode == values["first_barcode"]).one()
            issue_copy(db, db.get(Member, values["member_id"]), copy, student, source="self_service")
            db.commit()
            after = live_snapshot(db, student)
            assert before != after
            assert '"loans": [[' in after
    finally:
        app.dependency_overrides.clear()


def test_live_endpoint_requires_a_signed_in_user():
    client, _, _ = _make_client()
    try:
        assert client.get("/api/live").status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_login_next_only_allows_local_paths():
    assert _safe_next_path("/copy/SELF-COPY-1") == "/copy/SELF-COPY-1"
    assert _safe_next_path("/scan?barcode=ABC") == "/scan?barcode=ABC"
    assert _safe_next_path("https://evil.example/steal") == "/"
    assert _safe_next_path("//evil.example/steal") == "/"
    assert _safe_next_path("/\\evil.example") == "/"
    assert _safe_next_path("") == "/"


def test_login_returns_student_to_the_scanned_copy():
    client, _, values = _make_client()
    try:
        response = client.post("/login", data={
            "identifier": "student@selfservice.test",
            "password": "student-password-123",
            "next": f"/copy/{values['first_barcode']}",
        }, headers={"Origin": "http://testserver"}, follow_redirects=False)
        assert response.status_code == 303
        assert response.headers["location"] == f"/copy/{values['first_barcode']}"
        assert response.cookies.get("lms_token")
    finally:
        app.dependency_overrides.clear()
