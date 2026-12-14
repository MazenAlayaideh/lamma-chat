# Design decisions

Why Lamma is built the way it is, and what I'd change as it grows.

## How a message travels

```
Mazen's browser                  Server (FastAPI)                 Mama's browser
     |  WebSocket: {"type":"chat","text":"Hi"}  |                        |
     | ---------------------------------------> |                        |
     |                                save to database (gets id 42)      |
     |  <------- broadcast message #42 -------- | ------ message #42 --> |
```

Opening the page: the server checks the login cookie (no cookie → login page). The browser
opens a WebSocket (the cookie goes along automatically), then asks the REST API for the newest
50 messages. From then on, new messages are pushed through the WebSocket.

## 1. Why WebSockets?

A normal HTTP request is one question and one answer, and then the connection closes.
The server can't start a conversation. For chat, the alternatives were:

- **Polling** (ask "anything new?" every few seconds): simple, but slow to arrive and
  wasteful. Most requests come back empty.
- **Server-Sent Events**: the server can push, but only one way. Sending a message would
  still need separate HTTP requests.
- **WebSockets**: one connection that stays open, with messages in both directions and
  almost no delay. It fits chat best.

## 2. Why have a REST API too?

Each one does the job it's good at:

- **WebSocket** = live events ("this just happened").
- **REST** = fetching data on request ("give me the last 50 messages").

History is a normal request/response job. Doing it over REST keeps the WebSocket simple,
and the endpoint can be tested like any other API. Login is REST too.

## 3. Why FastAPI?

It supports WebSockets and async code built in, it checks request parameters automatically
(`limit` must be 1–200, or the request gets a 422 error), and it generates interactive docs
at `/docs`. Python also keeps the backend short and readable.

## 4. Why a database, and why SQLite → PostgreSQL?

In step 1, messages lived in a Python list and disappeared on every restart.

- **SQLite** for now: just a file and zero setup, which is perfect for development.
- **PostgreSQL** when deployed: it handles many writers at once and is the standard for production.
- **SQLModel** (built on SQLAlchemy): I describe the table once as a Python class, and the
  same code works on both databases. Switching is one environment variable (`DATABASE_URL`).

## 5. Never losing a message (IDs + catch-up)

Phones drop connections all the time: switching Wi-Fi to mobile data, the screen locking,
bad signal. Without care, anything sent during that gap is lost.

- Every message gets an **increasing id** from the database.
- The browser remembers the **last id** it showed.
- After reconnecting, it asks `GET /api/messages?after_id=<last id>` and fills the gap.
- While that catch-up request runs, live messages are **held in a buffer** and shown after,
  so the order stays correct.
- A **set of shown ids** stops a message from appearing twice when it comes from both
  the catch-up and the live connection.

## 6. Messages are JSON with a `type`

The browser sends `{"type": "chat", "text": "..."}`, not plain text. The `type` field means new
features (typing indicator, "seen", photos) can be added as new types without breaking old ones.
Bad input (invalid JSON, empty text, unknown types) is ignored instead of crashing the connection.

## 7. Not blocking the server

FastAPI runs WebSocket handlers on one event loop shared by all users. Saving to the database
is a blocking call, so it runs with `run_in_threadpool`, and one slow save doesn't freeze
everyone else's chat.

## 8. Login and accounts

**Invite-only.** There's no sign-up page. I create accounts with `manage.py`, so strangers can't
register, and there's one less page to attack.

**Passwords are hashed with Argon2** (argon2-cffi). Only a one-way hash is stored, never the password.
Argon2 is slow and memory-hungry on purpose, so even if the database leaked, guessing passwords
would be very expensive. It won the Password Hashing Competition and is OWASP's first choice.
Fast hashes like SHA-256 are wrong for passwords because attackers can try billions per second.

**Auto-made passwords** like `kunafa-silver-1884`: easy to type on a phone and much harder to guess
than "123". Custom passwords must be 8+ characters.

**Sessions in the database, not JWT.** Logging in creates a random token (`secrets.token_urlsafe`).
The browser keeps it in a cookie, and the database keeps only its SHA-256 hash. Why not JWT?
A JWT can't be cancelled before it expires. With database sessions, logout and "reset password"
end the session immediately. The cost (one database lookup per request) is nothing at this size.
The token is hashed with SHA-256, not Argon2: it's already 256 bits of randomness, so it can't be
guessed, and the hash only matters if the database leaks.

