"""Private chats and groups: who is in what, messages, and how far people have read."""
from datetime import timedelta

from sqlmodel import Session, col, func, select

from .models import Conversation, MediaFile, Member, Message, User, utc_now

MEDIA_LIFETIME = timedelta(hours=24)

MAX_TITLE = 60


class NotAllowed(Exception):
    """The user isn't in that chat (or it doesn't exist)."""


def _direct_key(a: int, b: int) -> str:
    return f"{min(a, b)}:{max(a, b)}"


def member_ids(db: Session, conversation_id: int) -> list[int]:
    return list(db.exec(select(Member.user_id).where(Member.conversation_id == conversation_id)).all())


def require_member(db: Session, conversation_id: int, user_id: int) -> Member:
    m = db.get(Member, (conversation_id, user_id))
    if m is None:
        raise NotAllowed()
    return m


def _users(db: Session, ids: list[int]) -> list[User]:
    if not ids:
        return []
    return list(db.exec(select(User).where(col(User.id).in_(ids)).order_by(User.id)).all())


def _check_users_exist(db: Session, ids: set[int]) -> None:
    found = set(db.exec(select(User.id).where(col(User.id).in_(ids))).all()) if ids else set()
    if found != ids:
        raise ValueError("Some of those people don't exist.")


# ---------- Creating and changing chats ----------

def open_direct(db: Session, me: User, other_id: int) -> Conversation:
    """The private chat between two people. Created the first time, reused after that."""
    if other_id == me.id:
        raise ValueError("You can't start a private chat with yourself.")
    _check_users_exist(db, {other_id})
    key = _direct_key(me.id, other_id)
    existing = db.exec(select(Conversation).where(Conversation.direct_key == key)).first()
    if existing:
        return existing
    conv = Conversation(kind="direct", direct_key=key, created_by=me.id)
    db.add(conv)
    db.flush()
    db.add(Member(conversation_id=conv.id, user_id=me.id))
    db.add(Member(conversation_id=conv.id, user_id=other_id))
    db.commit()
    db.refresh(conv)
    return conv


def create_group(db: Session, me: User, title: str, other_ids: list[int]) -> Conversation:
    title = title.strip()[:MAX_TITLE]
    if not title:
        raise ValueError("Give the group a name.")
    people = set(other_ids) - {me.id}
    if not people:
        raise ValueError("Add at least one other person.")
    _check_users_exist(db, people)
    conv = Conversation(kind="group", title=title, created_by=me.id)
    db.add(conv)
    db.flush()
    for uid in people | {me.id}:
        db.add(Member(conversation_id=conv.id, user_id=uid))
    db.commit()
    db.refresh(conv)
    return conv


def _group(db: Session, conversation_id: int, me: User) -> Conversation:
    require_member(db, conversation_id, me.id)
    conv = db.get(Conversation, conversation_id)
    if conv.kind != "group":
        raise ValueError("Only groups can be renamed or changed.")
    return conv


def rename_group(db: Session, conversation_id: int, me: User, title: str) -> Conversation:
    conv = _group(db, conversation_id, me)
    title = title.strip()[:MAX_TITLE]
    if not title:
        raise ValueError("Give the group a name.")
    conv.title = title
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def add_members(db: Session, conversation_id: int, me: User, user_ids: list[int]) -> Conversation:
    conv = _group(db, conversation_id, me)
    new = set(user_ids) - set(member_ids(db, conversation_id))
    _check_users_exist(db, new)
    newest = db.exec(select(func.max(Message.id)).where(Message.conversation_id == conversation_id)).one() or 0
    for uid in new:
        db.add(Member(conversation_id=conversation_id, user_id=uid, last_read_id=newest))
    db.commit()
    return conv


def leave_group(db: Session, conversation_id: int, me: User) -> None:
    _group(db, conversation_id, me)
    db.delete(db.get(Member, (conversation_id, me.id)))
    db.commit()


# ---------- Messages ----------

def _save(db: Session, member: Member, msg: Message, data: bytes | None = None) -> Message:
    db.add(msg)
    db.flush()  # gives the message its id
    if data is not None:
        db.add(MediaFile(message_id=msg.id, data=data))
    member.last_read_id = msg.id  # you've obviously seen your own message
    db.add(member)
    db.commit()
    db.refresh(msg)
    return msg


