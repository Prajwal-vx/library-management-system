from datetime import date
import re
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit
import uuid
import struct
from fastapi import APIRouter, Depends, HTTPException, Request, Form, File, Query, UploadFile
from fastapi.responses import HTMLResponse, RedirectResponse, FileResponse
from sqlalchemy import select, func, desc
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from app.config import settings
from app.database import get_db
from app.models import (Copy, Fine, Loan, LossDamageLog, Member, Notification, Payment, Reservation, Shelf, Title, User, utcnow)
from app.security import hash_password, verify_password, create_token, revoke_token, consume_login_attempt, clear_login_attempts, find_user_by_identifier
from app.services import RuleViolation, issue_copy, return_loan, renew_loan, reserve_title, record_audit, notify_member
from app.routes.smart import _catalog_search
from app.routes.common import templates, page_user, page_role

router = APIRouter()


def _redirect_with_message(path: str, kind: str, text: str) -> RedirectResponse:
    return RedirectResponse(f"{path}?{urlencode({kind: text})}", status_code=303)

def _safe_next_path(value: str | None) -> str:
    """Allow only same-site paths as post-login destinations."""
    if not value or "\\" in value or "\r" in value or "\n" in value:
        return "/"
    parts = urlsplit(value)
    if parts.scheme or parts.netloc or not parts.path.startswith("/") or parts.path.startswith("//"):
        return "/"
    return parts.path + (f"?{parts.query}" if parts.query else "")

def _profile_image_format_and_dimensions(raw: bytes) -> tuple[str, int, int] | None:
    if raw.startswith(b"\x89PNG\r\n\x1a\n") and len(raw) >= 24 and raw[12:16] == b"IHDR":
        width, height = struct.unpack(">II", raw[16:24])
        return ("png", width, height)
    if raw.startswith(b"\xff\xd8"):
        pos = 2
        sof_markers = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
        while pos + 4 <= len(raw):
            if raw[pos] != 0xFF:
                return None
            while pos < len(raw) and raw[pos] == 0xFF:
                pos += 1
            if pos >= len(raw):
                return None
            marker = raw[pos]
            pos += 1
            if marker in {0xD8, 0xD9} or 0xD0 <= marker <= 0xD7:
                continue
            if pos + 2 > len(raw):
                return None
            segment_length = int.from_bytes(raw[pos:pos + 2], "big")
            if segment_length < 2 or pos + segment_length > len(raw):
                return None
            if marker in sof_markers and segment_length >= 7:
                height, width = struct.unpack(">HH", raw[pos + 3:pos + 7])
                return ("jpg", width, height)
            pos += segment_length
        return None
    return None

@router.get("/help", response_class=HTMLResponse)
def help_page(request: Request):
    return templates.TemplateResponse(request=request, name="help.html", context={
        "request": request,
        "help_email": settings.library_help_email,
        "help_phone": settings.library_help_phone,
    })

@router.get("/login", response_class=HTMLResponse)
def login_page(request: Request):
    next_path = _safe_next_path(request.query_params.get("next"))
    return templates.TemplateResponse(request=request, name="login.html", context={
        "request": request, "error": None, "identifier": "",
        "next": "" if next_path == "/" else next_path,
        "success": "Your password was changed. Sign in with your new password." if request.query_params.get("message") == "password-updated" else None,
    })

@router.post("/login", response_class=HTMLResponse)
def login_form(request: Request, identifier: str | None = Form(None, max_length=255), email: str | None = Form(None, max_length=255), password: str = Form(max_length=128), next: str | None = Form(None), db: Session = Depends(get_db)):
    identity = (identifier or email or "").strip()
    next_path = _safe_next_path(next)
    next_value = "" if next_path == "/" else next_path
    client_key = f"{request.client.host if request.client else 'unknown'}:{identity.lower()}"
    retry_after = consume_login_attempt(client_key)
    if retry_after:
        wait = f"{retry_after} seconds" if retry_after < 60 else f"about {(retry_after + 59) // 60} minutes"
        message = f"Too many sign-in attempts. Please try again in {wait}. If you need help sooner, contact the WCBT library desk."
        return templates.TemplateResponse(request=request, name="login.html", context={
            "request": request, "error": message, "identifier": identity, "success": None, "next": next_value,
        }, status_code=429, headers={"Retry-After": str(retry_after)})
    user = find_user_by_identifier(db, identity)
    if not user or user.status != "active" or not verify_password(password, user.password_hash):
        return templates.TemplateResponse(request=request, name="login.html", context={"request": request, "error": "Email or password is incorrect.", "identifier": identity, "success": None, "next": next_value}, status_code=401)
    clear_login_attempts(client_key)
    response = RedirectResponse(next_path, status_code=303); response.set_cookie("lms_token", create_token(user), httponly=True, samesite="lax", secure=settings.cookie_secure, max_age=settings.access_token_minutes*60, path="/")
    return response

