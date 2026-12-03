from datetime import date, timedelta
from pathlib import Path
import asyncio
import json
import secrets
from fastapi import APIRouter, Depends, HTTPException, Request, Form, UploadFile, File, Query
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from app.config import settings
from app.database import SessionLocal, get_db
from app.models import (AuditLog, Copy, Fine, Loan, Member, Notification, Payment, Reservation, Softcopy, Title, User, utcnow)
from app.security import current_user, roles, verify_password, create_token, hash_password, consume_login_attempt, clear_login_attempts, find_user_by_identifier
from app.services import RuleViolation, issue_copy, return_loan, renew_loan, reserve_title, record_audit, notify_member
from app.schemas.api import TitleIn, CopyIn, MemberIn, CirculationIn, ReturnIn
from app.routes.common import page_user

router = APIRouter()


def live_snapshot(db: Session, user: User) -> str:
    """Return a compact, comparable snapshot of the data this user can see.

    The SSE stream sends an event whenever this string changes, so issue and
    return actions reach every open student and staff screen without polling
    application state in the browser.
    """
    if user.role == "member":
        member = db.scalar(select(Member).where(Member.user_id == user.id))
        if not member:
            return "member:none"
        loans = db.execute(select(Loan.id, Loan.status, Loan.due_date, Loan.return_date)
                           .where(Loan.member_id == member.id)
                           .order_by(Loan.id.desc()).limit(25)).all()
        fines = db.scalar(select(func.count()).select_from(Fine).join(Loan).where(
            Loan.member_id == member.id,
            Fine.status.in_(["unpaid", "payment_requested"]))) or 0
        holds = db.scalar(select(func.count()).select_from(Reservation).where(
            Reservation.member_id == member.id,
            Reservation.status.in_(["pending", "ready"]))) or 0
        last_audit = db.scalar(select(func.max(AuditLog.id))) or 0
        return json.dumps({
            "loans": [[row[0], row[1], str(row[2]), str(row[3]) if row[3] else None] for row in loans],
            "fines": fines,
            "holds": holds,
            "last_audit": last_audit,
        }, sort_keys=True)
    issued = db.scalar(select(func.count()).select_from(Copy).where(Copy.status == "issued")) or 0
    available = db.scalar(select(func.count()).select_from(Copy).where(Copy.status == "available")) or 0
    active = db.scalar(select(func.count()).select_from(Loan).where(Loan.status == "active")) or 0
    overdue = db.scalar(select(func.count()).select_from(Loan).where(
        Loan.status == "active", Loan.due_date < date.today())) or 0
    pending = db.scalar(select(func.count()).select_from(Reservation).where(
        Reservation.status == "pending")) or 0
    last_loan = db.scalar(select(func.max(Loan.id))) or 0
    last_audit = db.scalar(select(func.max(AuditLog.id))) or 0
    return json.dumps({"issued": issued, "available": available, "active": active,
                       "overdue": overdue, "pending": pending,
                       "last_loan": last_loan, "last_audit": last_audit}, sort_keys=True)


def _live_user(request: Request) -> User | None:
    db = SessionLocal()
    try:
        return page_user(request, db)
    except HTTPException:
        return None
    finally:
        db.close()


@router.get("/api/live")
def live_updates(request: Request):
    """Server-sent events stream that emits whenever circulation data changes."""
    user = _live_user(request)
    if not user:
        raise HTTPException(401, "Sign in to receive live updates")
    user_id = user.id

    async def stream():
        last = None
        idle = 0
        yield ": connected\n\n"
        while True:
            def read_snapshot():
                db = SessionLocal()
                try:
                    current = db.get(User, user_id)
                    if not current or current.status != "active":
                        return None
                    return live_snapshot(db, current)
                finally:
                    db.close()

            snapshot = await run_in_threadpool(read_snapshot)
            if snapshot is None:
                return
            if last is not None and snapshot != last:
                idle = 0
                yield f"event: update\ndata: {json.dumps({'at': utcnow().isoformat()})}\n\n"
            else:
                idle += 1
                if idle >= 15:
                    idle = 0
                    yield ": keep-alive\n\n"
            last = snapshot
            await asyncio.sleep(2)

    return StreamingResponse(stream(), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache, no-store",
        "X-Accel-Buffering": "no",
        "Connection": "keep-alive",
    })