def save_message(db: Session, conversation_id: int, me: User, text: str) -> Message:
    member = require_member(db, conversation_id, me.id)
    return _save(db, member, Message(conversation_id=conversation_id, user_id=me.id, sender=me.display_name, text=text))


def save_media(db: Session, conversation_id: int, me: User, kind: str, media_type: str, data: bytes,
               width: int | None = None, height: int | None = None,
               duration_ms: int | None = None, waveform: str | None = None) -> Message:
    """A photo or voice note. It disappears 24 hours after sending."""
    member = require_member(db, conversation_id, me.id)
    msg = Message(
        conversation_id=conversation_id, user_id=me.id, sender=me.display_name, text="", kind=kind,
        media_type=media_type, media_size=len(data), width=width, height=height,
        duration_ms=duration_ms, waveform=waveform, expires_at=utc_now() + MEDIA_LIFETIME,
    )
    return _save(db, member, msg, data)


def get_media(db: Session, message_id: int, me: User) -> tuple[Message, MediaFile | None]:
    """A photo or voice note, if you're in its chat. The file is None once it has expired."""
    msg = db.get(Message, message_id)
    if msg is None or msg.kind == "text":
        raise NotAllowed()
    require_member(db, msg.conversation_id, me.id)
    if msg.to_public()["media"]["expired"]:
        return msg, None
    return msg, db.get(MediaFile, message_id)


def get_messages(db: Session, conversation_id: int, me: User, after_id: int | None = None,
                 before_id: int | None = None, limit: int = 50) -> list[Message]:
    """Newest `limit` messages, or the ones after/before a given id (oldest first)."""
    require_member(db, conversation_id, me.id)
    q = select(Message).where(Message.conversation_id == conversation_id)
    if after_id is not None:
        return list(db.exec(q.where(col(Message.id) > after_id).order_by(col(Message.id)).limit(limit)).all())
    if before_id is not None:
        q = q.where(col(Message.id) < before_id)
    return list(reversed(db.exec(q.order_by(col(Message.id).desc()).limit(limit)).all()))


def mark_read(db: Session, conversation_id: int, me: User, message_id: int) -> int:
    """Remember the newest message this person has seen. Returns the stored value."""
    member = require_member(db, conversation_id, me.id)
    newest = db.exec(select(func.max(Message.id)).where(Message.conversation_id == conversation_id)).one() or 0
    value = max(member.last_read_id, min(message_id, newest))
    if value != member.last_read_id:
        member.last_read_id = value
        db.add(member)
        db.commit()
    return value


# ---------- What the chat list shows ----------

def describe(db: Session, conv: Conversation, me: User) -> dict:
    members = db.exec(select(Member).where(Member.conversation_id == conv.id)).all()
    users = {u.id: u for u in _users(db, [m.user_id for m in members])}
    mine = next(m for m in members if m.user_id == me.id)
    last = db.exec(select(Message).where(Message.conversation_id == conv.id).order_by(col(Message.id).desc()).limit(1)).first()
    unread = db.exec(
        select(func.count()).select_from(Message).where(
            Message.conversation_id == conv.id, col(Message.id) > mine.last_read_id, Message.user_id != me.id)
    ).one()
    other = None
    if conv.kind == "direct":
        o = next((users[m.user_id] for m in members if m.user_id != me.id), None)
        if o:
            other = {"id": o.id, "display_name": o.display_name, "timezone": o.timezone, "city": o.city}
    return {
        "id": conv.id,
        "kind": conv.kind,
        "title": conv.title if conv.kind == "group" else (other["display_name"] if other else ""),
        "other": other,
        "members": [{"id": u.id, "display_name": u.display_name} for u in users.values()],
        "last_message": last.to_public() if last else None,
        "unread": unread,
        "last_read_id": mine.last_read_id,
        "read_by": {str(m.user_id): m.last_read_id for m in members if m.user_id != me.id},
    }


def list_conversations(db: Session, me: User) -> list[dict]:
    convs = db.exec(
        select(Conversation).join(Member, Member.conversation_id == Conversation.id).where(Member.user_id == me.id)
    ).all()
    items = [describe(db, c, me) for c in convs]
    items.sort(key=lambda c: (c["last_message"]["id"] if c["last_message"] else 0, c["id"]), reverse=True)
    return items
