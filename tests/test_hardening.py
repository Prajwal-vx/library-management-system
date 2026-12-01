"""Regression tests for the production-readiness fixes."""

import pytest

from app.config import Settings, settings
from app.main import _same_origin
from app.models import BookReview, ReadingProfile
from app.routes.smart import _catalog_search, copy_qr_landing, copy_shelf_page, list_reviews
from test_smart_features import smart_db  # noqa: F401 - shared in-memory database fixture


def test_copy_landing_pages_render_without_unbound_locals(smart_db):
    db, _, _, _, title, copy = smart_db
    page = copy_shelf_page(copy.barcode, db)
    assert page.status_code == 200
    assert "Science · A2 · A2-04" in page.body.decode()
    assert title.title in page.body.decode()

    by_id = copy_qr_landing(copy.id, db)
    assert by_id.status_code == 200
    assert copy.barcode in by_id.body.decode()


def test_copy_page_escapes_catalog_text(smart_db):
    db, _, _, _, title, copy = smart_db
    title.title = "<script>alert(1)</script>"
    db.commit()
    body = copy_shelf_page(copy.barcode, db).body.decode()
    assert "<script>" not in body
    assert "&lt;script&gt;" in body


def test_reviews_use_member_id_for_social_sharing_profile(smart_db):
    db, _, student, member, title, _ = smart_db
    db.add(ReadingProfile(member_id=member.id, social_sharing=True))
    db.add(BookReview(member_id=member.id, title_id=title.id, rating=5,
                      body="A genuinely useful book", status="approved"))
    db.commit()
    reviews = list_reviews(title.id, student, db)
    assert len(reviews) == 1
    assert reviews[0]["member"] == student.name


def test_search_reports_all_available_copies(smart_db):
    db, _, _, _, title, copy = smart_db
    for number in range(2, 8):
        db.add(type(copy)(title_id=title.id, barcode=f"SMART-COPY-{number}"))
    db.commit()
    result = _catalog_search(db, "pragmatic programmer")[0]
    assert result["available_copies"] == 7
    assert len(result["copies"]) == 5


def test_csrf_accepts_configured_public_origin_only(monkeypatch):
    class Request:
        base_url = "http://internal:8000"

    monkeypatch.setattr(settings, "public_base_url", "https://library.example")
    assert _same_origin("https://library.example", Request())
    assert _same_origin("http://internal:8000", Request())
    assert not _same_origin("https://evil.example", Request())
    assert not _same_origin(None, Request())
    assert not _same_origin("javascript:alert(1)", Request())


def test_https_public_origin_requires_secure_cookies():
    with pytest.raises(ValueError, match="COOKIE_SECURE"):
        Settings(_env_file=None, public_base_url="https://library.example", cookie_secure=False)
    local = Settings(_env_file=None, public_base_url="http://127.0.0.1:8000", cookie_secure=False)
    assert local.cookie_secure is False
