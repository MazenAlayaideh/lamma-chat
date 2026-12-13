"""Accounts, passwords and login sessions."""
import hashlib
import os
import re
import secrets
import threading
import time
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from sqlmodel import Session, col, delete, select

from .models import LoginSession, User, as_utc, utc_now
from .wordlist import WORDS

SESSION_COOKIE = "lamma_session"
SESSION_DAYS = 30
# Set COOKIE_SECURE=true when the site runs on HTTPS (step 5), so the cookie is
# never sent over plain HTTP.
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

USERNAME_RULE = re.compile(r"^[a-z0-9._-]{2,30}$")
MIN_PASSWORD_LENGTH = 8

_hasher = PasswordHasher()  # Argon2id with safe default settings


# ---------- Passwords ----------

def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


# Used when the username doesn't exist, so a wrong username takes as long as a
# wrong password. Otherwise an attacker could time responses to find real usernames.
_DUMMY_HASH = hash_password("this-is-not-a-real-password")


def generate_password() -> str:
    """Easy to type on a phone, hard to guess: e.g. 'olive-tiger-4821'."""
    word1, word2 = secrets.choice(WORDS), secrets.choice(WORDS)
    return f"{word1}-{word2}-{secrets.randbelow(10_000):04d}"


# ---------- Accounts ----------

def normalize_username(username: str) -> str:
    return username.strip().lower()


def create_user(db: Session, username: str, display_name: str, password: str) -> User:
    username = normalize_username(username)
    if not USERNAME_RULE.match(username):
        raise ValueError("Username: 2-30 characters, only a-z, 0-9, dot, dash, underscore.")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    if db.exec(select(User).where(User.username == username)).first():
        raise ValueError(f"Username '{username}' is already taken.")
    display_name = display_name.strip()[:30] or username.capitalize()

    user = User(username=username, display_name=display_name, password_hash=hash_password(password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate(db: Session, username: str, password: str) -> User | None:
    user = db.exec(select(User).where(User.username == normalize_username(username))).first()
    password_ok = verify_password(user.password_hash if user else _DUMMY_HASH, password)
    return user if (user and password_ok) else None


def set_password(db: Session, user: User, password: str) -> None:
    """Change a password and log that person out everywhere."""
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    user.password_hash = hash_password(password)
    db.add(user)
    db.exec(delete(LoginSession).where(col(LoginSession.user_id) == user.id))
    db.commit()


# ---------- Login sessions ----------

def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, user: User) -> str:
    """Creates a session and returns the secret token that goes in the cookie."""
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(
        token_hash=_hash_token(token),
        user_id=user.id,
        expires_at=utc_now() + timedelta(days=SESSION_DAYS),
    ))
    db.commit()
    return token


def user_from_token(db: Session, token: str | None) -> User | None:
    if not token:
        return None
    session = db.get(LoginSession, _hash_token(token))
    if session is None:
        return None
    if as_utc(session.expires_at) < utc_now():
        db.delete(session)
        db.commit()
        return None
    return db.get(User, session.user_id)


def end_session(db: Session, token: str | None) -> None:
    if token:
        session = db.get(LoginSession, _hash_token(token))
        if session:
            db.delete(session)
            db.commit()


# ---------- Brute-force protection ----------

class LoginLimiter:
    """After 5 wrong passwords for a username, block it for 15 minutes."""

    def __init__(self, max_failures: int = 5, window_seconds: int = 15 * 60) -> None:
        self.max_failures = max_failures
        self.window = window_seconds
        self.failures: dict[str, list[float]] = {}
        self._lock = threading.Lock()  # login requests run in parallel threads

    def _recent(self, key: str) -> list[float]:
        now = time.monotonic()
        recent = [t for t in self.failures.get(key, []) if now - t < self.window]
        if recent:
            self.failures[key] = recent
        else:
            self.failures.pop(key, None)
        return recent

    def is_blocked(self, key: str) -> bool:
        with self._lock:
            return len(self._recent(key)) >= self.max_failures

    def record_failure(self, key: str) -> None:
        with self._lock:
            if len(self.failures) > 10_000:  # don't let bots fill up memory
                for k in list(self.failures):
                    self._recent(k)
            self.failures.setdefault(key, []).append(time.monotonic())

    def reset(self, key: str) -> None:
        with self._lock:
            self.failures.pop(key, None)


login_limiter = LoginLimiter()
