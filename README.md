# Lamma

*Lamma (لمّة) is the Levantine Arabic word for the family getting together.*

**Live:** deployed on Render + Neon. The address is shared privately with family, and the site
asks search engines not to list it.

A real-time chat web app I built so I can talk with my family between **Germany** and **Jordan**.
Messages arrive instantly over **WebSockets**, history is loaded through a **REST API**, everything
is saved in a **database**, and only invited family members can log in.

**Stack:** Python · FastAPI · WebSockets · PostgreSQL · SQLModel · Argon2 · Docker · JavaScript · pytest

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
Dockerfile       how the app image is built
docker-compose.yml   app + PostgreSQL, started together
render.yaml      free deployment on Render (infrastructure as code)
.env.example     settings template (copy to .env)
DESIGN.md        why things are built the way they are
```

## Run it with Docker (app + PostgreSQL)

Needs [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```powershell
copy .env.example .env      # then put a long random password in .env
docker compose up --build -d
docker compose exec app python manage.py add-user mazen "Mazen"
```

Open http://127.0.0.1:8000. Stop with `docker compose down` (the database is kept).

## Deploy for free (Render + Neon)

Lamma runs online at $0: the app on **Render** (free web service, HTTPS included) and the
database on **Neon** (free PostgreSQL). No credit card needed.

1. **Neon:** create a project (region: Frankfurt) and copy its connection string.
2. **Accounts:** from your PC, create the family accounts directly in the Neon database:
   ```powershell
   $env:DATABASE_URL = "<Neon connection string>"
   python manage.py add-user mama "Mama"
   Remove-Item Env:DATABASE_URL
   ```
   If Windows Security blocks the database driver, run the same command inside Docker instead:
   ```powershell
   docker compose run --rm --no-deps -e "DATABASE_URL=$env:DATABASE_URL" app python manage.py add-user mama "Mama"
   ```
3. **Render:** New → Blueprint → pick this repo. Render reads `render.yaml` and asks for
   `DATABASE_URL`: paste the Neon connection string → Apply.

Every `git push` to `main` redeploys automatically. Free services sleep after 15 minutes
with nobody connected, and the first visit after that takes about a minute to wake up.

## Run it without Docker (SQLite, for development)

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

(With Docker, put `docker compose exec app` in front of each command.)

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

Tests use a temporary SQLite database. To run them against PostgreSQL instead, set
`TEST_DATABASE_URL` to an empty test database.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/login` | `{"username", "password"}` → sets a secure login cookie |
| POST | `/api/logout` | ends the session |
| GET | `/api/me` | who is logged in |
| GET | `/api/messages?limit=50` | newest messages |
| GET | `/api/messages?after_id=123` | messages newer than id 123 (catch-up after reconnect) |
| WS | `/ws` | live connection: send `{"type": "chat", "text": "..."}`, receive new messages |

Everything except login, `GET /api/health` and `GET /robots.txt` needs the login cookie. The browser also sends
`{"type": "ping"}` over the WebSocket every 4 minutes to keep the connection (and a free server) awake. Interactive API docs: http://127.0.0.1:8000/docs (turned off in production with `API_DOCS=false`)

## Roadmap

- [x] Live chat with WebSockets
- [x] Messages saved in a database + catch-up after reconnect
- [x] Accounts and login so only family can join
- [x] Docker + docker-compose (app + PostgreSQL)
- [x] Deploy online with HTTPS (Render + Neon, free)
- [ ] Extras: who's online, typing indicator, photos
