"""
Lamma - FastAPI server.

Run:   fastapi dev app/main.py
Open:  http://127.0.0.1:8000
"""
import json
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from . import auth, chats, storage
from .database import create_tables, engine, get_session
from .manager import ConnectionManager
from .models import User, as_utc, utc_now

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
NO_STORE = {"Cache-Control": "no-store"}  # never show a cached page after logging out
TIMEZONE_RULE = re.compile(r"^[A-Za-z_]+(/[A-Za-z0-9_+\-]+){0,2}$")


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()  # upgrades the database if needed (Alembic)
    yield


# The interactive API docs (/docs) are handy locally, but in production they would
# show strangers a map of every endpoint, so render.yaml sets API_DOCS=false.
API_DOCS = os.getenv("API_DOCS", "true").lower() == "true"

app = FastAPI(
    title="Lamma",
    lifespan=lifespan,
    docs_url="/docs" if API_DOCS else None,
    redoc_url="/redoc" if API_DOCS else None,
    openapi_url="/openapi.json" if API_DOCS else None,
)
manager = ConnectionManager()
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    # Lamma is a private family app: ask search engines never to list any page
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    if request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-cache"  # always check for a newer version
    return response


@app.get("/robots.txt", include_in_schema=False)
def robots():
    return PlainTextResponse("User-agent: *\nDisallow: /\n")


# ---------- Who is logged in? ----------

def optional_user(request: Request, db: Session = Depends(get_session)) -> User | None:
    return auth.user_from_token(db, request.cookies.get(auth.SESSION_COOKIE))


def current_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail="Not logged in")
    return user


def public_user(user: User, online: bool | None = None) -> dict:
    data = {"id": user.id, "username": user.username, "display_name": user.display_name,
            "timezone": user.timezone, "city": user.city}
    if online is not None:
        data["online"] = online
    return data


# ---------- Pages ----------

@app.get("/", include_in_schema=False)
def app_page(user: User | None = Depends(optional_user)):
    if user is None:
        return RedirectResponse("/login", status_code=303)
    return FileResponse(STATIC_DIR / "index.html", headers=NO_STORE)


@app.get("/login", include_in_schema=False)
def login_page(user: User | None = Depends(optional_user)):
    if user is not None:
        return RedirectResponse("/", status_code=303)
    return FileResponse(STATIC_DIR / "login.html", headers=NO_STORE)


# ---------- Health check (for Docker and hosting platforms) ----------

@app.get("/api/health")
def health():
    """Is the app running? Deliberately doesn't touch the database: hosting platforms
    call this every few seconds, and a free database (Neon) must be allowed to sleep."""
    return {"status": "ok"}


# ---------- REST API: login and your account ----------

class LoginRequest(BaseModel):
    username: str
    password: str


def set_login_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        auth.SESSION_COOKIE,
        token,
        max_age=auth.SESSION_DAYS * 24 * 3600,
        httponly=True,  # JavaScript can't read it, so an XSS bug can't steal it
        samesite="lax",  # other websites can't send it along with their requests
        secure=auth.COOKIE_SECURE,  # HTTPS only, once deployed
    )


@app.post("/api/login")
def login(body: LoginRequest, response: Response, db: Session = Depends(get_session)):
    key = auth.normalize_username(body.username)
    if auth.login_limiter.is_blocked(key):
        raise HTTPException(status_code=429, detail="Too many wrong tries. Wait 15 minutes.")

    user = auth.authenticate(db, body.username, body.password)
    if user is None:
        auth.login_limiter.record_failure(key)
        # Same message for wrong username and wrong password, so nobody can
        # find out which usernames exist.
        raise HTTPException(status_code=401, detail="Wrong username or password.")

    auth.login_limiter.reset(key)
    set_login_cookie(response, auth.start_session(db, user))
    return public_user(user)