@router.post("/api/auth/token")
def login(request: Request, email: str | None = Form(None, max_length=255), identifier: str | None = Form(None, max_length=255), password: str = Form(max_length=128), db: Session = Depends(get_db)):
    identity = (identifier or email or "").strip()
    client_key = f"{request.client.host if request.client else 'unknown'}:{identity.lower()}"
    retry_after = consume_login_attempt(client_key)
    if retry_after:
        raise HTTPException(429, "Too many sign-in attempts; try again later", headers={"Retry-After": str(retry_after)})
    user = find_user_by_identifier(db, identity)
    if not user or user.status != "active" or not verify_password(password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    clear_login_attempts(client_key)
    response = JSONResponse({"token_type": "cookie", "role": user.role})
    response.set_cookie("lms_token", create_token(user), httponly=True, samesite="lax", secure=settings.cookie_secure, max_age=settings.access_token_minutes * 60, path="/")
    return response

@router.get("/api/dashboard")
def api_dashboard(user:User=Depends(roles("admin", "librarian")),db:Session=Depends(get_db)):
    return {"total_titles":db.scalar(select(func.count()).select_from(Title).where(Title.deleted_at.is_(None))),"total_copies":db.scalar(select(func.count()).select_from(Copy)),"issued_books":db.scalar(select(func.count()).select_from(Copy).where(Copy.status=="issued")),"active_members":db.scalar(select(func.count()).select_from(Member).where(Member.membership_status=="active")),"overdue_books":db.scalar(select(func.count()).select_from(Loan).where(Loan.status=="active",Loan.due_date<date.today()))}

@router.get("/api/audit-logs")
def list_audit_logs(limit:int=Query(100,ge=1,le=500),user:User=Depends(roles("admin")),db:Session=Depends(get_db)):
    events=db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc(),AuditLog.id.desc()).limit(limit)).all()
    return [{"id":e.id,"actor_id":e.actor_id,"action":e.action,"entity_type":e.entity_type,
             "entity_id":e.entity_id,"details":e.details,"created_at":e.created_at} for e in events]

@router.get("/api/titles")
def list_titles(q:str=Query("",max_length=250),user:User=Depends(current_user),db:Session=Depends(get_db)):
    stmt=select(Title).where(Title.deleted_at.is_(None))
    if q:stmt=stmt.where((Title.title.ilike(f"%{q}%"))|(Title.author.ilike(f"%{q}%"))|(Title.isbn.ilike(f"%{q}%")))
    return [{"id":t.id,"title":t.title,"author":t.author,"isbn":t.isbn,"category":t.category,"available":db.scalar(select(func.count()).select_from(Copy).where(Copy.title_id==t.id,Copy.status=="available"))} for t in db.scalars(stmt.limit(300)).all()]

