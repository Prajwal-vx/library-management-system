from datetime import timedelta

import pytest
from fastapi import HTTPException
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.database import get_db
from app.models import (BookRequest, BookReview, Copy, CopyInspection, Member,
                        Notification, Shelf, StudySpace, Title, User, utcnow)
from app.routes.smart import (
    AnnouncementIn, AssistantQuestion, BookingIn, BookRequestIn, DiscussionGroupIn, DiscussionTextIn, InspectionIn, PreferenceIn, ReadingNoteIn, ReadingProfileIn,
    ReviewIn, _catalog_search,
    create_book_request, create_discussion_group, create_discussion_post, create_discussion_comment,
    create_review, create_study_booking,
    join_discussion_group, list_discussion_groups, list_discussion_posts,
    member_notifications, moderate_discussion_content, predictive_analytics,
    smart_librarian, update_notification_preference,
    get_reading_passport, inspect_copy, moderate_review, save_reading_note,
    support_book_request, update_reading_passport,
)
from app.qr import _format_bits, qr_matrix, qr_svg
from app.routes.smart import copy_qr_svg
from app.security import current_user
from app.security import clear_login_attempts, consume_login_attempt, create_token, hash_password, verify_password
from app.routes.smart import router as smart_router


@pytest.fixture
def smart_db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        librarian = User(name="Library Admin", email="admin@smart.test", password_hash="x", role="admin")
        student = User(name="Student Member", email="student@smart.test", password_hash="x", role="member")
        db.add_all([librarian, student]); db.flush()
        member = Member(user_id=student.id, member_code="SMART-1")
        shelf = Shelf(section="Science", aisle="A2", shelf_code="A2-04")
        db.add_all([member, shelf]); db.flush()
        title = Title(title="The Pragmatic Programmer", author="Andrew Hunt", category="Technology", description="Software craft and coding")
        db.add(title); db.flush()
        copy = Copy(title_id=title.id, barcode="SMART-COPY-1", shelf_id=shelf.id)
        db.add(copy); db.commit()
        yield db, librarian, student, member, title, copy


def test_discovery_finds_typos_and_real_shelf_data(smart_db):
    db, _, student, _, title, copy = smart_db
    result = _catalog_search(db, "pragmatic programer")[0]
    assert result["id"] == title.id
    assert result["available_copies"] == 1
    assert result["copies"][0]["shelf"] == "A2-04"
    assert result["copies"][0]["copy_url"] == f"/c/{copy.id}"


def test_copy_qr_is_unique_version4_svg(smart_db):
    db, librarian, _, _, _, copy = smart_db
    result = copy_qr_svg(copy.id, librarian, db)
    assert result.media_type == "image/svg+xml"
    assert result.body.decode().startswith("<svg")
    second = Copy(title_id=copy.title_id, barcode="SMART-COPY-2")
    db.add(second); db.commit()
    other_result = copy_qr_svg(second.id, librarian, db)
    assert other_result.body != result.body
    matrix = qr_matrix("https://library.example/c/123")
    assert len(matrix) == 33 and all(len(row) == 33 for row in matrix)
    assert _format_bits(0) == 0x77C4
    assert "<svg" in qr_svg("https://library.example/c/123")


def test_reading_profile_and_private_notes_round_trip(smart_db):
    db, _, student, _, title, _ = smart_db
    result = update_reading_passport(ReadingProfileIn(goal_books_per_year=18, interests="history"), student, db)
    save_reading_note(ReadingNoteIn(title_id=title.id, note="Good reference", completed=True), student, db)
    passport = get_reading_passport(student, db)
    assert result["status"] == "saved"
    assert passport["profile"]["goal_books_per_year"] == 18
    assert passport["completed_books"] == 1
    assert passport["notes"][0]["note"] == "Good reference"


