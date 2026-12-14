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
    timezone: str | None = Field(default=None, max_length=64)  # e.g. "Asia/Amman", from their phone
    city: str | None = Field(default=None, max_length=40)  # e.g. "Gießen", shown as "6:40 am in Gießen"


class LoginSession(SQLModel, table=True):
    """One row per logged-in browser. The browser holds the token in a cookie;
    the database only keeps a SHA-256 hash of it."""

    token_hash: str = Field(primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    created_at: datetime = timestamp(default_factory=utc_now)
    expires_at: datetime = timestamp()


class Conversation(SQLModel, table=True):
    """A private chat between two people, or a group."""

    id: int | None = Field(default=None, primary_key=True)
    kind: str = Field(max_length=10)  # "direct" or "group"
    title: str | None = Field(default=None, max_length=60)  # groups only
    # "3:7" for a private chat between users 3 and 7, so each pair has exactly one chat
    direct_key: str | None = Field(default=None, unique=True, max_length=40)
    created_by: int = Field(foreign_key="user.id")
    created_at: datetime = timestamp(default_factory=utc_now)


class Member(SQLModel, table=True):
    """Who is in which chat, and how far they have read."""

    conversation_id: int = Field(foreign_key="conversation.id", primary_key=True)
    user_id: int = Field(foreign_key="user.id", primary_key=True, index=True)
    joined_at: datetime = timestamp(default_factory=utc_now)
    last_read_id: int = Field(default=0)  # id of the newest message they have seen


class Message(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    conversation_id: int = Field(foreign_key="conversation.id", index=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    sender: str = Field(max_length=30)  # display name at the time it was sent
    text: str = Field(max_length=2000)
    created_at: datetime = timestamp(default_factory=utc_now)

    def to_public(self) -> dict:
        """The JSON shape the browser receives (same for REST and WebSocket)."""
        return {
            "id": self.id,
            "conversation_id": self.conversation_id,
            "sender_id": self.user_id,
            "sender": self.sender,
            "text": self.text,
            "time": as_utc(self.created_at).isoformat(),
        }
