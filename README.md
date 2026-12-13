# Lamma

*Lamma (لمّة) is the Levantine Arabic word for the family getting together.*

A real-time chat web app I built so I can talk with my family between **Germany** and **Jordan**.
Messages arrive instantly over **WebSockets**, history is loaded through a **REST API**, everything
is saved in a **database**, and only invited family members can log in.

**Stack:** Python · FastAPI · WebSockets · SQLModel (SQLite → PostgreSQL) · Argon2 · JavaScript · pytest

## Features

- Live messages: everyone sees a message the moment it's sent
- Private: invite-only accounts, secure login, brute-force protection
- Chat history saved in a database (survives server restarts)
- Automatic reconnect, and messages sent while you were offline are filled in
- Arabic and English shown in the right direction automatically
- Works on phones and desktop browsers

## Project structure

```
app/
  main.py        routes: pages, REST API, WebSocket
  auth.py        passwords, login sessions, brute-force limiter
  models.py      database tables: User, LoginSession, Message
  database.py    database connection (SQLite locally)
  manager.py     tracks who is connected and broadcasts messages
  wordlist.py    words for auto-made passwords
static/
  index.html     the chat page (HTML + CSS + JavaScript)
  login.html     the login page
manage.py        create accounts and reset passwords (there's no public sign-up)
tests/           automated tests (pytest)
DESIGN.md        why things are built the way they are
```

## Run it locally (Windows PowerShell)

```powershell
cd "C:\path\to\project"
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
python manage.py add-user mazen "Mazen"
fastapi dev app/main.py
```

`add-user` prints an auto-made password. Open http://127.0.0.1:8000 and log in.

On macOS/Linux, activate with `source .venv/bin/activate` instead.

## Managing accounts

```powershell
python manage.py add-user mama "Mama"                        # auto-made password
python manage.py add-user baba "Baba" --password "own-pass"  # choose one (8+ characters)
python manage.py reset-password mama                         # new password, logs her out everywhere
python manage.py list-users
```

## Run the tests

```powershell
pytest
```

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/login` | `{"username", "password"}` → sets a secure login cookie |
| POST | `/api/logout` | ends the session |
| GET | `/api/me` | who is logged in |
| GET | `/api/messages?limit=50` | newest messages |
| GET | `/api/messages?after_id=123` | messages newer than id 123 (catch-up after reconnect) |
| WS | `/ws` | live connection: send `{"type": "chat", "text": "..."}`, receive new messages |

Everything except login needs the login cookie. Interactive API docs: http://127.0.0.1:8000/docs

## Roadmap

- [x] Live chat with WebSockets
- [x] Messages saved in a database + catch-up after reconnect
- [x] Accounts and login so only family can join
- [ ] Docker + docker-compose (app + PostgreSQL)
- [ ] Deploy online with HTTPS
- [ ] Extras: who's online, typing indicator, photos
