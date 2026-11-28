from datetime import date, datetime
from pathlib import Path
import os
import secrets
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pwdlib import PasswordHash
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, String, Text, UniqueConstraint, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from starlette.middleware.sessions import SessionMiddleware

_session_secret = os.getenv("LMS_SECRET_KEY", "local-only-change-this-secret")
_production = os.getenv("NODE_ENV", "").lower() == "production"
if _production and (not os.getenv("LMS_SECRET_KEY") or len(_session_secret) < 32):
    raise RuntimeError("Production requires LMS_SECRET_KEY to be explicitly set to at least 32 characters.")

ROOT = Path(__file__).resolve().parents[1]
UPLOADS = ROOT / "private_uploads"
UPLOADS.mkdir(exist_ok=True)
engine = create_engine(f"sqlite:///{ROOT / 'lms.db'}", connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(engine, expire_on_commit=False)
passwords = PasswordHash.recommended()
templates = Jinja2Templates(directory=str(ROOT / "templates"))

class Base(DeclarativeBase): pass

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)

class Course(Base):
    __tablename__ = "courses"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(150))
    code: Mapped[str] = mapped_column(String(40), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    teacher_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

class Enrollment(Base):
    __tablename__ = "enrollments"
    __table_args__ = (UniqueConstraint("course_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"))
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"))

class Assignment(Base):
    __tablename__ = "assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    title: Mapped[str] = mapped_column(String(180))
    instructions: Mapped[str] = mapped_column(Text)
    due_date: Mapped[date] = mapped_column(Date)
    total_marks: Mapped[float] = mapped_column(Float, default=100)
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Submission(Base):
    __tablename__ = "submissions"
    __table_args__ = (UniqueConstraint("assignment_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assignments.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    stored_name: Mapped[str] = mapped_column(String(255))
    original_name: Mapped[str] = mapped_column(String(255))
    submitted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    grade: Mapped[float | None] = mapped_column(Float, nullable=True)
    feedback: Mapped[str] = mapped_column(Text, default="")

class Notice(Base):
    __tablename__ = "notices"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    message: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    read: Mapped[bool] = mapped_column(Boolean, default=False)

Base.metadata.create_all(engine)
app = FastAPI(title="Learnwell LMS")
app.add_middleware(SessionMiddleware, secret_key=_session_secret, session_cookie="learnwell_session", same_site="lax", https_only=_production)
app.mount("/static", StaticFiles(directory=str(ROOT / "static")), name="static")

@app.middleware("http")
async def same_origin_forms(request: Request, call_next):
    if request.method in {"POST", "PUT", "PATCH", "DELETE"} and request.cookies.get("learnwell_session"):
        source = request.headers.get("origin") or request.headers.get("referer")
        try:
            parsed = urlsplit(source) if source else None
            same_origin = bool(parsed and (parsed.scheme, parsed.netloc) == (request.url.scheme, request.url.netloc))
        except ValueError:
            same_origin = False
        if not same_origin:
            return HTMLResponse("Same-origin form submission required.", status_code=403)
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

def db_session():
    with SessionLocal() as db: yield db

def current_user(request: Request, db: Session = Depends(db_session)) -> User:
    uid = request.session.get("user_id")
    user = db.get(User, uid) if uid else None
    if not user or not user.active:
        raise HTTPException(303, headers={"Location": "/login"})
    return user

def allow(*roles):
    def check(user: User = Depends(current_user)):
        if user.role not in roles: raise HTTPException(403, "You do not have access to this page.")
        return user
    return check

def page(request, user, db, **extra):
    notices = db.scalars(select(Notice).where(Notice.user_id == user.id).order_by(Notice.created_at.desc()).limit(5)).all()
    return templates.TemplateResponse(request=request, name="page.html", context={"user":user,"notices":notices,**extra})

@app.get("/", response_class=HTMLResponse)
def home(request: Request, user: User = Depends(current_user), db: Session = Depends(db_session)):
    courses = db.scalars(select(Course).order_by(Course.name)).all()
    if user.role == "student":
        ids = select(Enrollment.course_id).where(Enrollment.student_id == user.id)
        courses = db.scalars(select(Course).where(Course.id.in_(ids))).all()
    elif user.role == "teacher": courses = [c for c in courses if c.teacher_id == user.id]
    assignments = db.scalars(select(Assignment).where(Assignment.published.is_(True)).order_by(Assignment.due_date)).all()
    if user.role == "student":
        course_ids = {c.id for c in courses}; assignments = [a for a in assignments if a.course_id in course_ids]
    if user.role == "teacher": assignments = [a for a in assignments if any(c.id == a.course_id for c in courses)]
    all_courses=db.scalars(select(Course)).all()
    own_submissions=db.scalars(select(Submission).where(Submission.student_id==user.id)).all() if user.role=="student" else []
    submissions=db.scalars(select(Submission).order_by(Submission.submitted_at.desc())).all() if user.role in ("teacher","admin") else []
    if user.role=="teacher":
        allowed_course_ids={c.id for c in courses}; submissions=[s for s in submissions if (db.get(Assignment,s.assignment_id) and db.get(Assignment,s.assignment_id).course_id in allowed_course_ids)]
    return page(request,user,db,courses=courses,all_courses=all_courses,assignments=assignments,users=db.scalars(select(User).order_by(User.name)).all() if user.role=="admin" else [], submissions=submissions, own_submissions={s.assignment_id:s for s in own_submissions}, user_by_id={u.id:u for u in db.scalars(select(User)).all()}, assignment_by_id={a.id:a for a in db.scalars(select(Assignment)).all()}, course_by_id={c.id:c for c in all_courses})

@app.get("/login", response_class=HTMLResponse)
def login_form(request: Request): return templates.TemplateResponse(request=request,name="login.html",context={"error":None})

@app.post("/login")
def login(request: Request, email: str=Form(), password: str=Form(), db: Session=Depends(db_session)):
    user=db.scalar(select(User).where(User.email==email.strip().lower()))
    if not user or not user.active or not passwords.verify(password,user.password_hash):
        return templates.TemplateResponse(request=request,name="login.html",context={"error":"Email or password was not recognized."},status_code=401)
    request.session.clear(); request.session["user_id"]=user.id
    return RedirectResponse("/",status_code=303)

@app.post("/logout")
def logout(request: Request): request.session.clear(); return RedirectResponse("/login",status_code=303)

@app.post("/admin/users")
def create_user(name: str=Form(), email: str=Form(), password: str=Form(), role: str=Form(), admin: User=Depends(allow("admin")), db: Session=Depends(db_session)):
    if role not in {"student","teacher","admin"} or len(password)<12: raise HTTPException(400,"Choose a valid role and password of at least 12 characters.")
    email=email.strip().lower()
    if db.scalar(select(User).where(User.email==email)): raise HTTPException(400,"That email is already registered.")
    db.add(User(name=name.strip(),email=email,password_hash=passwords.hash(password),role=role)); db.commit(); return RedirectResponse("/",303)

@app.post("/admin/courses")
def create_course(name: str=Form(), code: str=Form(), description: str=Form(""), teacher_id: int|None=Form(None), admin: User=Depends(allow("admin")), db: Session=Depends(db_session)):
    if teacher_id and (not db.get(User,teacher_id) or db.get(User,teacher_id).role!="teacher"): raise HTTPException(400,"Select a teacher account.")
    db.add(Course(name=name.strip(),code=code.strip().upper(),description=description,teacher_id=teacher_id)); db.commit(); return RedirectResponse("/",303)

@app.post("/admin/enroll")
def enroll(course_id: int=Form(),student_id: int=Form(),admin: User=Depends(allow("admin")),db: Session=Depends(db_session)):
    student=db.get(User,student_id); course=db.get(Course,course_id)
    if not student or student.role!="student" or not course: raise HTTPException(400,"Choose a valid student and course.")
    if not db.scalar(select(Enrollment).where(Enrollment.course_id==course_id,Enrollment.student_id==student_id)):
        db.add(Enrollment(course_id=course_id,student_id=student_id)); db.commit()
    return RedirectResponse("/",303)

@app.post("/teacher/assignments")
def create_assignment(course_id:int=Form(),title:str=Form(),instructions:str=Form(),due_date:date=Form(),total_marks:float=Form(100),action:str=Form("publish"),teacher:User=Depends(allow("teacher")),db:Session=Depends(db_session)):
    course=db.get(Course,course_id)
    if not course or course.teacher_id!=teacher.id: raise HTTPException(403,"That course is not assigned to you.")
    if total_marks<=0: raise HTTPException(400,"Marks must be greater than zero.")
    assignment=Assignment(course_id=course_id,title=title.strip(),instructions=instructions.strip(),due_date=due_date,total_marks=total_marks,published=action=="publish")
    db.add(assignment); db.flush()
    if assignment.published:
        for enrollment in db.scalars(select(Enrollment).where(Enrollment.course_id==course_id)):
            db.add(Notice(user_id=enrollment.student_id,message=f"New assignment: {assignment.title}"))
    db.commit(); return RedirectResponse("/",303)

@app.post("/student/submit/{assignment_id}")
async def submit(assignment_id:int,file:UploadFile=File(),student:User=Depends(allow("student")),db:Session=Depends(db_session)):
    assignment=db.get(Assignment,assignment_id)
    enrolled=db.scalar(select(Enrollment).where(Enrollment.course_id==assignment.course_id,Enrollment.student_id==student.id)) if assignment else None
    if not assignment or not assignment.published or not enrolled: raise HTTPException(404,"Assignment is unavailable.")
    original=Path(file.filename or "submission").name
    suffix=Path(original).suffix.lower()
    if suffix not in {".pdf",".doc",".docx",".txt",".png",".jpg",".jpeg",".zip"}: raise HTTPException(400,"Upload PDF, Word, text, image, or ZIP files.")
    content=await file.read(10*1024*1024+1)
    if not content or len(content)>10*1024*1024: raise HTTPException(400,"Files must be between 1 byte and 10 MB.")
    record=db.scalar(select(Submission).where(Submission.assignment_id==assignment_id,Submission.student_id==student.id))
    stored=secrets.token_hex(20)+suffix; (UPLOADS/stored).write_bytes(content)
    if record:
        old=UPLOADS/record.stored_name
        if old.exists(): old.unlink()
        record.stored_name=stored;record.original_name=original;record.submitted_at=datetime.utcnow();record.grade=None;record.feedback=""
    else: db.add(Submission(assignment_id=assignment_id,student_id=student.id,stored_name=stored,original_name=original))
    course=db.get(Course,assignment.course_id)
    if course and course.teacher_id: db.add(Notice(user_id=course.teacher_id,message=f"New submission for {assignment.title}"))
    db.commit(); return RedirectResponse("/",303)

@app.post("/teacher/grade/{submission_id}")
def grade(submission_id:int,grade:float=Form(),feedback:str=Form(""),teacher:User=Depends(allow("teacher")),db:Session=Depends(db_session)):
    record=db.get(Submission,submission_id); assignment=db.get(Assignment,record.assignment_id) if record else None; course=db.get(Course,assignment.course_id) if assignment else None
    if not record or not course or course.teacher_id!=teacher.id: raise HTTPException(404,"Submission not found.")
    if grade<0 or grade>assignment.total_marks: raise HTTPException(400,"Grade must be within the assignment mark range.")
    record.grade=grade;record.feedback=feedback.strip();db.add(Notice(user_id=record.student_id,message=f"Feedback released for {assignment.title}"));db.commit();return RedirectResponse("/",303)

@app.get("/files/{submission_id}")
def get_submission(submission_id:int,user:User=Depends(current_user),db:Session=Depends(db_session)):
    record=db.get(Submission,submission_id)
    if not record: raise HTTPException(404,"File not found.")
    assignment=db.get(Assignment,record.assignment_id);course=db.get(Course,assignment.course_id)
    if user.role=="student" and record.student_id!=user.id: raise HTTPException(403,"Private submission.")
    if user.role!="student" and (user.role!="teacher" or course.teacher_id!=user.id): raise HTTPException(403,"Private submission.")
    path=UPLOADS/record.stored_name
    if not path.is_file(): raise HTTPException(404,"File is missing.")
    return FileResponse(path,filename=record.original_name)

@app.get("/health")
def health(): return {"status":"ok"}
