# Lamma

*Lamma (لمّة) is the Levantine Arabic word for the family getting together.*

A real-time chat web app I built so I can talk with my family between **Germany** and **Jordan**.
Messages arrive instantly over **WebSockets**, history is loaded through a **REST API**, and
everything is saved in a **database** so nothing is lost when someone's connection drops.

**Stack:** Python · FastAPI · WebSockets · SQLModel (SQLite → PostgreSQL) · JavaScript · pytest

## Features

- Live messages: everyone sees a message the moment it's sent
- Chat history saved in a database (survives server restarts)
- Automatic reconnect, and messages sent while you were offline are filled in
- Arabic and English shown in the right direction automatically
- Works on phones and desktop browsers

## Project structure

```
app/
  main.py        routes: web page, REST API, WebSocket
  models.py      the Message database table
  database.py    database connection (SQLite locally)
  manager.py     tracks who is connected and broadcasts messages
static/
  index.html     the chat page (HTML + CSS + JavaScript)
tests/           automated tests (pytest)
DESIGN.md        why things are built the way they are
```

## Run it locally (Windows PowerShell)

```powershell
cd "C:\path\to\project"
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
fastapi dev app/main.py
```

Open http://127.0.0.1:8000 in two browser tabs and chat.

On macOS/Linux, activate with `source .venv/bin/activate` instead.

## Run the tests

```powershell
pytest
```

## API

| Method | Path | What it does |
|---|---|---|
| GET | `/api/messages?limit=50` | newest messages |
| GET | `/api/messages?after_id=123` | messages newer than id 123 (catch-up after reconnect) |
| WS | `/ws/{name}` | live connection: send `{"type": "chat", "text": "..."}`, receive new messages |

Interactive API docs: http://127.0.0.1:8000/docs

## Roadmap

- [x] Live chat with WebSockets
- [x] Messages saved in a database + catch-up after reconnect
- [ ] Accounts and login so only family can join
- [ ] Docker + docker-compose (app + PostgreSQL)
- [ ] Deploy online with HTTPS
- [ ] Extras: who's online, typing indicator, photos
