from datetime import date, timedelta
import json
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from app.config import settings
from app.models import (AuditLog, Copy, Fine, Loan, Member, Notification, Reservation, Title,
                        User, LossDamageLog, NotificationPreference)

class RuleViolation(Exception): pass

def record_audit(db: Session, actor: User | None, action: str, entity_type: str,
                 entity_id: int | str, details: dict | None = None) -> AuditLog:
    event = AuditLog(actor_id=actor.id if actor else None, action=action,
                     entity_type=entity_type, entity_id=str(entity_id),
                     details=json.dumps(details or {}, sort_keys=True))
    db.add(event)
    return event

def notify_member(db: Session, member_id: int, kind: str, message: str) -> Notification | None:
    preference = db.scalar(select(NotificationPreference).where(
        NotificationPreference.member_id == member_id,
        NotificationPreference.notification_type == kind))
    if preference and not preference.enabled:
        return None
    notice = Notification(member_id=member_id, type=kind, message=message, delivery_status="stored")
    db.add(notice)
    return notice

def calculate_fine(due_date: date, returned_on: date, rate: float | None = None, cap: float | None = None) -> float:
    days = max(0, (returned_on - due_date).days)
    return round(min(days * (settings.fine_rate_per_day if rate is None else rate),
                     settings.fine_cap if cap is None else cap), 2)

def reserve_title(db: Session, member: Member, title: Title) -> Reservation:
    """Create a member's reservation and assign an available copy atomically."""
    if member.membership_status != "active":
        raise RuleViolation("Membership is not active")
    existing = db.scalar(select(Reservation.id).where(
        Reservation.title_id == title.id,
        Reservation.member_id == member.id,
        Reservation.status.in_(["pending", "ready"]),
    ))
    if existing:
        raise RuleViolation("You already have an active reservation")
    hold = Reservation(title_id=title.id, member_id=member.id)
    db.add(hold)
    db.flush()
    available = db.scalar(select(Copy).where(
        Copy.title_id == title.id, Copy.status == "available"
    ).order_by(Copy.id).with_for_update())
    if available:
        hold.status = "ready"
        hold.ready_copy_id = available.id
        available.status = "reserved"
        notify_member(db, member.id, "reservation_ready",
                      f"A copy of '{title.title}' is ready for pickup. Barcode: {available.barcode}.")
    return hold

def issue_copy(db: Session, member: Member, copy: Copy, actor: User,
               today: date | None = None, source: str = "staff") -> Loan:
    today = today or date.today()
    # Lock the copy row where the database supports row-level locking.
    copy = db.scalar(select(Copy).where(Copy.id == copy.id).with_for_update())
    db.refresh(member)
    if member.membership_status != "active": raise RuleViolation("Membership is not active")
    active = db.scalar(select(func.count()).select_from(Loan).where(Loan.member_id == member.id, Loan.status == "active"))
    if active >= member.borrow_limit: raise RuleViolation("Member has reached their borrowing limit")
    ready_hold = db.scalar(select(Reservation).where(Reservation.title_id == copy.title_id,
        Reservation.member_id == member.id, Reservation.ready_copy_id == copy.id,
        Reservation.status == "ready"))
    if copy.status == "reserved":
        if not ready_hold: raise RuleViolation("Copy is reserved for another member")
    elif copy.status != "available":
        raise RuleViolation("Copy is not available")
    reservation = db.scalar(select(Reservation).where(Reservation.title_id == copy.title_id,
        Reservation.member_id == member.id, Reservation.status == "pending").order_by(Reservation.reserved_at))
    waiting = db.scalar(select(Reservation).where(Reservation.title_id == copy.title_id,
        Reservation.status == "pending").order_by(Reservation.reserved_at))
    if not ready_hold and waiting and (not reservation or waiting.id != reservation.id): raise RuleViolation("This title is reserved for another member")
    copy.status = "issued"
    loan = Loan(copy_id=copy.id, member_id=member.id, issued_by=actor.id, issue_date=today,
                due_date=today + timedelta(days=settings.loan_days))
    if ready_hold: ready_hold.status = "fulfilled"
    elif reservation: reservation.status = "fulfilled"
    db.add(loan); db.flush()
    record_audit(db, actor, "loan.issued", "loan", loan.id,
                 {"member_id": member.id, "copy_id": copy.id, "due_date": str(loan.due_date),
                  "source": source})
    return loan

def return_loan(db: Session, loan: Loan, actor: User, condition: str = "ok",
                today: date | None = None, source: str = "staff") -> Fine | None:
    today = today or date.today()
    if loan.status != "active": raise RuleViolation("Loan is already closed")
    if condition not in {"ok", "damaged", "lost"}: raise RuleViolation("Condition must be ok, damaged, or lost")
    loan = db.scalar(select(Loan).where(Loan.id == loan.id).with_for_update())
    loan.status = "returned"; loan.return_date = today
    copy = db.get(Copy, loan.copy_id); copy.status = "available" if condition == "ok" else condition
    fine = None
    amount = calculate_fine(loan.due_date, today)
    if amount:
        fine = Fine(loan_id=loan.id, amount=amount, reason="overdue"); db.add(fine)
    if condition != "ok":
        db.add(LossDamageLog(copy_id=copy.id, reported_by=actor.id, type=condition,
            notes="Recorded during return", replacement_cost=copy.replacement_cost))
        if condition == "lost" and copy.replacement_cost > 0:
            db.add(Fine(loan_id=loan.id, amount=copy.replacement_cost, reason="lost"))
    pending = db.scalar(select(Reservation).where(Reservation.title_id == copy.title_id,
        Reservation.status == "pending").order_by(Reservation.reserved_at))
    if pending and condition == "ok":
        pending.status = "ready"; pending.ready_copy_id = copy.id; copy.status = "reserved"
        notify_member(db, pending.member_id, "reservation_ready",
                      f"A copy of '{copy.title.title}' is ready for pickup.")
    db.flush()
    record_audit(db, actor, "loan.returned", "loan", loan.id,
                 {"condition": condition, "fine_amount": fine.amount if fine else 0,
                  "source": source})
    return fine

def renew_loan(db: Session, loan: Loan, today: date | None = None) -> Loan:
    if loan.status != "active": raise RuleViolation("Only active loans can be renewed")
    if loan.due_date < (today or date.today()): raise RuleViolation("Overdue loans cannot be renewed")
    if loan.renewals >= 2: raise RuleViolation("Maximum renewals reached")
    loan = db.scalar(select(Loan).where(Loan.id == loan.id).with_for_update())
    if db.scalar(select(Reservation.id).where(Reservation.title_id == loan.copy.title_id, Reservation.status == "pending")):
        raise RuleViolation("A reservation is waiting for this title")
    loan.due_date += timedelta(days=settings.loan_days); loan.renewals += 1; db.flush(); return loan