@app.post("/api/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_session)):
    auth.end_session(db, request.cookies.get(auth.SESSION_COOKIE))
    response.delete_cookie(
        auth.SESSION_COOKIE, httponly=True, samesite="lax", secure=auth.COOKIE_SECURE
    )
    return {"ok": True}


@app.get("/api/me")
def me(user: User = Depends(current_user)):
    return public_user(user)


class ProfileUpdate(BaseModel):
    timezone: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=40)


@app.patch("/api/me")
async def update_me(body: ProfileUpdate, user: User = Depends(current_user)):
    """Your phone's time zone (sent automatically) and your city (shown to others)."""
    if body.timezone is not None and not TIMEZONE_RULE.match(body.timezone):
        raise HTTPException(status_code=422, detail="That's not a time zone.")

    def work():
        with Session(engine) as db:
            me = db.get(User, user.id)
            if body.timezone is not None:
                me.timezone = body.timezone
            if body.city is not None:
                me.city = body.city.strip() or None
            db.add(me)
            db.commit()
            db.refresh(me)
            return public_user(me)

    data = await run_in_threadpool(work)
    # Everyone's screen shows your city and local time, so tell them it changed
    await manager.send_to_everyone({"type": "user", "user": {**data, "online": True}})
    return data


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


@app.post("/api/me/password")
def change_password(body: PasswordChange, response: Response, user: User = Depends(current_user),
                    db: Session = Depends(get_session)):
    key = "password:" + user.username
    if auth.login_limiter.is_blocked(key):
        raise HTTPException(status_code=429, detail="Too many wrong tries. Wait 15 minutes.")
    if not auth.verify_password(user.password_hash, body.current_password):
        auth.login_limiter.record_failure(key)
        raise HTTPException(status_code=400, detail="Your current password isn't right.")
    try:
        auth.set_password(db, user, body.new_password)  # also logs out every other device
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    auth.login_limiter.reset(key)
    set_login_cookie(response, auth.start_session(db, user))  # keep this device logged in
    return {"ok": True}


@app.get("/api/users")
def users(user: User = Depends(current_user), db: Session = Depends(get_session)):
    """Everyone you can chat with."""
    online = manager.online_ids()
    rows = db.exec(select(User).where(User.id != user.id).order_by(User.display_name)).all()
    return [public_user(u, online=u.id in online) for u in rows]


# ---------- REST API: chats ----------

def chat_errors(fn):
    try:
        return fn()
    except chats.NotAllowed:
        raise HTTPException(status_code=404, detail="Chat not found.")
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


class NewConversation(BaseModel):
    kind: str  # "direct" or "group"
    user_id: int | None = None  # direct
    title: str | None = None  # group
    member_ids: list[int] = []  # group


class GroupUpdate(BaseModel):
    title: str


class AddMembers(BaseModel):
    user_ids: list[int]


@app.get("/api/conversations")
def list_conversations(user: User = Depends(current_user), db: Session = Depends(get_session)):
    return chats.list_conversations(db, user)


@app.post("/api/conversations")
async def new_conversation(body: NewConversation, user: User = Depends(current_user)):
    def work():
        with Session(engine) as db:
            if body.kind == "direct":
                if body.user_id is None:
                    raise ValueError("Choose who to chat with.")
                conv = chats.open_direct(db, user, body.user_id)
            elif body.kind == "group":
                conv = chats.create_group(db, user, body.title or "", body.member_ids)
            else:
                raise ValueError("Unknown kind of chat.")
            return chats.describe(db, conv, user), chats.member_ids(db, conv.id)

    described, members = await run_in_threadpool(chat_errors, work)
    await manager.send_to(members, {"type": "conversation", "conversation_id": described["id"]})
    return described


@app.patch("/api/conversations/{conversation_id}")
async def rename(conversation_id: int, body: GroupUpdate, user: User = Depends(current_user)):
    def work():
        with Session(engine) as db:
            conv = chats.rename_group(db, conversation_id, user, body.title)
            return chats.describe(db, conv, user), chats.member_ids(db, conv.id)

    described, members = await run_in_threadpool(chat_errors, work)
    await manager.send_to(members, {"type": "conversation", "conversation_id": conversation_id})
    return described


