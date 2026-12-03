"""Smart-library discovery, member tools, space booking and community APIs."""
from __future__ import annotations

import csv
import difflib
import html
import io
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from urllib.parse import quote, urlencode

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse, StreamingResponse
from fastapi import Request, Response
from app.routes.common import optional_page_user, templates
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db
from app.models import (
    BookRequest, BookRequestSupport, BookReview, ContentReport, Copy,
    CopyInspection, DiscussionComment, DiscussionContentReport, DiscussionGroup,
    DiscussionMembership, DiscussionPost, Loan, Member, Notification, NotificationPreference, ReadingNote,
    ReadingProfile, Reservation, SavedBook, SpaceBooking, StudySpace, Title, User, utcnow,
)
from app.security import current_user, roles
from app.services import notify_member, record_audit
from app.qr import qr_svg

router = APIRouter()

SYNONYMS = {
    "sci-fi": "science fiction", "scifi": "science fiction", "novel": "fiction",
    "kids": "children", "childrens": "children", "programming": "coding",
    "machine learning": "artificial intelligence", "ai": "artificial intelligence",
    "self help": "self improvement", "biography": "memoir",
}
WORD_ALIASES = {"sci-fi": "science fiction", "scifi": "science fiction", "kids": "children", "programming": "coding", "ai": "artificial intelligence"}


def _member(user: User) -> Member:
    if user.role != "member" or not user.member or user.member.membership_status != "active":
        raise HTTPException(403, "Active member account required")
    return user.member


@router.get("/smart-tools", response_class=HTMLResponse)
def smart_tools_page(request: Request, user: User = Depends(current_user)):
    return templates.TemplateResponse(request=request, name="smart_tools.html", context={"request": request, "user": user})


def _normalise_query(value: str) -> str:
    value = re.sub(r"[^\w\s-]", " ", value.casefold())
    for phrase, replacement in SYNONYMS.items():
        value = value.replace(phrase, replacement)
    return " ".join(value.split())


def _catalog_search(db: Session, query: str, category: str | None = None, limit: int = 12):
    titles = db.scalars(select(Title).where(Title.deleted_at.is_(None)).order_by(Title.title).limit(3000)).all()
    normalized = _normalise_query(query)
    terms = [word for word in normalized.split() if len(word) > 1]
    scored = []
    for title in titles:
        if category and title.category.casefold() != category.casefold():
            continue
        fields = [title.title, title.author, title.isbn or "", title.category,
                  title.description or "", title.publisher or "", title.reading_level]
        searchable = _normalise_query(" ".join(fields))
        score = 0.0
        if normalized and normalized in searchable:
            score += 4.0
        for term in terms:
            words = searchable.split()
            if term in words:
                score += 2.0
            elif any(difflib.SequenceMatcher(None, term, word).ratio() >= 0.78 for word in words if len(word) >= 3):
                score += 0.8
        if not terms and not normalized:
            score = 1.0
        if score:
            scored.append((score, title))
    scored.sort(key=lambda row: (-row[0], row[1].title.casefold()))
    selected = scored[:limit]
    highest = max((row[0] for row in scored), default=1.0)
    copies_by_title: dict[int, list[Copy]] = {}
    title_ids = [title.id for _, title in selected]
    available_counts: dict[int, int] = {}
    if title_ids:
        available_counts = dict(db.execute(select(Copy.title_id, func.count(Copy.id)).where(
            Copy.title_id.in_(title_ids), Copy.status == "available").group_by(Copy.title_id)).all())
        rows = db.scalars(select(Copy).options(joinedload(Copy.shelf)).where(Copy.title_id.in_(title_ids)).order_by(Copy.barcode)).all()
        for copy in rows:
            bucket = copies_by_title.setdefault(copy.title_id, [])
            if len(bucket) < 5:
                bucket.append(copy)
    result = []
    for score, title in selected:
        copies = copies_by_title.get(title.id, [])
        available = available_counts.get(title.id, 0)
        result.append({
            "id": title.id, "title": title.title, "author": title.author, "isbn": title.isbn,
            "category": title.category, "description": title.description, "reading_level": title.reading_level,
            "relevance": round(min(1.0, score / highest), 3), "available_copies": available,
            "availability": "Available" if available else "Currently unavailable",
            "copies": [{"barcode": c.barcode, "status": c.status,
                        "shelf": c.shelf.shelf_code if c.shelf else None,
                        "section": c.shelf.section if c.shelf else None,
                        "aisle": c.shelf.aisle if c.shelf else None,
                        "rack": c.shelf.aisle if c.shelf else None,
                        "copy_url": f"/c/{c.id}"} for c in copies],
        })
    return result


@router.get("/api/discovery/search")
def discovery_search(q: str = Query("", max_length=250), category: str | None = Query(None, max_length=100),
                     limit: int = Query(12, ge=1, le=50), user: User = Depends(current_user), db: Session = Depends(get_db)):
    results = _catalog_search(db, q, category, limit)
    return {"query": q, "results": results, "suggestions": [r["title"] for r in results[:5]]}


def _approved_faq_answer(question: str) -> str | None:
    path = Path(__file__).resolve().parents[2] / "docs" / "approved_library_faq.md"
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    words = set(_normalise_query(question).split())
    candidates = []
    for block in re.split(r"\n(?=## )", text):
        if block.startswith("# ") or not block.strip():
            continue
        heading, _, body = block.partition("\n")
        score = len(words.intersection(set(_normalise_query(heading + " " + body).split())))
        if score:
            candidates.append((score, body.strip()))
    return max(candidates, key=lambda row: row[0])[1] if candidates else None


