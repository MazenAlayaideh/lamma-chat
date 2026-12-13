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

Opening the page: the browser opens a WebSocket, then asks the REST API for the newest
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
and the endpoint can be tested and cached like any other API. Login will also be REST (step 3).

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

## 8. Security so far

- Messages are shown with `textContent`, never `innerHTML`. If someone sends
  `<script>...</script>`, it shows up as text and doesn't run (prevents **XSS**).
- Input limits: names up to 30 characters, messages up to 2000.
- Database queries go through SQLModel, which uses parameters, so there's no SQL injection.
- `.gitignore` keeps the database (real family messages) and `.env` (secrets) off GitHub.
- **Not done yet:** anyone who can reach the server can join under any name.
  That's acceptable only because it runs on my own computer for now. Login comes before deploying.

## 9. Testing

`pytest` with FastAPI's `TestClient`, which can open real WebSocket connections in tests.
Tests use a throwaway database and cover: messages reaching everyone, saving, catch-up
after reconnect, bad input, and messages surviving a restart.

## 10. Known limits and what I'd do at scale

| Limit now | Why it's fine for now | What I'd do with many users |
|---|---|---|
| Connected users are tracked in the server's memory | One server is plenty for a family | Run several servers and share messages between them with **Redis pub/sub** |
| SQLite allows one writer at a time | Low traffic | PostgreSQL (planned) |
| No login; names can be faked | Only runs locally | Accounts, hashed passwords, tokens (step 3) |
| Messages are readable by whoever runs the server | It's my server | End-to-end encryption (much bigger project) |
