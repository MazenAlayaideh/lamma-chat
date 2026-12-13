"""
Lamma - FastAPI server.

Run:   fastapi dev app/main.py
Open:  http://127.0.0.1:8000
"""
import json
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from sqlmodel import Session, col, select

from .database import create_tables, engine, get_session
from .manager import ConnectionManager
from .models import Message

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()  # runs once when the server starts
    yield


app = FastAPI(title="Lamma", lifespan=lifespan)
manager = ConnectionManager()


# ---------- Web page ----------

@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC_DIR / "index.html")


# ---------- REST API ----------

@app.get("/api/messages")
def get_messages(
    after_id: int | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    session: Session = Depends(get_session),
):
    """Chat history.

    - no after_id  -> the newest `limit` messages (when the page first opens)
    - after_id=N   -> messages newer than N, oldest first (to catch up after a reconnect)
    """
    if after_id is None:
        query = select(Message).order_by(col(Message.id).desc()).limit(limit)
        rows = list(reversed(session.exec(query).all()))
    else:
        query = (
            select(Message)
            .where(col(Message.id) > after_id)
            .order_by(col(Message.id))
            .limit(limit)
        )
        rows = session.exec(query).all()
    return [m.to_public() for m in rows]


# ---------- WebSocket (live chat) ----------

def save_message(sender: str, text: str) -> Message:
    with Session(engine) as session:
        msg = Message(sender=sender, text=text)
        session.add(msg)
        session.commit()
        session.refresh(msg)
        return msg


def system_event(text: str) -> dict:
    return {"type": "system", "text": text}


@app.websocket("/ws/{name}")
async def chat(ws: WebSocket, name: str):
    name = name.strip()[:30] or "Guest"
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
                continue
            text = str(data.get("text", "")).strip()[:2000]
            if not text:
                continue

            # The database call is blocking, so run it in a thread
            # to keep the server free for other people's messages.
            msg = await run_in_threadpool(save_message, name, text)
            await manager.broadcast(msg.to_public())
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(ws)
        await manager.broadcast(system_event(f"{name} left"))