@router.post("/logout")
def logout(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get("lms_token")
    if token:
        try:
            revoke_token(token, db)
        except Exception:
            db.rollback()
    r = RedirectResponse("/login", status_code=303); r.delete_cookie("lms_token", httponly=True, samesite="lax", secure=settings.cookie_secure, path="/"); return r

@router.get("/account", response_class=HTMLResponse)
def account_page(request: Request, db: Session = Depends(get_db)):
    user = page_user(request, db)
    return templates.TemplateResponse(request=request, name="account.html", context={
        "request": request, "user": user,
        "error": request.query_params.get("error"),
        "message": request.query_params.get("message"),
    })

@router.get("/account/avatar", include_in_schema=False)
def account_avatar(request: Request, db: Session = Depends(get_db)):
    user = page_user(request, db)
    if not user.profile_image_name:
        raise HTTPException(404, "Profile image not found")
    image_path = (Path(settings.upload_dir) / "profile-images" / user.profile_image_name).resolve()
    if image_path.parent != (Path(settings.upload_dir) / "profile-images").resolve() or not image_path.is_file():
        raise HTTPException(404, "Profile image not found")
    media_type = "image/png" if image_path.suffix == ".png" else "image/jpeg"
    return FileResponse(image_path, media_type=media_type, headers={"Cache-Control": "private, no-store"})

@router.post("/account/profile")
def update_account_profile(request: Request, name: str = Form(max_length=120),
                           email: str = Form(max_length=255), phone: str = Form("", max_length=30),
                           current_password: str = Form(max_length=128),
                           profile_image: UploadFile | None = File(None),
                           remove_profile_image: bool = Form(False), db: Session = Depends(get_db)):
    user = page_user(request, db)
    if not verify_password(current_password, user.password_hash):
        return RedirectResponse("/account?error=current-password", 303)
    if profile_image and profile_image.filename and remove_profile_image:
        return RedirectResponse("/account?error=image-action-conflict", 303)
    new_image_name = None
    image_bytes = None
    if profile_image and profile_image.filename:
        raw = profile_image.file.read(3 * 1024 * 1024 + 1)
        if len(raw) > 3 * 1024 * 1024:
            return RedirectResponse("/account?error=image-too-large", 303)
        detected = _profile_image_format_and_dimensions(raw)
        if not detected or detected[1] < 1 or detected[2] < 1 or detected[1] * detected[2] > 20_000_000:
            return RedirectResponse("/account?error=image-invalid", 303)
        extension, _, _ = detected
        image_bytes = raw
        new_image_name = f"{uuid.uuid4().hex}.{extension}"
    clean_name = name.strip()
    clean_email = email.strip().lower()
    clean_phone = phone.strip()
    if not clean_name:
        return RedirectResponse("/account?error=name-required", 303)
    if not re.fullmatch(r"[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+", clean_email):
        return RedirectResponse("/account?error=email-invalid", 303)
    if clean_phone and (not re.fullmatch(r"[0-9+() .-]{7,30}", clean_phone) or len(re.sub(r"\D", "", clean_phone)) < 7):
        return RedirectResponse("/account?error=phone-invalid", 303)
    duplicate = db.scalar(select(User.id).where(func.lower(User.email) == clean_email, User.id != user.id))
    if duplicate:
        return RedirectResponse("/account?error=email-in-use", 303)
    user.name = clean_name
    user.email = clean_email
    user.phone = clean_phone or None
    old_image_name = user.profile_image_name
    if new_image_name:
        image_dir = Path(settings.upload_dir) / "profile-images"
        image_dir.mkdir(parents=True, exist_ok=True)
        (image_dir / new_image_name).write_bytes(image_bytes)
        user.profile_image_name = new_image_name
    elif remove_profile_image:
        user.profile_image_name = None
    record_audit(db, user, "account.profile_updated", "user", user.id,
                 {"fields": ["name", "email", "phone"] + (["profile_image"] if new_image_name or remove_profile_image else [])})
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if new_image_name:
            (Path(settings.upload_dir) / "profile-images" / new_image_name).unlink(missing_ok=True)
        return RedirectResponse("/account?error=email-in-use", 303)
    if old_image_name and (new_image_name or remove_profile_image):
        (Path(settings.upload_dir) / "profile-images" / old_image_name).unlink(missing_ok=True)
    return RedirectResponse("/account?message=profile-updated", 303)

@router.post("/account/password")
def update_account_password(request: Request, current_password: str = Form(max_length=128),
                            new_password: str = Form(max_length=128),
                            confirm_password: str = Form(max_length=128), db: Session = Depends(get_db)):
    user = page_user(request, db)
    if not verify_password(current_password, user.password_hash):
        return RedirectResponse("/account?error=current-password", 303)
    if new_password != confirm_password:
        return RedirectResponse("/account?error=password-mismatch", 303)
    if verify_password(new_password, user.password_hash):
        return RedirectResponse("/account?error=password-unchanged", 303)
    try:
        user.password_hash = hash_password(new_password)
    except ValueError:
        return RedirectResponse("/account?error=password-policy", 303)
    record_audit(db, user, "account.password_updated", "user", user.id)
    token = request.cookies.get("lms_token")
    if not token:
        db.rollback()
        raise HTTPException(401, "Sign in again to change your password")
    try:
        revoke_token(token, db)
    except Exception:
        db.rollback()
        raise HTTPException(401, "Could not safely close this session; sign in again and retry")
    response = RedirectResponse("/login?message=password-updated", 303)
    response.delete_cookie("lms_token", httponly=True, samesite="lax", secure=settings.cookie_secure, path="/")
    return response

@router.get("/", response_class=HTMLResponse)
def dashboard(request: Request, db: Session = Depends(get_db)):
    user = page_user(request, db)
    if user.role == "member":
        member = db.scalar(select(Member).where(Member.user_id == user.id))
        loans = db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title)).where(Loan.member_id == member.id, Loan.status == "active")).all()
        fines = db.scalars(select(Fine).join(Loan).where(Loan.member_id == member.id, Fine.status.in_(["unpaid", "payment_requested"]))).all()
        return templates.TemplateResponse(request=request, name="member.html", context={"request":request,"user":user,"loans":loans,"fines":fines,"today":date.today(),"self_service_enabled":settings.self_service_enabled})
    cards = {"titles": db.scalar(select(func.count()).select_from(Title).where(Title.deleted_at.is_(None))) or 0,
             "copies": db.scalar(select(func.count()).select_from(Copy)) or 0,
             "issued": db.scalar(select(func.count()).select_from(Copy).where(Copy.status=="issued")) or 0,
             "members": db.scalar(select(func.count()).select_from(Member).where(Member.membership_status=="active")) or 0,
             "overdue": db.scalar(select(func.count()).select_from(Loan).where(Loan.status=="active",Loan.due_date<date.today())) or 0}
    recent = db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title),joinedload(Loan.member).joinedload(Member.user)).order_by(desc(Loan.created_at)).limit(10)).all()
    top = db.execute(select(Title.title,func.count(Loan.id).label("n")).select_from(Title).join(Copy,Copy.title_id==Title.id).join(Loan,Loan.copy_id==Copy.id).group_by(Title.id).order_by(desc("n")).limit(5)).all()
    return templates.TemplateResponse(request=request, name="dashboard.html", context={"request":request,"user":user,"cards":cards,"recent":recent,"top":top})

