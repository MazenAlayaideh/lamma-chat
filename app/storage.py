"""Photos and voice notes: checking files, the 24-hour cleanup, and the 1 GB guard.

Neon's free database holds 1 GB. Photos and voice notes are deleted 24 hours after
they're sent, so they never pile up. Text is kept forever, unless the database ever
gets close to full; then the oldest text messages are removed first.
"""
import threading
import time

from sqlalchemy import delete
from sqlmodel import Session, col, func, select

from .models import MediaFile, Message, utc_now

LIMITS = {"photo": 2 * 1024 * 1024, "voice": 6 * 1024 * 1024}  # bytes per file
MAX_VOICE_MS = 5 * 60 * 1000 + 5000  # 5 minutes (+ a little slack)
MEDIA_CAP = 300 * 1024 * 1024  # all photos + voice notes from the last 24 hours together
PRUNE_AT = 800 * 1024 * 1024  # start removing the oldest text here...
PRUNE_TO = 750 * 1024 * 1024  # ...until we're back under this
ROW_OVERHEAD = 120  # rough bytes per message besides its text (other columns, indexes)
CLEAN_EVERY = 10 * 60  # seconds

_last_clean = 0.0
_lock = threading.Lock()


class Full(Exception):
    """No room for more photos or voice notes right now."""


def sniff(data: bytes) -> str | None:
    """What kind of file is this really? Decided from its first bytes, not from what
    the browser claims, so nobody can upload a web page pretending to be a photo."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:8] == b"ftyp":
        return "audio/mp4"  # AAC voice notes (iPhone, newer Chrome)
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "audio/webm"  # Opus voice notes (Chrome, Firefox)
    if data[:4] == b"OggS":
        return "audio/ogg"
    return None


def media_bytes(db: Session) -> int:
    return int(db.exec(select(func.coalesce(func.sum(func.length(MediaFile.data)), 0))).one())


def text_bytes(db: Session) -> int:
    """A cautious estimate: Arabic letters take 2 bytes each."""
    chars, rows = db.exec(select(func.coalesce(func.sum(func.length(Message.text)), 0), func.count(Message.id))).one()
    return int(chars) * 2 + int(rows) * ROW_OVERHEAD


def has_room(db: Session, size: int) -> bool:
    return media_bytes(db) + size <= MEDIA_CAP


def delete_expired(db: Session) -> int:
    """Delete the files of photos and voice notes older than 24 hours. The messages stay."""
    expired = select(Message.id).where(Message.kind != "text", col(Message.expires_at) <= utc_now())
    result = db.exec(delete(MediaFile).where(col(MediaFile.message_id).in_(expired)))
    db.commit()
    return result.rowcount or 0


def prune_old_text(db: Session, prune_at: int = PRUNE_AT, prune_to: int = PRUNE_TO) -> int:
    """If the database is getting full, delete the oldest text messages. Returns how many."""
    used = text_bytes(db) + media_bytes(db)
    if used <= prune_at:
        return 0
    to_free, freed, cutoff = used - prune_to, 0, None
    oldest = db.exec(
        select(Message.id, func.length(Message.text)).where(Message.kind == "text").order_by(col(Message.id)).limit(50000)
    ).all()
    for message_id, length in oldest:
        freed += (length or 0) * 2 + ROW_OVERHEAD
        cutoff = message_id
        if freed >= to_free:
            break
    if cutoff is None:
        return 0
    result = db.exec(delete(Message).where(Message.kind == "text", col(Message.id) <= cutoff))
    db.commit()
    return result.rowcount or 0


def maybe_clean(db: Session, force: bool = False) -> None:
    """Runs only while people are using Lamma, at most every 10 minutes. A timer that
    woke the database all day would keep Neon from sleeping and use up its free hours."""
    global _last_clean
    with _lock:
        now = time.monotonic()
        if not force and now - _last_clean < CLEAN_EVERY:
            return
        _last_clean = now
    delete_expired(db)
    prune_old_text(db)