@router.post("/api/titles",status_code=201)
def create_title(data:TitleIn,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    t=Title(**data.model_dump());db.add(t)
    try:db.commit()
    except IntegrityError:db.rollback();raise HTTPException(409,"A title with that ISBN already exists")
    db.refresh(t);return {"id":t.id,"title":t.title}

@router.patch("/api/titles/{title_id}")
def update_title(title_id:int,data:TitleIn,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    t=db.get(Title,title_id)
    if not t or t.deleted_at:raise HTTPException(404,"Title not found")
    for k,v in data.model_dump().items():setattr(t,k,v)
    db.commit();return {"id":t.id,"title":t.title}

@router.delete("/api/titles/{title_id}",status_code=204)
def archive_title(title_id:int,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    t=db.get(Title,title_id)
    if not t:raise HTTPException(404,"Title not found")
    if db.scalar(select(Loan.id).join(Copy).where(Copy.title_id==title_id,Loan.status=="active")):raise HTTPException(409,"Title has active loans")
    t.deleted_at=utcnow();db.commit()

@router.post("/api/copies",status_code=201)
def create_copy(data:CopyIn,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    if not db.get(Title,data.title_id):raise HTTPException(404,"Title not found")
    c=Copy(**data.model_dump());db.add(c)
    try:db.commit()
    except IntegrityError:db.rollback();raise HTTPException(409,"Barcode or RFID tag is already assigned")
    db.refresh(c);return {"id":c.id,"barcode":c.barcode}

@router.get("/api/copies/{barcode}/location")
def find_copy(barcode:str,user:User=Depends(current_user),db:Session=Depends(get_db)):
    c=db.scalar(select(Copy).options(joinedload(Copy.title),joinedload(Copy.shelf)).where(Copy.barcode==barcode))
    if not c:raise HTTPException(404,"Copy not found")
    return {"barcode":c.barcode,"title":c.title.title,"status":c.status,"shelf":c.shelf.shelf_code if c.shelf else None,"section":c.shelf.section if c.shelf else None,"aisle":c.shelf.aisle if c.shelf else None}

@router.post("/api/members",status_code=201)
def create_member(data:MemberIn,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    try:
        u=User(name=data.name.strip(),email=data.email.lower().strip(),password_hash=hash_password(data.password),role="member")
        db.add(u);db.flush()
        m=Member(user_id=u.id,member_code=data.member_code.strip(),borrow_limit=data.borrow_limit)
        db.add(m);db.commit()
    except IntegrityError:db.rollback();raise HTTPException(409,"Email or member code is already in use")
    return {"id":m.id,"member_code":m.member_code}

@router.post("/api/circulation/issue",status_code=201)
def api_issue(data:CirculationIn,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    m=db.get(Member,data.member_id) if data.member_id else None
    c=db.get(Copy,data.copy_id) if data.copy_id else db.scalar(select(Copy).where(Copy.barcode==data.barcode)) if data.barcode else None
    if not m or not c:raise HTTPException(404,"Member or copy not found")
    try:
        loan=issue_copy(db,m,c,user);db.commit();return {"loan_id":loan.id,"due_date":loan.due_date}
    except RuleViolation as e:db.rollback();raise HTTPException(409,str(e))
    except IntegrityError:db.rollback();raise HTTPException(409,"Copy was issued concurrently; reload and retry")

@router.post("/api/circulation/{loan_id}/return")
def api_return(loan_id:int,data:ReturnIn,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    loan=db.get(Loan,loan_id)
    if not loan:raise HTTPException(404,"Loan not found")
    try:
        fine=return_loan(db,loan,user,data.condition);db.commit();return {"loan_id":loan.id,"fine":fine.amount if fine else 0,"status":loan.status}
    except RuleViolation as e:db.rollback();raise HTTPException(409,str(e))

@router.post("/api/circulation/{loan_id}/renew")
def api_renew(loan_id:int,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    loan=db.get(Loan,loan_id)
    if not loan:raise HTTPException(404,"Loan not found")
    try:renew_loan(db,loan);db.commit();return {"due_date":loan.due_date,"renewals":loan.renewals}
    except RuleViolation as e:db.rollback();raise HTTPException(409,str(e))

@router.post("/api/reservations",status_code=201)
def reserve(title_id:int,user:User=Depends(current_user),db:Session=Depends(get_db)):
    member=user.member
    if user.role!="member" or not member or member.membership_status!="active":raise HTTPException(403,"Active member account required")
    if not db.get(Title,title_id):raise HTTPException(404,"Title not found")
    try:
        r=reserve_title(db,member,db.get(Title,title_id));db.commit()
    except RuleViolation as e:
        db.rollback();raise HTTPException(409,str(e))
    return {"reservation_id":r.id,"status":r.status}

@router.post("/api/loans/{loan_id}/renew")
def member_renew(loan_id:int,user:User=Depends(current_user),db:Session=Depends(get_db)):
    loan=db.get(Loan,loan_id)
    if user.role!="member" or not user.member or not loan or loan.member_id!=user.member.id:raise HTTPException(404,"Loan not found")
    try:renew_loan(db,loan);db.commit();return {"due_date":loan.due_date}
    except RuleViolation as e:db.rollback();raise HTTPException(409,str(e))

@router.get("/api/me")
def my_account(user:User=Depends(current_user),db:Session=Depends(get_db)):
    if user.role!="member" or not user.member:raise HTTPException(403,"Member account required")
    m=user.member
    loans=db.scalars(select(Loan).options(joinedload(Loan.copy).joinedload(Copy.title)).where(Loan.member_id==m.id,Loan.status=="active")).all()
    fines=db.scalars(select(Fine).join(Loan).where(Loan.member_id==m.id)).all()
    return {"member_code":m.member_code,"borrow_limit":m.borrow_limit,"loans":[{"id":l.id,"title":l.copy.title.title,"barcode":l.copy.barcode,"due_date":l.due_date,"overdue":l.due_date<date.today()} for l in loans],"fines":[{"amount":f.amount,"reason":f.reason,"status":f.status} for f in fines]}

@router.post("/api/fines/{fine_id}/request-payment")
def member_pay_fine(fine_id:int,user:User=Depends(current_user),db:Session=Depends(get_db)):
    f=db.get(Fine,fine_id)
    if user.role!="member" or not user.member or not f or db.get(Loan,f.loan_id).member_id!=user.member.id:raise HTTPException(404,"Fine not found")
    if f.status!="unpaid": raise HTTPException(409,"Fine is not awaiting payment")
    f.status="payment_requested"
    notify_member(db,user.member.id,"payment_requested",f"Payment requested for fine #{f.id}. A librarian must confirm receipt.")
    record_audit(db,user,"fine.payment_requested","fine",f.id)
    db.commit();return {"status":f.status,"message":"Payment request sent; a librarian must confirm receipt."}

@router.post("/api/fines/{fine_id}/payments",status_code=201)
def record_fine_payment(fine_id:int,user:User=Depends(roles("admin","librarian")),db:Session=Depends(get_db)):
    fine=db.get(Fine,fine_id)
    if not fine: raise HTTPException(404,"Fine not found")
    if fine.status not in {"unpaid","payment_requested"}: raise HTTPException(409,"Fine is already settled")
    payment=Payment(fine_id=fine.id,amount=fine.amount,method="in_person",received_by=user.id)
    db.add(payment);db.flush()
    fine.status="paid";fine.paid_at=utcnow()
    record_audit(db,user,"fine.payment_recorded","fine",fine.id,{"payment_id":payment.id,"amount":fine.amount,"method":payment.method})
    db.commit()
    return {"payment_id":payment.id,"fine_id":fine.id,"amount":payment.amount,"status":fine.status}

@router.post("/api/softcopies",status_code=201)
async def upload_softcopy(title_id:int,access_level:str="all_members",file:UploadFile=File(...),user:User=Depends(roles("admin")),db:Session=Depends(get_db)):
    if access_level not in {"all_members","staff_only"}:raise HTTPException(400,"Invalid access level")
    if not db.get(Title,title_id):raise HTTPException(404,"Title not found")
    if file.content_type not in {"application/pdf","application/epub+zip","application/octet-stream"}:raise HTTPException(400,"Only PDF and EPUB files are supported")
    contents=await file.read(settings.max_upload_mb*1024*1024+1)
    if len(contents)>settings.max_upload_mb*1024*1024:raise HTTPException(413,"File exceeds upload limit")
    suffix=Path(file.filename or "").suffix.lower()
    if suffix==".pdf" and not contents.startswith(b"%PDF-"):raise HTTPException(400,"File content is not a PDF")
    if suffix==".epub" and (not contents.startswith(b"PK") or b"mimetype" not in contents[:4096]):raise HTTPException(400,"File content is not a valid EPUB archive")
    if suffix not in {".pdf",".epub"}:raise HTTPException(400,"Use a .pdf or .epub file")
    stored=secrets.token_hex(24)+Path(file.filename or "book.pdf").suffix.lower()
    Path(settings.upload_dir,stored).write_bytes(contents)
    s=Softcopy(title_id=title_id,stored_name=stored,original_name=Path(file.filename or "softcopy").name,uploaded_by=user.id,access_level=access_level);db.add(s);db.commit();return {"id":s.id,"title_id":title_id,"access_level":access_level}

@router.get("/api/softcopies/{softcopy_id}/download")
def download_softcopy(softcopy_id:int,user:User=Depends(current_user),db:Session=Depends(get_db)):
    s=db.get(Softcopy,softcopy_id)
    if not s:raise HTTPException(404,"Softcopy not found")
    if s.access_level=="staff_only" and user.role not in {"admin","librarian"}:raise HTTPException(403,"Staff access required")
    if s.access_level=="all_members" and user.role=="member":
        entitled=db.scalar(select(Loan.id).join(Copy).where(Loan.member_id==user.member.id,Loan.status=="active",Copy.title_id==s.title_id)) if user.member else None
        if not entitled:raise HTTPException(403,"Borrow this title to access its softcopy")
    path=Path(settings.upload_dir,s.stored_name).resolve()
    if not path.is_file() or path.parent!=Path(settings.upload_dir).resolve():raise HTTPException(404,"File unavailable")
    return FileResponse(path,filename=s.original_name,media_type="application/octet-stream")

@router.post("/api/notifications/run")
def run_notifications(user:User=Depends(roles("admin")),db:Session=Depends(get_db)):
    today=date.today();made=0
    loans=db.scalars(select(Loan).where(Loan.status=="active",Loan.due_date<=today+timedelta(days=3))).all()
    for loan in loans:
        kind="overdue" if loan.due_date<today else "due_soon"
        duplicate=db.scalar(select(Notification.id).where(Notification.member_id==loan.member_id,Notification.type==kind,func.date(Notification.sent_at)==today.isoformat()))
        if not duplicate:
            notice=notify_member(db,loan.member_id,kind,f"'{loan.copy.title.title}' is {'overdue' if kind=='overdue' else 'due soon'} (due {loan.due_date}).")
            if notice: made+=1
    db.commit();return {"notifications_created":made,"channel":"in_app"}