**The cookie:**
- `HttpOnly`: JavaScript can't read it, so even an XSS bug couldn't steal the login.
- `SameSite=Lax`: other websites can't make the browser send it with their requests (stops CSRF).
- `Secure` (turned on in production): only sent over HTTPS.
- Why a cookie and not a token in JavaScript? Browsers can't add custom headers to a WebSocket
  connection, but they do send cookies. A cookie protects both REST and the WebSocket the same way.

**WebSocket checks:** the connection is refused (close code 1008) without a valid session, or if the
`Origin` header is a different website. That stops **Cross-Site WebSocket Hijacking**, where an evil
page opens a WebSocket to Lamma using the visitor's cookie.

**Brute-force protection:** after 5 wrong passwords for a username, that username is blocked for
15 minutes (HTTP 429). That's about 480 guesses a day, which is hopeless against an auto-made password.

**No hints for attackers:** a wrong username and a wrong password get the exact same answer, and
an unknown username still runs a (dummy) Argon2 check, so the response time doesn't reveal which
usernames exist (prevents **user enumeration**).

**No caching** of pages (`Cache-Control: no-store`), so after logout the back button can't show the chat.

## 9. Security summary

- **XSS:** messages are shown with `textContent`, never `innerHTML`, so `<script>` shows up as text.
- **SQL injection:** queries go through SQLModel, which uses parameters.
- **Passwords:** Argon2 hashes, minimum length, rate-limited login.
- **Sessions:** HttpOnly + SameSite cookie, tokens hashed in the database, can be revoked instantly.
- **WebSocket:** login and same-origin required.
- **Input limits:** usernames 2–30 characters, messages up to 2000.
- **Secrets stay off GitHub:** `.gitignore` covers the database (real family messages) and `.env`.
- **Low profile:** every response asks search engines not to list it (`X-Robots-Tag: noindex`,
  a `robots.txt` that disallows everything, and a robots meta tag), and the interactive API docs
  (`/docs`, `/openapi.json`) are turned off in production, so strangers don't get a map of the API.
  The address isn't secret, but there's nothing to find without an account.

## 10. Testing

`pytest` with FastAPI's `TestClient`, which can open real WebSocket connections in tests.
Each test starts with an empty throwaway database. The same 21 tests pass on SQLite (default) and
on PostgreSQL (set `TEST_DATABASE_URL`). They cover chat (messages reaching
everyone, saving, catch-up after reconnect, bad input, surviving a restart) and security (pages
locked without login, WebSocket rejected without login or from another website, hashed passwords,
identical errors, rate limiting, logout, password reset ending sessions), plus the health check.

One lesson: all WebSockets in a test must share one `TestClient`. Each client runs its own event
loop, and a broadcast can't cross between loops, so a test with two clients just hangs.

## 11. Docker

`docker compose up` starts two containers: the app and PostgreSQL.

- **Why Docker?** The app runs the same on my Windows PC, a teammate's Mac, and a Linux server.
  No "works on my machine": Python version, packages and database are all defined in files.
- **Why PostgreSQL here but SQLite without Docker?** SQLite is perfect for quick development and
  tests. PostgreSQL is what production uses. The code is identical, only `DATABASE_URL` changes.
  The tests pass on both.
- **Layer caching:** the Dockerfile copies `requirements.txt` and installs packages *before* copying
  the code, so a code change rebuilds in seconds instead of reinstalling everything.
- **Non-root user:** the app runs as a normal user inside the container, so a break-in gets very little.
- **Small image:** `python:3.12-slim` base, and `.dockerignore` keeps out `.git`, tests, local
  databases and `.env`.
- **Secrets in `.env`, not in code:** the database password lives in `.env` (gitignored).
  `.env.example` shows what's needed, and Compose refuses to start if the password is missing.
- **Database not exposed:** PostgreSQL has no published port, so only the app container can reach it.
  The app's port is bound to `127.0.0.1`, so only this computer can open it until HTTPS is in front.
- **Start order:** a health check (`pg_isready`) on PostgreSQL, and the app waits until the database
  is actually ready, not just started.
- **Health check:** `GET /api/health` answers if the app is running. Docker uses it to mark the
  container unhealthy, and Render uses it to know a deploy worked. It deliberately doesn't
  touch the database (see section 12).