class AssistantQuestion(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    interests: str = Field(default="", max_length=500)
    reading_level: Literal["all_levels", "beginner", "intermediate", "advanced"] | None = None
    use_profile_interests: bool = False


@router.get("/smart-librarian", response_class=HTMLResponse)
def smart_librarian_page(request: Request, user: User = Depends(current_user)):
    return templates.TemplateResponse(request=request, name="smart_librarian.html", context={"request": request, "user": user})


@router.post("/api/assistant")
def smart_librarian(payload: AssistantQuestion, user: User = Depends(current_user), db: Session = Depends(get_db)):
    question = payload.question.strip()
    if not question:
        raise HTTPException(422, "Enter a question or book topic")
    # The provider is deliberately used only for intent/query extraction. All returned
    # bibliographic facts are fetched from this database and cannot be generated by it.
    query = question
    provider_used = False
    if settings.ai_api_key and settings.ai_base_url and settings.ai_model:
        try:
            import urllib.request
            body = json.dumps({"model": settings.ai_model, "messages": [
                {"role": "system", "content": "Extract a concise library catalogue search query from the user question. Return only the query text."},
                {"role": "user", "content": question},
            ], "temperature": 0}).encode()
            request = urllib.request.Request(settings.ai_base_url.rstrip("/") + "/chat/completions", data=body,
                headers={"Authorization": f"Bearer {settings.ai_api_key}", "Content-Type": "application/json"})
            with urllib.request.urlopen(request, timeout=4) as response:
                extracted = json.loads(response.read())["choices"][0]["message"]["content"].strip()
            if extracted:
                query = extracted[:250]
                provider_used = True
        except Exception:
            pass
    recommendation_terms = [query, payload.interests.strip()]
    if payload.use_profile_interests and user.member:
        profile = db.scalar(select(ReadingProfile).where(ReadingProfile.member_id == user.member.id))
        if profile and profile.interests.strip():
            recommendation_terms.append(profile.interests.strip())
    results = _catalog_search(db, " ".join(term for term in recommendation_terms if term), limit=30)
    if payload.reading_level:
        results = [item for item in results if item["reading_level"] in {payload.reading_level, "all_levels"}]
    results = results[:8]
    faq = _approved_faq_answer(question)
    answer = faq or (f"I found {len(results)} matching catalog record(s). The titles, availability, and shelf details below come from the live catalog." if results
                     else "I could not find a matching title in the catalog. Try a different topic, author, or ISBN.")
    return {"answer": answer, "results": results, "source": "approved_library_documentation" if faq else "live_catalog",
            "provider_used_for_query": provider_used, "fallback": not provider_used}


@router.get("/copy/{barcode}", response_class=HTMLResponse)
def copy_shelf_page(barcode: str, db: Session = Depends(get_db), request: Request = None):
    copy = db.scalar(select(Copy).options(joinedload(Copy.title), joinedload(Copy.shelf)).where(Copy.barcode == barcode))
    if not copy:
        raise HTTPException(404, "Copy not found")
    title = copy.title
    location = " · ".join(value for value in [copy.shelf.section if copy.shelf else None,
        copy.shelf.aisle if copy.shelf else None, copy.shelf.shelf_code if copy.shelf else None] if value) or "Ask library staff for location"
    if request is None:
        # Kept for direct/template tests and internal callers without an HTTP request.
        title_name, author_name, barcode_value, location_value, status_value = map(html.escape,
            [title.title, title.author, copy.barcode, location, copy.status])
        return HTMLResponse(f"""<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title_name}</title>
<body style="font:16px system-ui;max-width:42rem;margin:3rem auto;padding:1rem;color:#24332f"><main><h1>{title_name}</h1><p>By {author_name}</p><p>Copy: {barcode_value}</p><p>Location: {location_value}</p><p>Status: {status_value}</p><a href="/books">Search the catalog</a><p>Library staff must issue or return this copy.</p></main></body></html>""")
    user = optional_page_user(request, db)
    if not user:
        target = f"/copy/{quote(barcode, safe='')}"
        return RedirectResponse(f"/login?{urlencode({'next': target})}", 303)
    member = user.member if user.role == "member" else None
    active_loan = db.scalar(select(Loan).where(Loan.copy_id == copy.id, Loan.status == "active"))

    can_borrow = can_return = False
    unavailable_reason = ("Self-service is for student accounts. Staff can issue or return this copy from the circulation desk."
                          if user.role != "member" else "Sign in to borrow or return this copy.")
    if member:
        active_count = db.scalar(select(func.count()).select_from(Loan).where(
            Loan.member_id == member.id, Loan.status == "active")) or 0
        if not settings.self_service_enabled:
            unavailable_reason = "Self-service is turned off. Please ask library staff."
        elif member.membership_status != "active":
            unavailable_reason = "Your membership is not active. Please contact the library desk."
        elif active_loan and active_loan.member_id == member.id:
            can_return = True
        elif active_loan:
            unavailable_reason = "This copy is currently on loan to another student."
        elif active_count >= member.borrow_limit:
            unavailable_reason = f"You have reached your borrowing limit ({member.borrow_limit} books)."
        elif copy.status == "available":
            waiting = db.scalar(select(Reservation).where(
                Reservation.title_id == copy.title_id,
                Reservation.status == "pending").order_by(Reservation.reserved_at))
            if waiting and waiting.member_id != member.id:
                unavailable_reason = "This title is reserved for another student."
            else:
                can_borrow = True
        elif copy.status == "reserved":
            ready = db.scalar(select(Reservation).where(
                Reservation.title_id == copy.title_id, Reservation.member_id == member.id,
                Reservation.ready_copy_id == copy.id, Reservation.status == "ready"))
            if ready:
                can_borrow = True
            else:
                unavailable_reason = "This copy is reserved for another student."
        else:
            unavailable_reason = "This copy needs staff attention before it can be borrowed."

    status_labels = {"available": "Available", "issued": "On loan", "reserved": "Reserved",
                     "damaged": "Damaged", "lost": "Lost"}
    status_classes = {"available": "text-bg-success", "issued": "text-bg-warning",
                      "reserved": "text-bg-info", "damaged": "text-bg-danger", "lost": "text-bg-danger"}
    return templates.TemplateResponse(request=request, name="copy.html", context={
        "request": request, "user": user, "copy": copy, "title": title, "location": location,
        "active_loan": active_loan, "can_borrow": can_borrow, "can_return": can_return,
        "unavailable_reason": unavailable_reason,
        "status_label": status_labels.get(copy.status, copy.status.title()),
        "status_class": status_classes.get(copy.status, "text-bg-secondary"),
        "due_date": date.today() + timedelta(days=settings.loan_days),
        "message": request.query_params.get("message"),
        "error": request.query_params.get("error"),
    })


@router.get("/c/{copy_id}", response_class=HTMLResponse)
def copy_qr_landing(copy_id: int, db: Session = Depends(get_db), request: Request = None):
    copy = db.get(Copy, copy_id)
    if not copy:
        raise HTTPException(404, "Copy not found")
    return copy_shelf_page(copy.barcode, db, request)


@router.get("/api/copies/{copy_id}/qr.svg")
def copy_qr_svg(copy_id: int, user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    copy = db.get(Copy, copy_id)
    if not copy:
        raise HTTPException(404, "Copy not found")
    try:
        svg = qr_svg(f"{settings.public_base_url.rstrip('/')}/c/{copy.id}")
    except ValueError:
        raise HTTPException(422, "Copy URL exceeds the supported QR length. Configure a shorter public base URL or barcode.")
    return Response(svg, media_type="image/svg+xml", headers={"Cache-Control": "private, no-store"})


class ReadingProfileIn(BaseModel):
    goal_books_per_year: int = Field(ge=1, le=365)
    interests: str = Field(default="", max_length=1000)
    social_sharing: bool = False


class ReadingNoteIn(BaseModel):
    title_id: int
    note: str = Field(default="", max_length=5000)
    completed: bool = False


@router.get("/api/reading-passport")
def get_reading_passport(user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    profile = db.scalar(select(ReadingProfile).where(ReadingProfile.member_id == member.id))
    notes = db.scalars(select(ReadingNote).options(joinedload(ReadingNote.title)).where(ReadingNote.member_id == member.id).order_by(ReadingNote.created_at.desc())).all()
    history = db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title)).where(Loan.member_id == member.id).order_by(Loan.issue_date.desc()).limit(100)).all()
    saved = db.scalars(select(SavedBook).options(joinedload(SavedBook.title)).where(SavedBook.member_id == member.id).order_by(SavedBook.created_at.desc())).all()
    completed = sum(bool(n.completed_at) for n in notes)
    goal = profile.goal_books_per_year if profile else 12
    year_start = datetime(datetime.now(timezone.utc).year, 1, 1)
    completed_this_year = sum(bool(n.completed_at and n.completed_at >= year_start) for n in notes)
    return {"profile": {"goal_books_per_year": goal,
            "interests": profile.interests if profile else "", "social_sharing": profile.social_sharing if profile else False},
            "completed_books": completed, "goal_progress": {"completed": completed_this_year, "target": goal,
            "percent": min(100, round(completed_this_year * 100 / goal))},
            "achievements": (["first_book_completed"] if completed >= 1 else []) + (["five_books_completed"] if completed >= 5 else []),
            "saved_books": [{"title_id": s.title_id, "title": s.title.title} for s in saved],
            "notes": [{"title_id": n.title_id, "title": n.title.title, "note": n.note,
                       "completed_at": n.completed_at} for n in notes],
            "history": [{"title": l.copy.title.title, "issue_date": l.issue_date, "return_date": l.return_date,
                         "status": l.status} for l in history]}


