"""Database tables."""
from datetime import datetime, timezone

from sqlalchemy import DateTime
from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(dt: datetime) -> datetime:
    """SQLite forgets the timezone. Everything is stored in UTC, so put it back."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def timestamp(**kwargs):
    """A date+time column that keeps the timezone (PostgreSQL: timestamptz)."""
    return Field(sa_type=DateTime(timezone=True), **kwargs)


class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    username: str = Field(unique=True, index=True, max_length=30)  # for logging in, lowercase
    display_name: str = Field(max_length=30)  # shown in the chat, e.g. "Mama"
    password_hash: str  # Argon2 hash - the real password is never stored
    created_at: datetime = timestamp(default_factory=utc_now)


class LoginSession(SQLModel, table=True):
    """One row per logged-in browser. The browser holds the token in a cookie;
    the database only keeps a SHA-256 hash of it."""

    token_hash: str = Field(primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    created_at: datetime = timestamp(default_factory=utc_now)
    expires_at: datetime = timestamp()


class Message(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    sender: str = Field(max_length=30)  # display name at the time it was sent
    text: str = Field(max_length=2000)
    created_at: datetime = timestamp(default_factory=utc_now)

    def to_public(self) -> dict:
        """The JSON shape the browser receives (same for REST and WebSocket)."""
        return {
            "type": "chat",
            "id": self.id,
            "sender_id": self.user_id,
            "sender": self.sender,
            "text": self.text,
            "time": as_utc(self.created_at).isoformat(),
        }
