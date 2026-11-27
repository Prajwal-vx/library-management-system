from datetime import date
import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.database import Base
from app.models import User, Member, Title, Copy, Loan, Reservation, Fine, Payment, AuditLog
from app.services import calculate_fine, issue_copy, return_loan, renew_loan, reserve_title, RuleViolation
from app.security import (create_token, current_user, revoke_token,
                          consume_login_attempt, clear_login_attempts, find_user_by_identifier,
                          hash_password, verify_password)
from fastapi import HTTPException
from app.schemas.api import MemberIn
from app.routes.api import create_member
from app.routes.api import record_fine_payment

@pytest.fixture
def db():
    engine=create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        user=User(name="Librarian",email="l@test",password_hash="x",role="librarian")
        member_user=User(name="Member",email="m@test",password_hash="x",role="member")
        session.add_all([user,member_user]);session.flush()
        member=Member(user_id=member_user.id,member_code="M1",borrow_limit=1)
        title=Title(title="Test",author="Author",category="Test")
        session.add_all([member,title]);session.flush()
        copy=Copy(title_id=title.id,barcode="C1");session.add(copy);session.commit()
        yield session,user,member,copy

def test_fine_is_pure_and_capped():
    due=date(2025,1,1)
    assert calculate_fine(due,due,rate=1.25,cap=10)==0
    assert calculate_fine(due,date(2025,1,4),rate=1.25,cap=10)==3.75
    assert calculate_fine(due,date(2025,2,1),rate=1.25,cap=10)==10

def test_issue_and_return_sync_copy_and_loan(db):
    session,actor,member,copy=db
    loan=issue_copy(session,member,copy,actor,today=date(2025,1,1));session.commit()
    assert copy.status=="issued" and loan.status=="active"
    with pytest.raises(RuleViolation): issue_copy(session,member,copy,actor,today=date(2025,1,1))
    loan.due_date=date(2025,1,2)
    fine=return_loan(session,loan,actor,today=date(2025,1,5));session.commit()
    assert loan.status=="returned" and copy.status=="available" and fine.amount==3

def test_borrow_limit_is_enforced(db):
    session,actor,member,copy=db
    loan=issue_copy(session,member,copy,actor,today=date(2025,1,1));session.commit()
    title=copy.title; other=Copy(title_id=title.id,barcode="C2");session.add(other);session.commit()
    with pytest.raises(RuleViolation,match="borrowing limit"):
        issue_copy(session,member,other,actor,today=date(2025,1,1))

def test_renewal_limits_and_status(db):
    session,actor,member,copy=db
    loan=issue_copy(session,member,copy,actor,today=date(2025,1,1));session.commit()
    renew_loan(session,loan,today=date(2025,1,2));renew_loan(session,loan,today=date(2025,1,2))
    with pytest.raises(RuleViolation,match="Maximum renewals"):
        renew_loan(session,loan,today=date(2025,1,2))

def test_database_rejects_two_active_loans_for_one_copy(db):
    session,actor,member,copy=db
    first=Loan(copy_id=copy.id,member_id=member.id,issued_by=actor.id,
               issue_date=date(2025,1,1),due_date=date(2025,1,15),status="active")
    session.add(first);session.commit()
    second=Loan(copy_id=copy.id,member_id=member.id,issued_by=actor.id,
                issue_date=date(2025,1,1),due_date=date(2025,1,15),status="active")
    session.add(second)
    with pytest.raises(IntegrityError): session.commit()
    session.rollback()

def test_ready_reservation_can_be_checked_out_by_hold_member(db):
    session,actor,member,copy=db
    hold=Reservation(title_id=copy.title_id,member_id=member.id,status="ready",ready_copy_id=copy.id)
    copy.status="reserved";session.add(hold);session.commit()
    loan=issue_copy(session,member,copy,actor,today=date(2025,1,1));session.commit()
    assert loan.status=="active"
    assert copy.status=="issued"
    assert hold.status=="fulfilled"

def test_reservation_assigns_an_available_copy(db):
    session,_,member,copy=db
    hold=reserve_title(session,member,copy.title);session.commit()
    assert hold.status=="ready"
    assert hold.ready_copy_id==copy.id
    assert copy.status=="reserved"

def test_member_cannot_create_duplicate_active_reservations(db):
    session,_,member,copy=db
    reserve_title(session,member,copy.title);session.commit()
    with pytest.raises(RuleViolation,match="active reservation"):
        reserve_title(session,member,copy.title)

def test_logged_out_bearer_token_is_rejected(db):
    session,actor,member,copy=db
    token=create_token(actor)
    assert current_user(token,session).id==actor.id
    revoke_token(token,session)
    with pytest.raises(HTTPException) as error:
        current_user(token,session)
    assert error.value.status_code==401

def test_sign_in_attempts_are_limited_and_reset_after_success():
    key="security-test-client"
    clear_login_attempts(key)
    for _ in range(5):
        assert consume_login_attempt(key) is None
    assert consume_login_attempt(key) is not None
    clear_login_attempts(key)
    assert consume_login_attempt(key) is None

def test_member_id_and_email_identify_same_user(db):
    session,_,member,_=db
    assert find_user_by_identifier(session,"M1").id==member.user_id
    assert find_user_by_identifier(session,"m@test").id==member.user_id

def test_new_password_hashes_use_bcrypt_and_verify():
    encoded=hash_password("a-long-enough-password")
    assert encoded.startswith("$2b$")
    assert verify_password("a-long-enough-password",encoded)
    assert not verify_password("wrong-password",encoded)

def test_duplicate_member_returns_conflict(db):
    session,actor,_,_=db
    data=MemberIn(name="Another Member",email="m@test",password="long-enough-password",
                  member_code="M2",borrow_limit=5)
    with pytest.raises(HTTPException) as error:
        create_member(data,actor,session)
    assert error.value.status_code==409
    assert error.value.detail=="Email or member code is already in use"

def test_fine_payment_is_recorded_and_audited(db):
    session,actor,member,copy=db
    loan=Loan(copy_id=copy.id,member_id=member.id,issued_by=actor.id,
              issue_date=date(2025,1,1),due_date=date(2025,1,15),status="returned")
    session.add(loan);session.flush()
    fine=Fine(loan_id=loan.id,amount=12.5,status="payment_requested")
    session.add(fine);session.commit()

    result=record_fine_payment(fine.id,actor,session)

    payment=session.query(Payment).filter_by(fine_id=fine.id).one()
    event=session.query(AuditLog).filter_by(action="fine.payment_recorded",entity_id=str(fine.id)).one()
    assert result["status"]=="paid"
    assert payment.amount==12.5 and payment.received_by==actor.id
    assert '"payment_id"' in event.details
