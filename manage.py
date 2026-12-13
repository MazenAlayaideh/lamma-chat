"""
Manage Lamma accounts. There's no sign-up page on purpose: only you create accounts.

  python manage.py add-user mama "Mama"
  python manage.py add-user mazen "Mazen" --password "my-own-password"
  python manage.py reset-password mama
  python manage.py list-users
"""
import argparse
import sys

from sqlmodel import Session, select

from app import auth
from app.database import create_tables, engine
from app.models import User


def add_user(username: str, display_name: str, password: str | None) -> None:
    password = password or auth.generate_password()
    with Session(engine) as db:
        user = auth.create_user(db, username, display_name, password)
        print(f"Created {user.display_name}")
        print(f"  username: {user.username}")
        print(f"  password: {password}")
        print("Send these to them privately. The password can't be shown again.")


def reset_password(username: str, password: str | None) -> None:
    password = password or auth.generate_password()
    with Session(engine) as db:
        user = db.exec(select(User).where(User.username == auth.normalize_username(username))).first()
        if user is None:
            raise ValueError(f"No user called '{username}'.")
        auth.set_password(db, user, password)
        print(f"New password for {user.display_name} ({user.username}): {password}")
        print("They have been logged out everywhere and need to log in again.")


def list_users() -> None:
    with Session(engine) as db:
        users = db.exec(select(User).order_by(User.id)).all()
    if not users:
        print("No users yet. Add one with: python manage.py add-user <username> <name>")
    for u in users:
        print(f"{u.id:>3}  {u.username:<20} {u.display_name}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Manage Lamma accounts.")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("add-user", help="create an account")
    p.add_argument("username", help="what they type to log in, e.g. mama")
    p.add_argument("display_name", nargs="?", default="", help='name shown in chat, e.g. "Mama"')
    p.add_argument("--password", help="leave out to get an easy auto-made password")

    p = sub.add_parser("reset-password", help="give someone a new password")
    p.add_argument("username")
    p.add_argument("--password", help="leave out to get an easy auto-made password")

    sub.add_parser("list-users", help="show all accounts")

    args = parser.parse_args()
    create_tables()
    try:
        if args.command == "add-user":
            add_user(args.username, args.display_name, args.password)
        elif args.command == "reset-password":
            reset_password(args.username, args.password)
        else:
            list_users()
    except ValueError as err:
        print(f"Error: {err}")
        sys.exit(1)


if __name__ == "__main__":
    main()
