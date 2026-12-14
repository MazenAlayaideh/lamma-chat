"""
Lamma - FastAPI server.

Run:   fastapi dev app/main.py
Open:  http://127.0.0.1:8000
"""
import json
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel
from sqlmodel import Session, col, select

from . import auth
from .database import create_tables, engine, get_session
from .manager import ConnectionManager
from .models import Message, User

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
NO_CACHE = {"Cache-Control": "no-store"}  # never show a cached page after logging out


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()  # runs once when the server starts
    yield


app = FastAPI(title="Lamma", lifespan=lifespan)
manager = ConnectionManager()


# ---------- Who is logged in? ----------

def optional_user(request: Request, db: Session = Depends(get_session)) -> User | None:
    return auth.user_from_token(db, request.cookies.get(auth.SESSION_COOKIE))


def current_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail="Not logged in")
    return user


# ---------- Pages ----------

@app.get("/", include_in_schema=False)
def chat_page(user: User | None = Depends(optional_user)):
    if user is None:
        return RedirectResponse("/login", status_code=303)
    return FileResponse(STATIC_DIR / "index.html", headers=NO_CACHE)


@app.get("/login", include_in_schema=False)
def login_page(user: User | None = Depends(optional_user)):
    if user is not None:
        return RedirectResponse("/", status_code=303)
    return FileResponse(STATIC_DIR / "login.html", headers=NO_CACHE)


# ---------- Health check (for Docker and hosting platforms) ----------

@app.get("/api/health")
def health():
    """Is the app running? Deliberately doesn't touch the database: hosting platforms
    call this every few seconds, and a free database (Neon) must be allowed to sleep."""
    return {"status": "ok"}


# ---------- REST API: login ----------

class LoginRequest(BaseModel):
    username: str
    password: str


def public_user(user: User) -> dict:
    return {"id": user.id, "username": user.username, "display_name": user.display_name}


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
    token = auth.start_session(db, user)
    response.set_cookie(
        auth.SESSION_COOKIE,
        token,
        max_age=auth.SESSION_DAYS * 24 * 3600,
        httponly=True,  # JavaScript can't read it, so an XSS bug can't steal it
        samesite="lax",  # other websites can't send it along with their requests
        secure=auth.COOKIE_SECURE,  # HTTPS only, once deployed
    )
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


# ---------- REST API: messages ----------

@app.get("/api/messages")
def get_messages(
    after_id: int | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(current_user),
    db: Session = Depends(get_session),
):
    """Chat history.

    - no after_id  -> the newest `limit` messages (when the page first opens)
    - after_id=N   -> messages newer than N, oldest first (to catch up after a reconnect)
    """
    if after_id is None:
        query = select(Message).order_by(col(Message.id).desc()).limit(limit)
        rows = list(reversed(db.exec(query).all()))
    else:
        query = (
            select(Message)
            .where(col(Message.id) > after_id)
            .order_by(col(Message.id))
            .limit(limit)
        )
        rows = db.exec(query).all()
    return [m.to_public() for m in rows]


# ---------- WebSocket (live chat) ----------

def user_for_token(token: str | None) -> tuple[int, str] | None:
    with Session(engine) as db:
        user = auth.user_from_token(db, token)
        return (user.id, user.display_name) if user else None


def save_message(user_id: int, sender: str, text: str) -> Message:
    with Session(engine) as db:
        msg = Message(user_id=user_id, sender=sender, text=text)
        db.add(msg)
        db.commit()
        db.refresh(msg)
        return msg


def same_origin(ws: WebSocket) -> bool:
    """Blocks other websites from opening a WebSocket to Lamma with the user's
    cookie (Cross-Site WebSocket Hijacking). Apps without an Origin header are
    allowed but still need a valid login cookie."""
    origin = ws.headers.get("origin")
    return origin is None or urlparse(origin).netloc == ws.headers.get("host")


def system_event(text: str) -> dict:
    return {"type": "system", "text": text}


@app.websocket("/ws")
async def chat(ws: WebSocket):
    found = await run_in_threadpool(user_for_token, ws.cookies.get(auth.SESSION_COOKIE))
    if found is None or not same_origin(ws):
        await ws.close(code=1008)  # 1008 = policy violation (not allowed)
        return
    user_id, name = found

    await manager.connect(ws)
    await manager.broadcast(system_event(f"{name} joined"))
    try:
        while True:
            # Browser sends JSON like {"type": "chat", "text": "hello"}
            try:
                data = json.loads(await ws.receive_text())
            except json.JSONDecodeError:
                continue  # ignore garbage instead of crashing
            if not isinstance(data, dict) or data.get("type") != "chat":
                continue  # includes "ping": the page's keep-awake heartbeat
            text = str(data.get("text", "")).strip()[:2000]
            if not text:
                continue

            # The database call is blocking, so run it in a thread
            # to keep the server free for other people's messages.
            msg = await run_in_threadpool(save_message, user_id, name, text)
            await manager.broadcast(msg.to_public())
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(ws)
        await manager.broadcast(system_event(f"{name} left"))