@router.post("/api/reading-passport/saved-books/{title_id}", status_code=201)
def save_book(title_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    title = db.get(Title, title_id)
    if not title or title.deleted_at:
        raise HTTPException(404, "Title not found")
    if db.scalar(select(SavedBook.id).where(SavedBook.member_id == member.id, SavedBook.title_id == title_id)):
        raise HTTPException(409, "Title is already on your saved list")
    db.add(SavedBook(member_id=member.id, title_id=title_id))
    db.commit()
    return {"title_id": title_id, "status": "saved"}


@router.delete("/api/reading-passport/saved-books/{title_id}", status_code=204)
def unsave_book(title_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    saved = db.scalar(select(SavedBook).where(SavedBook.member_id == member.id, SavedBook.title_id == title_id))
    if not saved:
        raise HTTPException(404, "Saved title not found")
    db.delete(saved)
    db.commit()


@router.get("/api/reading-passport/recommendations")
def reading_recommendations(reading_level: Literal["all_levels", "beginner", "intermediate", "advanced"] | None = None,
                            user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    profile = db.scalar(select(ReadingProfile).where(ReadingProfile.member_id == member.id))
    if not profile or not profile.interests.strip():
        return {"message": "Add topics to your reading passport to get catalog recommendations.", "recommendations": []}
    seen = set(db.scalars(select(ReadingNote.title_id).where(ReadingNote.member_id == member.id)).all())
    seen.update(db.scalars(select(SavedBook.title_id).where(SavedBook.member_id == member.id)).all())
    results = [item for item in _catalog_search(db, profile.interests, limit=100)
               if item["id"] not in seen and (not reading_level or item["reading_level"] in {reading_level, "all_levels"})][:10]
    return {"based_on": "your saved interests and catalog metadata", "reading_level_filter": reading_level,
            "recommendations": results}


@router.get("/api/discovery/related/{title_id}")
def related_books(title_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    title = db.get(Title, title_id)
    if not title or title.deleted_at:
        raise HTTPException(404, "Title not found")
    results = _catalog_search(db, f"{title.category} {title.author}", limit=30)
    return {"title_id": title.id, "related": [item for item in results if item["id"] != title.id][:8]}


@router.put("/api/reading-passport")
def update_reading_passport(data: ReadingProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    profile = db.scalar(select(ReadingProfile).where(ReadingProfile.member_id == member.id))
    if profile is None:
        profile = ReadingProfile(member_id=member.id)
        db.add(profile)
    profile.goal_books_per_year = data.goal_books_per_year
    profile.interests = data.interests.strip()
    profile.social_sharing = data.social_sharing
    record_audit(db, user, "reading.profile_updated", "member", member.id)
    db.commit()
    return {"status": "saved"}


@router.put("/api/reading-passport/notes")
def save_reading_note(data: ReadingNoteIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    title = db.get(Title, data.title_id)
    if not title or title.deleted_at:
        raise HTTPException(404, "Title not found")
    note = db.scalar(select(ReadingNote).where(ReadingNote.member_id == member.id, ReadingNote.title_id == title.id))
    if note is None:
        note = ReadingNote(member_id=member.id, title_id=title.id)
        db.add(note)
    note.note = data.note.strip()
    note.completed_at = utcnow() if data.completed else None
    db.commit()
    return {"title_id": title.id, "completed": data.completed}


class SpaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    space_type: Literal["seat", "room"] = "seat"
    location: str = Field(default="", max_length=160)


class BookingIn(BaseModel):
    space_id: int
    starts_at: datetime
    ends_at: datetime


def _expire_bookings(db: Session):
    now = utcnow()
    db.query(SpaceBooking).filter(SpaceBooking.status == "booked", SpaceBooking.starts_at < now - timedelta(minutes=15)).update({"status": "expired"}, synchronize_session=False)


@router.get("/api/study-spaces")
def list_study_spaces(day: date | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _expire_bookings(db)
    spaces = db.scalars(select(StudySpace).where(StudySpace.active.is_(True)).order_by(StudySpace.name)).all()
    start = datetime.combine(day or date.today(), datetime.min.time())
    end = start + timedelta(days=1)
    bookings = db.scalars(select(SpaceBooking).where(SpaceBooking.status.in_(["booked", "checked_in"]), SpaceBooking.starts_at < end, SpaceBooking.ends_at > start)).all()
    db.commit()
    return {"spaces": [{"id": s.id, "name": s.name, "type": s.space_type, "location": s.location,
        "bookings": [{"starts_at": b.starts_at, "ends_at": b.ends_at} for b in bookings if b.space_id == s.id]} for s in spaces]}


@router.post("/api/study-spaces", status_code=201)
def create_study_space(data: SpaceIn, user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    space = StudySpace(name=data.name.strip(), space_type=data.space_type, location=data.location.strip())
    db.add(space)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A space with that name already exists")
    return {"id": space.id, "name": space.name}


@router.post("/api/study-bookings", status_code=201)
def create_study_booking(data: BookingIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    start = data.starts_at.astimezone(timezone.utc).replace(tzinfo=None) if data.starts_at.tzinfo else data.starts_at
    end = data.ends_at.astimezone(timezone.utc).replace(tzinfo=None) if data.ends_at.tzinfo else data.ends_at
    now = utcnow()
    if start <= now or end <= start or end - start > timedelta(hours=4) or start > now + timedelta(days=30):
        raise HTTPException(422, "Choose a future time up to 30 days ahead, with a duration of four hours or less")
    _expire_bookings(db)
    space = db.get(StudySpace, data.space_id)
    if not space or not space.active:
        raise HTTPException(404, "Study space not found")
    member_count = db.scalar(select(func.count(SpaceBooking.id)).where(SpaceBooking.member_id == member.id,
        SpaceBooking.starts_at >= datetime.combine(start.date(), datetime.min.time()),
        SpaceBooking.starts_at < datetime.combine(start.date() + timedelta(days=1), datetime.min.time()),
        SpaceBooking.status.in_(["booked", "checked_in"]))) or 0
    if member_count >= 2:
        raise HTTPException(409, "Daily study booking limit reached")
    overlap = db.scalar(select(SpaceBooking.id).where(SpaceBooking.space_id == space.id,
        SpaceBooking.status.in_(["booked", "checked_in"]), SpaceBooking.starts_at < end,
        SpaceBooking.ends_at > start).with_for_update())
    if overlap:
        raise HTTPException(409, "That space is already booked during this time")
    booking = SpaceBooking(space_id=space.id, member_id=member.id, starts_at=start, ends_at=end)
    db.add(booking)
    try:
        db.flush()
        record_audit(db, user, "study.booking_created", "space_booking", booking.id, {"space_id": space.id})
        notify_member(db, member.id, "study_booking", f"Study booking confirmed at {space.name} from {start.isoformat()} to {end.isoformat()}.")
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "That space is already booked during this time")
    return {"id": booking.id, "status": booking.status, "starts_at": booking.starts_at, "ends_at": booking.ends_at}


@router.get("/api/study-bookings")
def list_my_study_bookings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    _expire_bookings(db)
    rows = db.scalars(select(SpaceBooking).options(joinedload(SpaceBooking.space)).where(
        SpaceBooking.member_id == member.id).order_by(SpaceBooking.starts_at.desc()).limit(100)).all()
    db.commit()
    return [{"id": b.id, "space": b.space.name, "location": b.space.location, "starts_at": b.starts_at,
             "ends_at": b.ends_at, "status": b.status, "checked_in_at": b.checked_in_at} for b in rows]


@router.post("/api/study-bookings/{booking_id}/cancel")
def cancel_study_booking(booking_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    booking = db.get(SpaceBooking, booking_id)
    if not booking or booking.member_id != member.id:
        raise HTTPException(404, "Booking not found")
    if booking.status != "booked" or booking.starts_at <= utcnow():
        raise HTTPException(409, "This booking can no longer be cancelled")
    booking.status = "cancelled"
    notify_member(db, member.id, "study_booking", f"Your study booking #{booking.id} was cancelled.")
    record_audit(db, user, "study.booking_cancelled", "space_booking", booking.id)
    db.commit()
    return {"status": booking.status}


@router.post("/api/study-bookings/{booking_id}/check-in")
def check_in_study_booking(booking_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    booking = db.get(SpaceBooking, booking_id)
    if not booking or booking.member_id != member.id:
        raise HTTPException(404, "Booking not found")
    now = utcnow()
    if booking.status != "booked" or not (booking.starts_at - timedelta(minutes=15) <= now <= booking.starts_at + timedelta(minutes=15)):
        raise HTTPException(409, "Check-in is available from 15 minutes before to 15 minutes after the booking start")
    booking.status = "checked_in"
    booking.checked_in_at = now
    db.commit()
    return {"status": booking.status, "checked_in_at": now}


class BookRequestIn(BaseModel):
    title: str = Field(min_length=1, max_length=250)
    author: str = Field(default="", max_length=200)
    isbn: str | None = Field(default=None, max_length=20)
    reason: str = Field(default="", max_length=2000)


@router.get("/api/book-requests")
def list_book_requests(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role in {"admin", "librarian"}:
        rows = db.scalars(select(BookRequest).order_by(BookRequest.status, BookRequest.created_at.desc()).limit(500)).all()
    else:
        member = _member(user)
        rows = db.scalars(select(BookRequest).where(BookRequest.status == "open").order_by(BookRequest.created_at.desc()).limit(300)).all()
    request_ids = [row.id for row in rows]
    support_counts = {}
    supported_by_member = set()
    if request_ids:
        counts = db.execute(select(BookRequestSupport.request_id, func.count(BookRequestSupport.id))
                            .where(BookRequestSupport.request_id.in_(request_ids))
                            .group_by(BookRequestSupport.request_id)).all()
        support_counts = dict(counts)
        if user.member:
            supported_by_member = set(db.scalars(select(BookRequestSupport.request_id).where(
                BookRequestSupport.member_id == user.member.id,
                BookRequestSupport.request_id.in_(request_ids))).all())
    return [{"id": r.id, "title": r.title, "author": r.author, "isbn": r.isbn,
             "reason": r.reason if r.member_id == (user.member.id if user.member else -1) or user.role != "member" else "",
             "status": r.status, "supporters": support_counts.get(r.id, 0), "has_supported": r.id in supported_by_member,
             "created_at": r.created_at} for r in rows]


@router.post("/api/book-requests", status_code=201)
def create_book_request(data: BookRequestIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    row = BookRequest(member_id=member.id, title=data.title.strip(), author=data.author.strip(),
                      isbn=data.isbn.strip() if data.isbn else None, reason=data.reason.strip())
    db.add(row)
    db.flush()
    db.add(BookRequestSupport(request_id=row.id, member_id=member.id))
    record_audit(db, user, "book_request.created", "book_request", row.id)
    db.commit()
    return {"id": row.id, "status": row.status}


@router.post("/api/book-requests/{request_id}/support")
def support_book_request(request_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    request = db.get(BookRequest, request_id)
    if not request or request.status != "open":
        raise HTTPException(404, "Open request not found")
    db.add(BookRequestSupport(request_id=request.id, member_id=member.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "You already support this request")
    return {"status": "supported", "supporters": db.scalar(select(func.count(BookRequestSupport.id)).where(BookRequestSupport.request_id == request.id))}


class RequestDecision(BaseModel):
    status: Literal["reviewing", "approved", "declined", "ordered"]
    decision_note: str = Field(default="", max_length=500)


@router.patch("/api/book-requests/{request_id}")
def decide_book_request(request_id: int, data: RequestDecision, user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    request = db.get(BookRequest, request_id)
    if not request:
        raise HTTPException(404, "Request not found")
    request.status = data.status
    request.decision_note = data.decision_note.strip()
    request.decided_by = user.id
    notify_member(db, request.member_id, "book_request_update", f"Your request for '{request.title}' is now {request.status}.")
    record_audit(db, user, "book_request.decided", "book_request", request.id, {"status": request.status})
    db.commit()
    return {"id": request.id, "status": request.status}


class ReviewIn(BaseModel):
    title_id: int
    rating: int = Field(ge=1, le=5)
    body: str = Field(min_length=10, max_length=3000)


@router.get("/api/reviews")
def list_reviews(title_id: int = Query(..., gt=0), user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(BookReview).options(joinedload(BookReview.member).joinedload(Member.user)).where(BookReview.title_id == title_id, BookReview.status == "approved").order_by(BookReview.created_at.desc()).limit(100)).all()
    result = []
    for r in rows:
        profile = db.scalar(select(ReadingProfile).where(ReadingProfile.member_id == r.member_id))
        name = r.member.user.name if r.member.user and profile and profile.social_sharing else "Library member"
        result.append({"id": r.id, "rating": r.rating, "body": r.body, "member": name, "created_at": r.created_at})
    return result


@router.post("/api/reviews", status_code=201)
def create_review(data: ReviewIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    if not db.get(Title, data.title_id):
        raise HTTPException(404, "Title not found")
    if db.scalar(select(BookReview.id).where(BookReview.member_id == member.id, BookReview.title_id == data.title_id)):
        raise HTTPException(409, "You already reviewed this title")
    review = BookReview(member_id=member.id, title_id=data.title_id, rating=data.rating, body=data.body.strip())
    db.add(review)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "You already reviewed this title")
    return {"id": review.id, "status": review.status}


class ReportIn(BaseModel):
    reason: str = Field(min_length=5, max_length=500)


@router.post("/api/reviews/{review_id}/report", status_code=201)
def report_review(review_id: int, data: ReportIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    review = db.get(BookReview, review_id)
    if not review or review.status != "approved":
        raise HTTPException(404, "Review not found")
    report = ContentReport(reporter_id=member.id, review_id=review.id, reason=data.reason.strip())
    db.add(report)
    db.commit()
    return {"id": report.id, "status": report.status}


class DiscussionGroupIn(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    description: str = Field(default="", max_length=1000)
    visibility: Literal["public", "private"] = "public"


class DiscussionTextIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


def _group_membership(db: Session, group_id: int, member_id: int) -> DiscussionMembership:
    membership = db.scalar(select(DiscussionMembership).where(DiscussionMembership.group_id == group_id,
        DiscussionMembership.member_id == member_id, DiscussionMembership.status == "active"))
    if not membership:
        raise HTTPException(404, "Discussion group not found")
    return membership


@router.get("/api/community/groups")
def list_discussion_groups(user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    groups = db.scalars(select(DiscussionGroup).order_by(DiscussionGroup.name)).all()
    active = set(db.scalars(select(DiscussionMembership.group_id).where(
        DiscussionMembership.member_id == member.id, DiscussionMembership.status == "active")).all())
    return [{"id": group.id, "name": group.name, "description": group.description,
             "visibility": group.visibility, "is_member": group.id in active}
            for group in groups if group.visibility == "public" or group.id in active]


@router.post("/api/community/groups", status_code=201)
def create_discussion_group(data: DiscussionGroupIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    group = DiscussionGroup(name=data.name.strip(), description=data.description.strip(),
                            visibility=data.visibility, created_by=member.id)
    db.add(group)
    try:
        db.flush()
        db.add(DiscussionMembership(group_id=group.id, member_id=member.id, status="active"))
        record_audit(db, user, "discussion.group_created", "discussion_group", group.id,
                     {"visibility": group.visibility})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A group with that name already exists")
    return {"id": group.id, "name": group.name, "visibility": group.visibility}


@router.post("/api/community/groups/{group_id}/join")
def join_discussion_group(group_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    group = db.get(DiscussionGroup, group_id)
    if not group or group.visibility != "public":
        raise HTTPException(404, "Public group not found")
    db.add(DiscussionMembership(group_id=group.id, member_id=member.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "You are already a member")
    return {"group_id": group.id, "status": "joined"}


@router.post("/api/community/groups/{group_id}/members/{member_id}")
def invite_discussion_member(group_id: int, member_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    actor = _member(user) if user.role == "member" else None
    group = db.get(DiscussionGroup, group_id)
    target = db.get(Member, member_id)
    if not group or not target or target.membership_status != "active":
        raise HTTPException(404, "Group or active member not found")
    if user.role not in {"admin", "librarian"} and (not actor or group.created_by != actor.id or group.visibility != "private"):
        raise HTTPException(403, "Only staff or a private group owner can invite members")
    db.add(DiscussionMembership(group_id=group.id, member_id=target.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Member already belongs to this group")
    return {"group_id": group.id, "member_id": target.id, "status": "joined"}


@router.get("/api/community/groups/{group_id}/posts")
def list_discussion_posts(group_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    _group_membership(db, group_id, member.id)
    posts = db.scalars(select(DiscussionPost).where(DiscussionPost.group_id == group_id,
        DiscussionPost.status == "approved").order_by(DiscussionPost.created_at.desc()).limit(200)).all()
    result = []
    for post in posts:
        comments = db.scalars(select(DiscussionComment).where(DiscussionComment.post_id == post.id,
            DiscussionComment.status == "approved").order_by(DiscussionComment.created_at).limit(100)).all()
        result.append({"id": post.id, "author_id": post.author_id, "body": post.body,
                       "created_at": post.created_at,
                       "comments": [{"id": comment.id, "author_id": comment.author_id,
                                     "body": comment.body, "created_at": comment.created_at} for comment in comments]})
    return result


@router.post("/api/community/groups/{group_id}/posts", status_code=201)
def create_discussion_post(group_id: int, data: DiscussionTextIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    _group_membership(db, group_id, member.id)
    post = DiscussionPost(group_id=group_id, author_id=member.id, body=data.body.strip())
    db.add(post)
    db.commit()
    return {"id": post.id, "status": post.status}


@router.post("/api/community/posts/{post_id}/comments", status_code=201)
def create_discussion_comment(post_id: int, data: DiscussionTextIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    post = db.get(DiscussionPost, post_id)
    if not post or post.status != "approved":
        raise HTTPException(404, "Approved discussion post not found")
    _group_membership(db, post.group_id, member.id)
    comment = DiscussionComment(post_id=post.id, author_id=member.id, body=data.body.strip())
    db.add(comment)
    db.commit()
    return {"id": comment.id, "status": comment.status}


@router.post("/api/community/posts/{post_id}/report", status_code=201)
def report_discussion_post(post_id: int, data: ReportIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    post = db.get(DiscussionPost, post_id)
    if not post or post.status != "approved" or post.author_id == member.id:
        raise HTTPException(404, "Reportable post not found")
    _group_membership(db, post.group_id, member.id)
    report = DiscussionContentReport(reporter_id=member.id, post_id=post.id, reason=data.reason.strip())
    db.add(report)
    db.commit()
    return {"id": report.id, "status": report.status}


@router.post("/api/community/comments/{comment_id}/report", status_code=201)
def report_discussion_comment(comment_id: int, data: ReportIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    comment = db.get(DiscussionComment, comment_id)
    if not comment or comment.status != "approved" or comment.author_id == member.id:
        raise HTTPException(404, "Reportable comment not found")
    post = db.get(DiscussionPost, comment.post_id)
    _group_membership(db, post.group_id, member.id)
    report = DiscussionContentReport(reporter_id=member.id, comment_id=comment.id, reason=data.reason.strip())
    db.add(report)
    db.commit()
    return {"id": report.id, "status": report.status}


@router.get("/api/moderation/reports")
def moderation_queue(user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    rows = db.scalars(select(BookReview).where(BookReview.status == "pending").order_by(BookReview.created_at).limit(300)).all()
    reports = db.scalars(select(ContentReport).where(ContentReport.status == "open").order_by(ContentReport.created_at).limit(300)).all()
    posts = db.scalars(select(DiscussionPost).where(DiscussionPost.status == "pending").order_by(DiscussionPost.created_at).limit(300)).all()
    comments = db.scalars(select(DiscussionComment).where(DiscussionComment.status == "pending").order_by(DiscussionComment.created_at).limit(300)).all()
    discussion_reports = db.scalars(select(DiscussionContentReport).where(DiscussionContentReport.status == "open").order_by(DiscussionContentReport.created_at).limit(300)).all()
    return {"reviews": [{"id": r.id, "title_id": r.title_id, "member_id": r.member_id, "rating": r.rating, "body": r.body} for r in rows],
            "reports": [{"id": r.id, "review_id": r.review_id, "reason": r.reason} for r in reports],
            "discussion_posts": [{"id": p.id, "group_id": p.group_id, "author_id": p.author_id, "body": p.body} for p in posts],
            "discussion_comments": [{"id": c.id, "post_id": c.post_id, "author_id": c.author_id, "body": c.body} for c in comments],
            "discussion_reports": [{"id": r.id, "post_id": r.post_id, "comment_id": r.comment_id, "reason": r.reason} for r in discussion_reports]}


@router.patch("/api/moderation/discussions/{kind}/{content_id}")
def moderate_discussion_content(kind: Literal["posts", "comments"], content_id: int, status: Literal["approved", "rejected"],
                                user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    model = DiscussionPost if kind == "posts" else DiscussionComment
    content = db.get(model, content_id)
    if not content or content.status != "pending":
        raise HTTPException(404, "Pending discussion content not found")
    content.status = status
    record_audit(db, user, f"discussion.{kind}.moderated", f"discussion_{kind[:-1]}", content.id, {"status": status})
    db.commit()
    return {"id": content.id, "status": content.status}


@router.patch("/api/moderation/discussion-reports/{report_id}")
def resolve_discussion_report(report_id: int, decision: Literal["dismiss", "remove_content"],
                              user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    report = db.get(DiscussionContentReport, report_id)
    if not report or report.status != "open":
        raise HTTPException(404, "Open report not found")
    report.status = "dismissed" if decision == "dismiss" else "resolved"
    report.resolved_by = user.id
    if decision == "remove_content":
        content = db.get(DiscussionPost, report.post_id) if report.post_id else db.get(DiscussionComment, report.comment_id)
        if content:
            content.status = "rejected"
    record_audit(db, user, "discussion.report_resolved", "discussion_content_report", report.id, {"decision": decision})
    db.commit()
    return {"id": report.id, "status": report.status}


@router.patch("/api/moderation/reports/{report_id}")
def resolve_content_report(report_id: int, decision: Literal["dismiss", "remove_review"],
                           user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    report = db.get(ContentReport, report_id)
    if not report or report.status != "open":
        raise HTTPException(404, "Open report not found")
    report.status = "dismissed" if decision == "dismiss" else "resolved"
    report.resolved_by = user.id
    if decision == "remove_review":
        review = db.get(BookReview, report.review_id)
        if review:
            review.status = "rejected"
    record_audit(db, user, "content_report.resolved", "content_report", report.id, {"decision": decision})
    db.commit()
    return {"id": report.id, "status": report.status}


@router.patch("/api/moderation/reviews/{review_id}")
def moderate_review(review_id: int, status: Literal["approved", "rejected"], user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    review = db.get(BookReview, review_id)
    if not review or review.status != "pending":
        raise HTTPException(404, "Pending review not found")
    review.status = status
    record_audit(db, user, "review.moderated", "book_review", review.id, {"status": status})
    db.commit()
    return {"id": review.id, "status": review.status}


@router.get("/api/analytics/predictive")
def predictive_analytics(days: int = Query(90, ge=30, le=365), user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    since = date.today() - timedelta(days=days)
    popularity = db.execute(select(Title.id, Title.title, Title.category, func.count(Loan.id).label("loans"))
        .join(Copy, Copy.title_id == Title.id).join(Loan, Loan.copy_id == Copy.id)
        .where(Loan.issue_date >= since).group_by(Title.id).order_by(func.count(Loan.id).desc()).limit(20)).all()
    category = db.execute(select(Title.category, func.count(Loan.id).label("loans"))
        .join(Copy, Copy.title_id == Title.id).join(Loan, Loan.copy_id == Copy.id)
        .where(Loan.issue_date >= since).group_by(Title.category).order_by(func.count(Loan.id).desc())).all()
    overdue = db.scalar(select(func.count(Loan.id)).where(Loan.due_date < date.today(), Loan.status == "active")) or 0
    active = db.scalar(select(func.count(Loan.id)).where(Loan.status == "active")) or 0
    requested = db.execute(select(BookRequest.title, BookRequest.author, func.count(BookRequestSupport.id).label("supporters"))
        .join(BookRequestSupport, BookRequestSupport.request_id == BookRequest.id)
        .where(BookRequest.status == "open").group_by(BookRequest.title, BookRequest.author)
        .order_by(func.count(BookRequestSupport.id).desc()).limit(20)).all()
    return {"estimate_label": "Historical estimate, not a guaranteed forecast", "historical_window_days": days,
        "popular_titles": [{"title_id": r.id, "title": r.title, "category": r.category, "loans": r.loans} for r in popularity],
        "category_demand": [{"category": r.category, "loans": r.loans} for r in category],
        "overdue_rate": round(overdue / active, 4) if active else 0,
        "procurement_priority": [{"title": r.title, "author": r.author, "supporters": r.supporters} for r in requested]}


@router.get("/api/analytics/predictive.csv")
def predictive_analytics_csv(user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    rows = db.execute(select(BookRequest.title, BookRequest.author, func.count(BookRequestSupport.id).label("supporters"))
        .join(BookRequestSupport, BookRequestSupport.request_id == BookRequest.id)
        .where(BookRequest.status == "open").group_by(BookRequest.title, BookRequest.author).order_by(func.count(BookRequestSupport.id).desc())).all()
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["title", "author", "supporters", "label"])
    def safe_cell(value: str) -> str:
        return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value
    writer.writerows([[safe_cell(r.title), safe_cell(r.author), r.supporters, "Historical requests; estimate only"] for r in rows])
    return StreamingResponse(iter([out.getvalue()]), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=library-procurement-priority.csv"})


@router.get("/api/notifications")
def member_notifications(user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    rows = db.scalars(select(Notification).where(Notification.member_id == member.id).order_by(Notification.sent_at.desc()).limit(200)).all()
    preferences = db.scalars(select(NotificationPreference).where(NotificationPreference.member_id == member.id)).all()
    return {"items": [{"id": n.id, "type": n.type, "message": n.message, "sent_at": n.sent_at, "read": n.read, "delivery_status": n.delivery_status} for n in rows],
            "preferences": {p.notification_type: p.enabled for p in preferences}}


class AnnouncementIn(BaseModel):
    message: str = Field(min_length=1, max_length=500)


@router.post("/api/notifications/announcements", status_code=201)
def send_announcement(data: AnnouncementIn, user: User = Depends(roles("admin")), db: Session = Depends(get_db)):
    members = db.scalars(select(Member).where(Member.membership_status == "active")).all()
    sent = 0
    for member in members:
        if notify_member(db, member.id, "announcement", data.message.strip()):
            sent += 1
    record_audit(db, user, "notification.announcement_sent", "notification", "all_active_members", {"recipient_count": sent})
    db.commit()
    return {"recipient_count": sent, "delivery": "in_app_only"}


class PreferenceIn(BaseModel):
    notification_type: Literal["due_soon", "overdue", "reservation_ready", "payment_requested", "book_request_update", "announcement", "study_booking"]
    enabled: bool


@router.put("/api/notifications/preferences")
def update_notification_preference(data: PreferenceIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    row = db.scalar(select(NotificationPreference).where(NotificationPreference.member_id == member.id,
        NotificationPreference.notification_type == data.notification_type))
    if row is None:
        row = NotificationPreference(member_id=member.id, notification_type=data.notification_type)
        db.add(row)
    row.enabled = data.enabled
    db.commit()
    return {"notification_type": row.notification_type, "enabled": row.enabled}


@router.post("/api/notifications/{notification_id}/read")
def mark_notification_read(notification_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    member = _member(user)
    row = db.get(Notification, notification_id)
    if not row or row.member_id != member.id:
        raise HTTPException(404, "Notification not found")
    row.read = True
    db.commit()
    return {"id": row.id, "read": True}


class InspectionIn(BaseModel):
    condition: Literal["available", "damaged", "missing", "under_repair"]
    notes: str = Field(default="", max_length=2000)


@router.post("/api/copies/{copy_id}/inspection")
def inspect_copy(copy_id: int, data: InspectionIn, user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    copy = db.get(Copy, copy_id)
    if not copy:
        raise HTTPException(404, "Copy not found")
    if copy.status in {"issued", "reserved"}:
        raise HTTPException(409, "Circulation must be resolved before changing this copy's condition")
    copy.status = data.condition
    log = CopyInspection(copy_id=copy.id, inspected_by=user.id, condition=data.condition, notes=data.notes.strip())
    db.add(log)
    record_audit(db, user, "copy.inspected", "copy", copy.id, {"condition": data.condition})
    db.commit()
    return {"copy_id": copy.id, "condition": copy.status, "inspection_id": log.id}


@router.get("/api/copies/{copy_id}/inspections")
def copy_inspection_history(copy_id: int, user: User = Depends(roles("admin", "librarian")), db: Session = Depends(get_db)):
    if not db.get(Copy, copy_id):
        raise HTTPException(404, "Copy not found")
    rows = db.scalars(select(CopyInspection).where(CopyInspection.copy_id == copy_id).order_by(CopyInspection.created_at.desc()).limit(200)).all()
    return [{"condition": r.condition, "notes": r.notes, "inspected_by": r.inspected_by, "created_at": r.created_at} for r in rows]

