"""Database tables."""
from datetime import datetime, timezone

from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Message(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    sender: str = Field(max_length=30)
    text: str = Field(max_length=2000)
    created_at: datetime = Field(default_factory=utc_now)

    def to_public(self) -> dict:
        """The JSON shape the browser receives (same for REST and WebSocket)."""
        created = self.created_at
        if created.tzinfo is None:  # SQLite forgets the timezone; we always store UTC
            created = created.replace(tzinfo=timezone.utc)
        return {
            "type": "chat",
            "id": self.id,
            "sender": self.sender,
            "text": self.text,
            "time": created.isoformat(),
        }