@app.post("/api/conversations/{conversation_id}/members")
async def add_members(conversation_id: int, body: AddMembers, user: User = Depends(current_user)):
    def work():
        with Session(engine) as db:
            conv = chats.add_members(db, conversation_id, user, body.user_ids)
            return chats.describe(db, conv, user), chats.member_ids(db, conversation_id)

    described, members = await run_in_threadpool(chat_errors, work)
    await manager.send_to(members, {"type": "conversation", "conversation_id": conversation_id})
    return described


@app.delete("/api/conversations/{conversation_id}/members/me")
async def leave(conversation_id: int, user: User = Depends(current_user)):
    def work():
        with Session(engine) as db:
            chats.leave_group(db, conversation_id, user)
            return chats.member_ids(db, conversation_id)

    remaining = await run_in_threadpool(chat_errors, work)
    await manager.send_to(remaining + [user.id], {"type": "conversation", "conversation_id": conversation_id})
    return {"ok": True}


@app.get("/api/conversations/{conversation_id}/messages")
def messages(
    conversation_id: int,
    after_id: int | None = None,
    before_id: int | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(current_user),
    db: Session = Depends(get_session),
):
    """Chat history. No ids: the newest messages. after_id: what you missed while
    offline. before_id: older messages, when you scroll up."""
    rows = chat_errors(lambda: chats.get_messages(db, conversation_id, user, after_id, before_id, limit))
    return [m.to_public() for m in rows]


# ---------- Photos and voice notes ----------

FILE_EXTENSIONS = {"image/jpeg": "jpg", "image/webp": "webp", "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg"}


@app.post("/api/conversations/{conversation_id}/media")
async def upload_media(
    conversation_id: int,
    request: Request,
    kind: str = Query(pattern="^(photo|voice)$"),
    width: int | None = Query(default=None, ge=1, le=10000),
    height: int | None = Query(default=None, ge=1, le=10000),
    duration_ms: int | None = Query(default=None, ge=0, le=storage.MAX_VOICE_MS),
    waveform: str | None = Query(default=None, max_length=64, pattern="^[0-9]*$"),
    user: User = Depends(current_user),
):
    """The phone sends the file itself as the request body (already shrunk)."""
    limit = storage.LIMITS[kind]
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(status_code=413, detail="That's too big to send.")
    body = bytearray()
    async for chunk in request.stream():  # read in pieces and stop early if it's too big
        body += chunk
        if len(body) > limit:
            raise HTTPException(status_code=413, detail="That's too big to send.")
    data = bytes(body)
    media_type = storage.sniff(data)
    if media_type is None or not media_type.startswith("image/" if kind == "photo" else "audio/"):
        raise HTTPException(status_code=400, detail="That kind of file isn't supported.")

    def work():
        with Session(engine) as db:
            storage.maybe_clean(db)
            chats.require_member(db, conversation_id, user.id)
            if not storage.has_room(db, len(data)):
                raise storage.Full()
            msg = chats.save_media(
                db, conversation_id, user, kind, media_type, data,
                width=width if kind == "photo" else None, height=height if kind == "photo" else None,
                duration_ms=duration_ms if kind == "voice" else None, waveform=waveform if kind == "voice" else None,
            )
            return msg.to_public(), chats.member_ids(db, conversation_id)

    try:
        public, members = await run_in_threadpool(work)
    except chats.NotAllowed:
        raise HTTPException(status_code=404, detail="Chat not found.")
    except storage.Full:
        raise HTTPException(status_code=507, detail="Lamma is full right now. Try again tomorrow.")
    await manager.send_to(members, {"type": "message", "message": public})
    return public