def test_study_booking_rejects_overlapping_reservation(smart_db):
    db, _, student, _, _, _ = smart_db
    space = StudySpace(name="Quiet seat 1", location="Floor 2")
    db.add(space); db.commit()
    start = utcnow() + timedelta(hours=1)
    end = start + timedelta(hours=2)
    booking = create_study_booking(BookingIn(space_id=space.id, starts_at=start, ends_at=end), student, db)
    assert booking["status"] == "booked"
    with pytest.raises(HTTPException) as error:
        create_study_booking(BookingIn(space_id=space.id, starts_at=start + timedelta(minutes=30), ends_at=end), student, db)
    assert error.value.status_code == 409


def test_member_request_support_and_moderated_review(smart_db):
    db, librarian, student, member, title, _ = smart_db
    request = create_book_request(BookRequestIn(title="Designing Data-Intensive Applications", author="Martin Kleppmann"), student, db)
    supporter_user = User(name="Second Student", email="second@smart.test", password_hash="x", role="member")
    db.add(supporter_user); db.flush()
    db.add(Member(user_id=supporter_user.id, member_code="SMART-2")); db.commit()
    support_book_request(request["id"], supporter_user, db)
    assert db.query(BookRequest).one().status == "open"
    review = create_review(ReviewIn(title_id=title.id, rating=5, body="A useful and clearly written guide."), student, db)
    assert db.query(BookReview).one().status == "pending"
    assert moderate_review(review["id"], "approved", librarian, db)["status"] == "approved"


def test_copy_inspection_tracks_damage_without_staffless_mutation(smart_db):
    db, librarian, _, _, _, copy = smart_db
    result = inspect_copy(copy.id, InspectionIn(condition="under_repair", notes="Loose binding"), librarian, db)
    assert result["condition"] == "under_repair"
    assert db.query(CopyInspection).one().notes == "Loose binding"


def test_smart_librarian_uses_catalog_and_safe_fallback(smart_db):
    db, _, student, _, title, _ = smart_db
    answer = smart_librarian(AssistantQuestion(question="find a coding guide"), student, db)
    assert answer["fallback"] is True
    assert answer["results"][0]["id"] == title.id
    assert title.title in answer["results"][0]["title"]


def test_notification_preferences_are_applied_to_announcements(smart_db):
    db, admin, student, member, _, _ = smart_db
    update_notification_preference(PreferenceIn(notification_type="announcement", enabled=False), student, db)
    response = __import__("app.routes.smart", fromlist=["send_announcement"]).send_announcement(
        AnnouncementIn(message="Library closes at 4 PM today."), admin, db)
    assert response["recipient_count"] == 0
    assert db.query(Notification).filter_by(member_id=member.id).count() == 0
    assert member_notifications(student, db)["items"] == []


def test_predictive_analytics_labels_historical_estimate(smart_db):
    db, admin, _, _, _, _ = smart_db
    data = predictive_analytics(90, admin, db)
    assert data["historical_window_days"] == 90
    assert "not a guaranteed forecast" in data["estimate_label"]


def test_sensitive_study_space_creation_is_staff_only(smart_db):
    db, librarian, student, _, _, _ = smart_db
    app = FastAPI()
    app.include_router(smart_router)
    app.dependency_overrides[current_user] = lambda: student
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app)
    response = client.post("/api/study-spaces", json={"name": "Staff-only room", "space_type": "room"})
    assert response.status_code == 403
    assert client.get("/smart-tools").status_code == 200
    assert client.get("/smart-librarian").status_code == 200
    app.dependency_overrides[current_user] = lambda: librarian
    assert client.get("/smart-tools").status_code == 200


def test_private_group_membership_and_moderated_discussion(smart_db):
    db, librarian, student, _, _, _ = smart_db
    outsider = User(name="Outsider", email="out@smart.test", password_hash="x", role="member")
    db.add(outsider); db.flush(); db.add(Member(user_id=outsider.id, member_code="SMART-3")); db.commit()
    private = create_discussion_group(DiscussionGroupIn(name="Private readers", visibility="private"), student, db)
    assert all(group["id"] != private["id"] for group in list_discussion_groups(outsider, db))
    public = create_discussion_group(DiscussionGroupIn(name="Public readers"), student, db)
    join_discussion_group(public["id"], outsider, db)
    post = create_discussion_post(public["id"], DiscussionTextIn(body="A discussion of the latest history title."), student, db)
    moderate_discussion_content("posts", post["id"], "approved", librarian, db)
    visible = list_discussion_posts(public["id"], outsider, db)
    assert len(visible) == 1 and visible[0]["body"].startswith("A discussion")
    comment = create_discussion_comment(post["id"], DiscussionTextIn(body="I found it useful."), outsider, db)
    moderate_discussion_content("comments", comment["id"], "approved", librarian, db)
    assert list_discussion_posts(public["id"], student, db)[0]["comments"][0]["body"] == "I found it useful."