@router.get("/books", response_class=HTMLResponse)
def books_page(request:Request,q:str=Query("",max_length=250),category:str|None=Query(None,max_length=120),db:Session=Depends(get_db)):
    user=page_user(request,db); page_role(user,"admin","librarian","member")
    ranked=_catalog_search(db,q,category=category,limit=300)
    titles=[db.get(Title,item["id"]) for item in ranked]
    relevance={item["id"]:item["relevance"] for item in ranked}
    title_ids=[t.id for t in titles]
    counts={title_id:0 for title_id in title_ids}
    counts.update(dict(db.execute(select(Copy.title_id,func.count(Copy.id)).where(Copy.status=="available",Copy.title_id.in_(title_ids)).group_by(Copy.title_id)).all()) if title_ids else {})
    copies_by_title={title_id:[] for title_id in title_ids}
    copies=db.scalars(select(Copy).options(joinedload(Copy.shelf)).where(Copy.title_id.in_(title_ids)).order_by(Copy.barcode)).all() if title_ids else []
    for copy in copies: copies_by_title[copy.title_id].append(copy)
    shelves=db.scalars(select(Shelf).order_by(Shelf.shelf_code)).all()
    categories=db.scalars(select(Title.category).where(Title.deleted_at.is_(None)).distinct().order_by(Title.category)).all()
    return templates.TemplateResponse(request=request, name="books.html", context={"request":request,"user":user,"titles":titles,"counts":counts,"copies_by_title":copies_by_title,"shelves":shelves,"q":q,"category":category,"relevance":relevance,"categories":categories})

