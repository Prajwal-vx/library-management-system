"""Reset an account password locally without exposing the old password."""
from getpass import getpass

from sqlalchemy import or_, select

from app.database import SessionLocal
from app.models import Member, User
from app.security import hash_password


def main() -> None:
    identifier = input("Account email or member ID: ").strip()
    if not identifier:
        raise SystemExit("Enter an email address or member ID.")

    with SessionLocal() as db:
        matches = db.scalars(
            select(User)
            .outerjoin(Member, Member.user_id == User.id)
            .where(
                or_(
                    User.email == identifier.lower(),
                    Member.member_code == identifier,
                )
            )
            .limit(2)
        ).all()
        if len(matches) > 1:
            raise SystemExit("That identifier matches more than one account. Use the account email instead.")
        user = matches[0] if matches else None
        if not user:
            raise SystemExit("No account matched that email or member ID.")

        print(f"Account found: {user.name} ({user.role})")
        if input("Reset this account's password? Type YES to continue: ").strip() != "YES":
            raise SystemExit("Password reset cancelled.")

        new_password = getpass("New password (12–72 UTF-8 bytes): ")
        confirmation = getpass("Confirm new password: ")
        if new_password != confirmation:
            raise SystemExit("Passwords did not match; no changes were made.")

        try:
            user.password_hash = hash_password(new_password)
        except ValueError as exc:
            raise SystemExit(str(exc)) from exc
        db.commit()
        print("Password updated. Sign in with the new password.")


if __name__ == "__main__":
    main()
