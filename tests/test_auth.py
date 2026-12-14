import re

import pytest
from sqlmodel import Session, select
from starlette.websockets import WebSocketDisconnect

from app import auth
from app.database import engine
from app.models import User
from tests.conftest import PASSWORD, login, make_user


# ---------- Locked out when not logged in ----------

def test_chat_page_redirects_to_login(client):
    res = client.get("/", follow_redirects=False)
    assert res.status_code == 303
    assert res.headers["location"] == "/login"
    assert client.get("/login").status_code == 200


def test_api_needs_login(client):
    assert client.get("/api/conversations").status_code == 401
    assert client.get("/api/me").status_code == 401


def test_websocket_needs_login(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()


def test_websocket_rejects_other_websites(mazen):
    """Cross-Site WebSocket Hijacking: evil.com can't use Mazen's cookie."""
    with pytest.raises(WebSocketDisconnect):
        with mazen.websocket({"origin": "https://evil.example"}) as ws:
            ws.receive_json()


# ---------- Logging in ----------

def test_login_with_right_password(client):
    make_user("mama", "Mama")
    res = login(client, "  MAMA ")  # spaces and capitals don't matter
    assert res.status_code == 200
    assert res.json()["display_name"] == "Mama"

    cookie = res.headers["set-cookie"]
    assert "lamma_session=" in cookie
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert client.get("/api/me").json()["username"] == "mama"


def test_wrong_password_and_unknown_user_get_the_same_answer(client):
    make_user("mama", "Mama")
    wrong_password = login(client, "mama", "not-the-password")
    no_such_user = login(client, "nobody", "not-the-password")
    assert wrong_password.status_code == no_such_user.status_code == 401
    assert wrong_password.json() == no_such_user.json()


def test_too_many_wrong_passwords_blocks_login(client):
    make_user("mama", "Mama")
    for _ in range(5):
        assert login(client, "mama", "guess-guess-0000").status_code == 401
    # Even the right password is refused for a while now
    assert login(client, "mama").status_code == 429


def test_logout_ends_the_session(mazen):
    assert mazen.get("/api/me").status_code == 200
    mazen.post("/api/logout")
    assert mazen.get("/api/me").status_code == 401


def test_reset_password_logs_out_everywhere(client, mazen):
    with Session(engine) as db:
        user = db.exec(select(User).where(User.username == "mazen")).one()
        auth.set_password(db, user, "brand-new-password")
    assert mazen.get("/api/me").status_code == 401
    assert login(client, "mazen").status_code == 401
    assert login(client, "mazen", "brand-new-password").status_code == 200


# ---------- Passwords and accounts ----------

def test_passwords_are_stored_hashed():
    make_user("mama", "Mama")
    with Session(engine) as db:
        stored = db.exec(select(User)).one().password_hash
    assert PASSWORD not in stored
    assert stored.startswith("$argon2id$")


def test_generated_passwords_look_right():
    passwords = {auth.generate_password() for _ in range(50)}
    assert all(re.fullmatch(r"[a-z]+-[a-z]+-\d{4}", p) for p in passwords)
    assert len(passwords) > 45  # random, not repeating


@pytest.mark.parametrize("username, password", [
    ("m", PASSWORD),               # username too short
    ("mama!", PASSWORD),           # symbol not allowed
    ("mama", "123"),               # password too short
])
def test_bad_accounts_are_refused(username, password):
    with pytest.raises(ValueError):
        make_user(username, "Mama", password)


def test_usernames_are_unique():
    make_user("mama", "Mama")
    with pytest.raises(ValueError):
        make_user("MAMA", "Other Mama")


# ---------- Changing your password ----------

def test_change_password(client, mazen):
    wrong = mazen.post("/api/me/password", json={"current_password": "nope-nope-1234", "new_password": "fresh-start-2026"})
    assert wrong.status_code == 400
    short = mazen.post("/api/me/password", json={"current_password": PASSWORD, "new_password": "123"})
    assert short.status_code == 400

    other_device = login(client, "mazen")  # a second logged-in device
    other_cookie = other_device.cookies[auth.SESSION_COOKIE]
    ok = mazen.post("/api/me/password", json={"current_password": PASSWORD, "new_password": "fresh-start-2026"})
    assert ok.status_code == 200
    assert "lamma_session=" in ok.headers["set-cookie"]  # this device stays logged in with a new cookie

    client.cookies.clear()
    assert client.get("/api/me", headers={"cookie": f"{auth.SESSION_COOKIE}={other_cookie}"}).status_code == 401
    assert login(client, "mazen", "fresh-start-2026").status_code == 200