- **Data survives:** the database lives in a named volume (`db-data`), so `docker compose down` and
  rebuilds keep the messages. PostgreSQL 18 changed its data folder, so the volume is mounted at
  `/var/lib/postgresql`. The old `/var/lib/postgresql/data` path would fail on version 18.
- **Pinned versions:** `postgres:18-alpine`, not `latest`. A surprise major upgrade can break a database.
- **One app process:** connected users live in the app's memory, so the app runs as a single process.
  More processes would split the family across processes that can't see each other
  (the fix at scale is Redis, see below).

## 12. Deployment: $0 a month

**The setup:** the app runs on **Render** (free web service, built from the same Dockerfile) in
Frankfurt, close to both Germany and Jordan. The database is **Neon** (free serverless PostgreSQL),
also in Frankfurt. Render handles HTTPS, so the site is `https://` (and `wss://` for the WebSocket)
without managing certificates.

**Why this combination?**
- Render's own free PostgreSQL is deleted after 30 days. That's fine for a demo, but this is real
  family history. Neon's free database doesn't expire.
- Oracle's "always free" server needs a card, and the free allowance was cut in 2026. Heroku's
  student credits need a card and current enrolment, and Heroku itself went into maintenance mode
  in 2026. Render and Neon need no card.
- Docker kept it portable: the same image runs on my PC, Render, or anywhere else. Leaving Render
  later means pointing a new host at the same Dockerfile and `DATABASE_URL`.

**Infrastructure as code:** `render.yaml` (a Render Blueprint) describes the service: Docker,
free plan, region, health check, environment variables. The secret `DATABASE_URL` is marked
`sync: false`, so it's typed into Render and never stored in git.

**Free-tier trade-offs, and how they're handled:**
- *Render sleeps after 15 minutes without traffic, and waking takes about a minute.* While anyone
  has Lamma open, the page sends a tiny `ping` over the WebSocket every 4 minutes. That counts as
  traffic, so the server stays awake while the family is using it. When everyone has closed it,
  it may sleep, and the first visit after that is slow. That's the honest cost of $0.
  (750 free hours a month covers one service running all month.)
- *Neon's free plan has limited monthly compute hours, and the database sleeps after 5 idle minutes.*
  So the health check that Render calls (every 5 seconds, according to the logs) does **not** query the database.
  Otherwise Neon could never sleep and would run out of free hours mid-month. Pings don't touch
  the database either. `pool_pre_ping` re-tests connections, because a sleeping database drops them.
- *Neon's pooled connection runs through PgBouncer in transaction mode.* psycopg's automatic
  prepared statements are turned off (`prepare_threshold=None`), so either connection string works.
  The test suite passes through a real PgBouncer in strict transaction mode.
- *Render's free plan has no shell,* so accounts are created from my PC by running `manage.py`
  against the Neon database (set `DATABASE_URL` for one command, then unset it).
  On my Windows PC, Smart App Control blocked the database driver's bundled `libpq` DLL because
  Windows couldn't verify its publisher. Instead of weakening Windows security, I ran the same
  command inside the Linux container (`docker compose run --no-deps ...`). Docker paid off twice.
- *The port is chosen by the platform:* the container listens on `$PORT` (Render uses 10000,
  locally it's 8000).
- *The cookie is `Secure` in production* (`COOKIE_SECURE=true` in `render.yaml`): only sent over HTTPS.

## 13. Known limits and what I'd do at scale

| Limit now | Why it's fine for now | What I'd do with many users |
|---|---|---|
| Connected users are tracked in the server's memory | One server is plenty for a family | Run several servers and share messages between them with **Redis pub/sub** |
| Login limiter lives in memory, per username | Resets on restart, which is acceptable for a family app | Store it in Redis; also limit per IP, so one person can't lock out another by guessing their username |
| Tables are created with `create_all`, which can't change existing tables | The schema is still small | **Alembic** migrations, so the database can be upgraded without losing data |
| A reset password ends sessions, but an already-open WebSocket stays until it reconnects | Rare, and short-lived | Track sockets per user and close them on logout or reset |
| Free server sleeps when nobody's connected, first visit after that takes about a minute | $0 hosting; heartbeat keeps it awake during use | A paid always-on instance (about $7/month) |
| Messages are readable by whoever runs the server | It's my server | End-to-end encryption (much bigger project) |