@app.get("/api/media/{message_id}")
def media(message_id: int, user: User = Depends(current_user), db: Session = Depends(get_session)):
    """A photo or voice note, only for people in its chat, and only for 24 hours."""
    try:
        msg, file = chats.get_media(db, message_id, user)
    except chats.NotAllowed:
        raise HTTPException(status_code=404, detail="Not found.")
    if file is None:
        raise HTTPException(status_code=410, detail="This disappeared after 24 hours.")
    name = f"lamma-{msg.kind}-{msg.id}.{FILE_EXTENSIONS.get(msg.media_type, 'bin')}"
    seconds_left = max(0, int((as_utc(msg.expires_at) - utc_now()).total_seconds()))
    return Response(
        file.data,
        media_type=msg.media_type,
        headers={
            # The file never changes, so the phone may keep a copy instead of downloading it
            # again, but only until the moment it disappears for everyone.
            "Cache-Control": f"private, max-age={seconds_left}, immutable",
            "X-Content-Type-Options": "nosniff",  # browsers must treat it as exactly this type
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Content-Disposition": f'inline; filename="{name}"',
        },
    )


# ---------- WebSocket (live events) ----------

def user_for_token(token: str | None) -> User | None:
    with Session(engine) as db:
        user = auth.user_from_token(db, token)
        if user:
            db.expunge(user)
            storage.maybe_clean(db)  # someone is using Lamma: a good moment to tidy up
        return user


def same_origin(ws: WebSocket) -> bool:
    """Blocks other websites from opening a WebSocket to Lamma with the user's
    cookie (Cross-Site WebSocket Hijacking). Apps without an Origin header are
    allowed but still need a valid login cookie."""
    origin = ws.headers.get("origin")
    return origin is None or urlparse(origin).netloc == ws.headers.get("host")


def handle_event(user: User, data: dict):
    """Does the database part of one event from a browser. Returns (who to tell, what to send)."""
    kind = data.get("type")
    try:
        conversation_id = int(data.get("conversation_id"))
    except (TypeError, ValueError):
        return None
    with Session(engine) as db:
        try:
            if kind == "chat":
                text = str(data.get("text", "")).strip()[:2000]
                if not text:
                    return None
                msg = chats.save_message(db, conversation_id, user, text)
                return chats.member_ids(db, conversation_id), {"type": "message", "message": msg.to_public()}
            if kind == "read":
                value = chats.mark_read(db, conversation_id, user, int(data.get("message_id", 0)))
                return chats.member_ids(db, conversation_id), {
                    "type": "read", "conversation_id": conversation_id, "user_id": user.id, "message_id": value}
            if kind == "typing":
                chats.require_member(db, conversation_id, user.id)
                others = [u for u in chats.member_ids(db, conversation_id) if u != user.id]
                return others, {"type": "typing", "conversation_id": conversation_id,
                                "user_id": user.id, "name": user.display_name}
        except (chats.NotAllowed, ValueError):
            return None
    return None


@app.websocket("/ws")
async def live(ws: WebSocket):
    user = await run_in_threadpool(user_for_token, ws.cookies.get(auth.SESSION_COOKIE))
    if user is None or not same_origin(ws):
        await ws.close(code=1008)  # 1008 = policy violation (not allowed)
        return

    if await manager.connect(user.id, ws):
        await manager.send_to_everyone({"type": "presence", "user_id": user.id, "online": True})
    try:
        while True:
            # Browser sends JSON like {"type": "chat", "conversation_id": 3, "text": "hello"}
            try:
                data = json.loads(await ws.receive_text())
            except json.JSONDecodeError:
                continue  # ignore garbage instead of crashing
            if not isinstance(data, dict) or data.get("type") == "ping":
                continue  # "ping": the page's keep-awake heartbeat
            # Database work is blocking, so it runs in a thread and the
            # server stays free for everyone else's messages.
            result = await run_in_threadpool(handle_event, user, data)
            if result:
                recipients, event = result
                await manager.send_to(recipients, event)
    except WebSocketDisconnect:
        pass
    finally:
        if manager.disconnect(user.id, ws):
            await manager.send_to_everyone({"type": "presence", "user_id": user.id, "online": False})