def test_account_profile_changes_only_the_signed_in_users_details(smart_db):
    db, _, student, _, _, _ = smart_db
    student.password_hash = hash_password("a-long-enough-password"); db.commit()
    from app.main import app
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, follow_redirects=False)
    client.cookies.set("lms_token", create_token(student))
    page = client.get("/account")
    assert page.status_code == 200 and "Account details" in page.text
    response = client.post("/account/profile", data={
        "name": "Updated Student", "email": "updated@smart.test", "phone": "+977 9800000000",
        "current_password": "a-long-enough-password",
    }, headers={"Origin": "http://testserver"})
    assert response.status_code == 303
    db.refresh(student)
    assert student.name == "Updated Student"
    assert student.email == "updated@smart.test"
    assert student.phone == "+977 9800000000"
    assert response.headers["location"] == "/account?message=profile-updated"
    app.dependency_overrides.clear()


def test_user_can_upload_private_profile_image(smart_db, tmp_path, monkeypatch):
    from app.config import settings
    db, _, student, _, _, _ = smart_db
    student.password_hash = hash_password("a-long-enough-password"); db.commit()
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    from app.main import app
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, follow_redirects=False)
    client.cookies.set("lms_token", create_token(student))
    png = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00\x00\x00\x20\x00\x00\x00\x20" + b"\x08\x02\x00\x00\x00" + b"profile image data"
    response = client.post("/account/profile", data={
        "name": student.name, "email": student.email, "phone": "",
        "current_password": "a-long-enough-password",
    }, files={"profile_image": ("portrait.png", png, "image/png")},
       headers={"Origin": "http://testserver"})
    assert response.status_code == 303
    db.refresh(student)
    assert student.profile_image_name.endswith(".png")
    avatar = client.get("/account/avatar")
    assert avatar.status_code == 200
    assert avatar.headers["content-type"] == "image/png"
    assert avatar.content.startswith(b"\x89PNG\r\n\x1a\n")
    outsider = TestClient(app, follow_redirects=False)
    assert outsider.get("/account/avatar").status_code == 303
    app.dependency_overrides.clear()


def test_web_login_rate_limit_returns_actionable_retry_message(smart_db):
    db, _, _, _, _, _ = smart_db
    from app.main import app
    identity = "rate-limit@smart.test"
    client_key = f"testclient:{identity}"
    clear_login_attempts(client_key)
    for _ in range(5):
        assert consume_login_attempt(client_key) is None
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, follow_redirects=False)
    response = client.post("/login", data={
        "identifier": identity, "password": "wrong-password",
    }, headers={"Origin": "http://testserver"})
    assert response.status_code == 429
    assert int(response.headers["retry-after"]) > 0
    assert "Please try again in" in response.text
    assert identity in response.text
    app.dependency_overrides.clear()
    clear_login_attempts(client_key)


def test_password_change_verifies_old_password_and_revokes_current_session(smart_db):
    db, _, student, _, _, _ = smart_db
    student.password_hash = hash_password("a-long-enough-password"); db.commit()
    from app.main import app
    from app.models import RevokedToken
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app, follow_redirects=False)
    token = create_token(student)
    client.cookies.set("lms_token", token)
    response = client.post("/account/password", data={
        "current_password": "a-long-enough-password",
        "new_password": "a-new-secure-password",
        "confirm_password": "a-new-secure-password",
    }, headers={"Origin": "http://testserver"})
    assert response.status_code == 303
    db.refresh(student)
    assert verify_password("a-new-secure-password", student.password_hash)
    assert db.query(RevokedToken).count() == 1
    app.dependency_overrides.clear()