@router.post("/books/create")
def book_create(request:Request,title:str=Form(min_length=1,max_length=250),author:str=Form(min_length=1,max_length=200),isbn:str=Form("",max_length=40),category:str=Form("General",max_length=120),reading_level:str=Form("all_levels"),db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    if reading_level not in {"all_levels","beginner","intermediate","advanced"}: raise HTTPException(422,"Invalid reading level")
    t=Title(title=title.strip(),author=author.strip(),isbn=isbn.strip() or None,category=category.strip() or "General",reading_level=reading_level)
    db.add(t)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A title with that ISBN already exists")
    return RedirectResponse("/books?message=Saved+successfully",303)

@router.post("/copies/create")
def copy_create(request:Request,title_id:int=Form(gt=0),barcode:str=Form(min_length=1,max_length=80),shelf_id:int|None=Form(None),db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    db.add(Copy(title_id=title_id,barcode=barcode.strip(),shelf_id=shelf_id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "That barcode is already assigned")
    return RedirectResponse("/books?message=Copy+added+successfully",303)

@router.post("/titles/{title_id}/outdated")
def outdated(request:Request,title_id:int,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian"); t=db.get(Title,title_id)
    if not t: raise HTTPException(404,"Title not found")
    t.is_outdated_flag=not t.is_outdated_flag; db.commit(); return RedirectResponse("/books?message=Collection+review+status+updated",303)

@router.get("/members",response_class=HTMLResponse)
def members_page(request:Request,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    members=db.scalars(select(Member).options(joinedload(Member.user)).order_by(Member.member_code)).all()
    loan_counts={m.id:(db.scalar(select(func.count()).select_from(Loan).where(Loan.member_id==m.id,Loan.status=="active")) or 0) for m in members}
    return templates.TemplateResponse(request=request, name="members.html", context={"request":request,"user":user,"members":members,"loan_counts":loan_counts})

@router.post("/members/create")
def member_create(request:Request,name:str=Form(min_length=1,max_length=120),email:str=Form(min_length=3,max_length=255),member_code:str=Form(min_length=1,max_length=40),password:str=Form(min_length=12,max_length=128),borrow_limit:int=Form(5,ge=1,le=50),db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    try:
        u=User(name=name.strip(),email=email.lower().strip(),password_hash=hash_password(password),role="member");db.add(u);db.flush()
        db.add(Member(user_id=u.id,member_code=member_code.strip(),borrow_limit=borrow_limit));db.commit()
    except (ValueError,IntegrityError):
        db.rollback();raise HTTPException(400,"Check password length and ensure email/member code are unique")
    return RedirectResponse("/members?message=Member+added+successfully",303)

@router.get("/members/{member_id}/reset-password", response_class=HTMLResponse)
def member_password_page(request: Request, member_id: int, db: Session = Depends(get_db)):
    user = page_user(request, db); page_role(user, "admin", "librarian")
    member = db.scalar(select(Member).options(joinedload(Member.user)).where(Member.id == member_id))
    if not member:
        raise HTTPException(404, "Member not found")
    return templates.TemplateResponse(request=request, name="member_reset_password.html", context={
        "request": request, "user": user, "member": member,
    })

@router.post("/members/{member_id}/reset-password")
def member_password_reset(request: Request, member_id: int,
                          new_password: str = Form(max_length=128),
                          confirm_password: str = Form(max_length=128),
                          db: Session = Depends(get_db)):
    user = page_user(request, db); page_role(user, "admin", "librarian")
    member = db.scalar(select(Member).options(joinedload(Member.user)).where(Member.id == member_id))
    if not member:
        raise HTTPException(404, "Member not found")
    if new_password != confirm_password:
        return RedirectResponse(f"/members/{member_id}/reset-password?error=The+new+password+and+confirmation+do+not+match.", 303)
    try:
        member.user.password_hash = hash_password(new_password)
    except ValueError:
        return RedirectResponse(f"/members/{member_id}/reset-password?error=Use+a+password+of+at+least+12+characters+and+no+more+than+72+UTF-8+bytes.", 303)
    record_audit(db, user, "member.password_reset", "user", member.user_id)
    db.commit()
    return RedirectResponse(f"/members/{member_id}/reset-password?message=Password+updated.+Share+the+new+password+securely+and+ask+the+member+to+change+it+after+signing+in.", 303)

@router.get("/circulation",response_class=HTMLResponse)
def circulation_page(request:Request,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    members=db.scalars(select(Member).options(joinedload(Member.user)).order_by(Member.member_code)).all()
    loans=db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title),joinedload(Loan.member).joinedload(Member.user)).where(Loan.status=="active").order_by(Loan.due_date)).all()
    error=request.query_params.get("error")
    return templates.TemplateResponse(request=request, name="circulation.html", context={"request":request,"user":user,"members":members,"loans":loans ,"today":date.today(),"error":error})

@router.post("/circulation/issue")
def issue_form(request:Request,member_id:int=Form(),barcode:str=Form(),db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    member=db.get(Member,member_id);copy=db.scalar(select(Copy).where(Copy.barcode==barcode.strip()))
    if not member or not copy:return RedirectResponse("/circulation?error=Member+or+barcode+not+found",303)
    try: issue_copy(db,member,copy,user);db.commit()
    except RuleViolation as e:db.rollback();return _redirect_with_message("/circulation", "error", str(e))
    except IntegrityError:db.rollback();return RedirectResponse("/circulation?error=Copy+changed+while+issuing.+Refresh+and+retry",303)
    return RedirectResponse("/circulation?message=Copy+issued+successfully",303)

@router.post("/reservations/create")
def reservation_form(request:Request,title_id:int=Form(),db:Session=Depends(get_db)):
    user=page_user(request,db)
    if user.role!="member" or not user.member or user.member.membership_status!="active":raise HTTPException(403,"Active member account required")
    title=db.get(Title,title_id)
    if not title or title.deleted_at:raise HTTPException(404,"Title not found")
    try:
        reserve_title(db,user.member,title);db.commit()
    except RuleViolation as e:
        db.rollback();return _redirect_with_message("/books", "message", str(e))
    return RedirectResponse("/books?message=Reservation+saved",303)

@router.get("/reservations", response_class=HTMLResponse)
def reservations_page(request: Request, db: Session = Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian","member")
    stmt=select(Reservation).order_by(Reservation.reserved_at.desc())
    if user.role=="member": stmt=stmt.where(Reservation.member_id==user.member.id)
    reservations=db.scalars(stmt.limit(500)).all()
    details=[(hold,db.get(Title,hold.title_id),db.get(Member,hold.member_id),db.get(Copy,hold.ready_copy_id) if hold.ready_copy_id else None) for hold in reservations]
    return templates.TemplateResponse(request=request,name="reservations.html",context={"request":request,"user":user,"reservations":details})

@router.post("/reservations/{reservation_id}/cancel")
def cancel_reservation(request: Request,reservation_id:int,db:Session=Depends(get_db)):
    user=page_user(request,db);hold=db.get(Reservation,reservation_id)
    if not hold: raise HTTPException(404,"Reservation not found")
    if user.role=="member" and (not user.member or hold.member_id!=user.member.id): raise HTTPException(404,"Reservation not found")
    if user.role not in {"member","librarian","admin"}: raise HTTPException(403,"Access denied")
    if hold.status not in {"pending","ready"}: raise HTTPException(409,"This reservation is already closed")
    if hold.status=="ready" and hold.ready_copy_id:
        copy=db.get(Copy,hold.ready_copy_id)
        if copy and copy.status=="reserved":
            waiting=db.scalar(select(Reservation).where(Reservation.title_id==hold.title_id,Reservation.status=="pending",Reservation.id!=hold.id).order_by(Reservation.reserved_at))
            if waiting:
                waiting.status="ready";waiting.ready_copy_id=copy.id
                next_member=db.get(Member,waiting.member_id);title=db.get(Title,hold.title_id)
                notify_member(db, next_member.id, "reservation_ready",
                              f"A copy of '{title.title}' is ready for pickup. Barcode: {copy.barcode}.")
            else: copy.status="available"
    hold.status="cancelled";db.commit()
    return RedirectResponse("/reservations?message=Reservation+cancelled",303)

@router.post("/circulation/{loan_id}/return")
def return_form(request:Request,loan_id:int,condition:str=Form("ok"),db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian");loan=db.get(Loan,loan_id)
    if not loan:raise HTTPException(404,"Loan not found")
    try:return_loan(db,loan,user,condition);db.commit()
    except RuleViolation as e:db.rollback();raise HTTPException(400,str(e))
    return RedirectResponse("/circulation?message=Copy+returned+successfully",303)

@router.post("/circulation/{loan_id}/renew")
def renew_form(request:Request,loan_id:int,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian");loan=db.get(Loan,loan_id)
    if not loan:raise HTTPException(404,"Loan not found")
    try:renew_loan(db,loan);db.commit()
    except RuleViolation as e:db.rollback();raise HTTPException(400,str(e))
    return RedirectResponse("/circulation?message=Loan+renewed+successfully",303)

@router.get("/scan", response_class=HTMLResponse)
def scan_page(request: Request, barcode: str = Query("", max_length=80), db: Session = Depends(get_db)):
    user = page_user(request, db)
    if user.role != "member":
        return RedirectResponse("/circulation", 303)
    if not user.member:
        raise HTTPException(403, "Active member account required")
    code = barcode.strip()
    if code:
        return RedirectResponse(f"/copy/{quote(code, safe='')}", 303)
    loans = db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title)).where(
        Loan.member_id == user.member.id, Loan.status == "active").order_by(Loan.due_date)).all()
    return templates.TemplateResponse(request=request, name="scan.html", context={
        "request": request, "user": user, "loans": loans, "today": date.today(),
        "self_service_enabled": settings.self_service_enabled,
    })

@router.post("/self-service/borrow")
def self_service_borrow(request: Request, barcode: str = Form(max_length=80),
                        db: Session = Depends(get_db)):
    user = page_user(request, db)
    if not settings.self_service_enabled:
        raise HTTPException(403, "Self-service is turned off")
    if user.role != "member" or not user.member:
        raise HTTPException(403, "Active member account required")
    code = barcode.strip()
    if not code:
        return _redirect_with_message("/scan", "error", "Enter the barcode printed on the copy.")
    copy_url = f"/copy/{quote(code, safe='')}"
    copy = db.scalar(select(Copy).where(Copy.barcode == code))
    if not copy:
        return _redirect_with_message("/scan", "error", "Copy not found. Check the barcode and try again.")
    try:
        loan = issue_copy(db, user.member, copy, user, source="self_service")
        db.commit()
    except RuleViolation as exc:
        db.rollback()
        return _redirect_with_message(copy_url, "error", str(exc))
    except IntegrityError:
        db.rollback()
        return _redirect_with_message(copy_url, "error", "This copy changed while you were borrowing. Try again.")
    return _redirect_with_message(copy_url, "message", f"Borrowed. Due back {loan.due_date}.")

@router.post("/self-service/return")
def self_service_return(request: Request, barcode: str = Form(max_length=80),
                        condition: str = Form("ok"), db: Session = Depends(get_db)):
    user = page_user(request, db)
    if not settings.self_service_enabled:
        raise HTTPException(403, "Self-service is turned off")
    if user.role != "member" or not user.member:
        raise HTTPException(403, "Active member account required")
    code = barcode.strip()
    if not code:
        return _redirect_with_message("/scan", "error", "Enter the barcode printed on the copy.")
    copy_url = f"/copy/{quote(code, safe='')}"
    copy = db.scalar(select(Copy).where(Copy.barcode == code))
    if not copy:
        return _redirect_with_message("/scan", "error", "Copy not found. Check the barcode and try again.")
    loan = db.scalar(select(Loan).where(Loan.copy_id == copy.id, Loan.status == "active"))
    if not loan or loan.member_id != user.member.id:
        return _redirect_with_message(copy_url, "error", "This copy is not on your account.")
    if condition not in {"ok", "damaged"}:
        condition = "ok"
    try:
        fine = return_loan(db, loan, user, condition=condition, source="self_service")
        db.commit()
    except RuleViolation as exc:
        db.rollback()
        return _redirect_with_message(copy_url, "error", str(exc))
    message = "Returned. Thank you."
    if condition == "damaged":
        message = "Returned and flagged for staff inspection."
    if fine:
        message += f" A fine of ${fine.amount:.2f} was added."
    return _redirect_with_message(copy_url, "message", message)

@router.get("/fines",response_class=HTMLResponse)
def fines_page(request:Request,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    fines=db.scalars(select(Fine).options(joinedload(Fine.loan).joinedload(Loan.member).joinedload(Member.user),joinedload(Fine.loan).joinedload(Loan.copy).joinedload(Copy.title)).order_by(desc(Fine.created_at))).all()
    return templates.TemplateResponse(request=request, name="fines.html", context={"request":request,"user":user,"fines":fines})

@router.post("/fines/{fine_id}/pay")
def pay_fine(request:Request,fine_id:int,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    f=db.get(Fine,fine_id)
    if not f:raise HTTPException(404,"Fine not found")
    if f.status not in {"unpaid", "payment_requested"}: raise HTTPException(409,"Fine is already settled")
    payment=Payment(fine_id=f.id,amount=f.amount,method="in_person",received_by=user.id)
    db.add(payment);db.flush()
    f.status="paid";f.paid_at=utcnow()
    record_audit(db,user,"fine.payment_recorded","fine",f.id,{"payment_id":payment.id,"amount":f.amount,"method":payment.method})
    db.commit();return RedirectResponse("/fines?message=Payment+recorded+successfully",303)

@router.post("/fines/{fine_id}/request-payment")
def request_fine_payment(request:Request,fine_id:int,db:Session=Depends(get_db)):
    user=page_user(request,db)
    if user.role!="member" or not user.member: raise HTTPException(403,"Member account required")
    fine=db.get(Fine,fine_id)
    if not fine or db.get(Loan,fine.loan_id).member_id!=user.member.id: raise HTTPException(404,"Fine not found")
    if fine.status!="unpaid": raise HTTPException(409,"Fine is not awaiting payment")
    fine.status="payment_requested"
    notify_member(db,user.member.id,"payment_requested",f"Payment requested for fine #{fine.id}. A librarian must confirm receipt.")
    record_audit(db,user,"fine.payment_requested","fine",fine.id)
    db.commit();return RedirectResponse("/?message=Payment+request+sent",303)

@router.get("/reports",response_class=HTMLResponse)
def reports_page(request:Request,db:Session=Depends(get_db)):
    user=page_user(request,db);page_role(user,"admin","librarian")
    overdue=db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title),joinedload(Loan.member).joinedload(Member.user)).where(Loan.status=="active",Loan.due_date<date.today()).order_by(Loan.due_date)).all()
    low_use=db.scalars(select(Title).where(Title.deleted_at.is_(None),Title.is_outdated_flag.is_(True))).all()
    losses=db.scalars(select(LossDamageLog).options(joinedload(LossDamageLog.copy).joinedload(Copy.title)).order_by(desc(LossDamageLog.created_at))).all()
    most=db.execute(select(Title.title,func.count(Loan.id).label("n")).select_from(Title).join(Copy,Copy.title_id==Title.id).join(Loan,Loan.copy_id==Copy.id).group_by(Title.id).order_by(desc("n")).limit(10)).all()
    return templates.TemplateResponse(request=request, name="reports.html", context={"request":request,"user":user,"overdue":overdue,"low_use":low_use,"losses":losses,"most":most,"today":date.today()})

