"""Private chats, groups, live messages, read receipts, typing and online status."""
from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import Browser


def until(ws, kind: str, limit: int = 10) -> dict:
    """Read live events until one of the given type arrives."""
    for _ in range(limit):
        event = ws.receive_json()
        if event["type"] == kind:
            return event
    raise AssertionError(f"no {kind} event")


def direct(a: Browser, b: Browser) -> dict:
    res = a.post("/api/conversations", json={"kind": "direct", "user_id": b.user_id})
    assert res.status_code == 200, res.text
    return res.json()


def chat(conversation_id: int, text: str) -> dict:
    return {"type": "chat", "conversation_id": conversation_id, "text": text}


def test_chat_page_loads_when_logged_in(mazen):
    res = mazen.get("/", follow_redirects=False)
    assert res.status_code == 200
    assert "Lamma" in res.text
    assert res.headers["cache-control"] == "no-store"


def test_health_check_needs_no_login(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_search_engines_are_told_to_stay_away(client):
    robots = client.get("/robots.txt")
    assert "Disallow: /" in robots.text
    for path in ["/login", "/api/health", "/robots.txt"]:
        assert client.get(path).headers["x-robots-tag"] == "noindex, nofollow"


def test_api_docs_can_be_turned_off():
    import os
    import subprocess
    import sys

    code = ("from fastapi.testclient import TestClient; from app.main import app; "
            "c = TestClient(app); print(c.get('/docs').status_code, c.get('/openapi.json').status_code)")
    env = {**os.environ, "API_DOCS": "false"}
    out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True)
    assert out.stdout.split()[-2:] == ["404", "404"]


# ---------- Private chats ----------

def test_a_pair_has_exactly_one_private_chat(mazen, mama):
    first = direct(mazen, mama)
    again = direct(mama, mazen)
    assert first["id"] == again["id"]
    assert first["kind"] == "direct"
    assert first["title"] == "Mama"  # named after the other person
    assert again["title"] == "Mazen"


def test_cannot_chat_with_yourself_or_nobody(mazen):
    assert mazen.post("/api/conversations", json={"kind": "direct", "user_id": mazen.user_id}).status_code == 400
    assert mazen.post("/api/conversations", json={"kind": "direct", "user_id": 999}).status_code == 400


def test_message_reaches_both_people_and_counts_as_unread(mazen, mama):
    conv = direct(mazen, mama)
    with mazen.websocket() as a, mama.websocket() as b:
        until(a, "presence")
        a.send_json(chat(conv["id"], "مرحبا يا ماما"))
        got_a, got_b = until(a, "message")["message"], until(b, "message")["message"]
    assert got_a == got_b
    assert got_b["sender"] == "Mazen" and got_b["text"] == "مرحبا يا ماما"
    assert got_b["conversation_id"] == conv["id"]

    mama_view = next(c for c in mama.get("/api/conversations").json() if c["id"] == conv["id"])
    assert mama_view["unread"] == 1
    assert mama_view["last_message"]["text"] == "مرحبا يا ماما"
    mazen_view = next(c for c in mazen.get("/api/conversations").json() if c["id"] == conv["id"])
    assert mazen_view["unread"] == 0  # your own messages are never unread


def test_read_receipt_reaches_the_sender(mazen, mama):
    conv = direct(mazen, mama)
    with mazen.websocket() as a, mama.websocket() as b:
        a.send_json(chat(conv["id"], "Did you see this?"))
        msg = until(b, "message")["message"]
        b.send_json({"type": "read", "conversation_id": conv["id"], "message_id": msg["id"]})
        seen = until(a, "read")
    assert seen == {"type": "read", "conversation_id": conv["id"], "user_id": mama.user_id, "message_id": msg["id"]}
    mama_view = next(c for c in mama.get("/api/conversations").json() if c["id"] == conv["id"])
    assert mama_view["unread"] == 0
    mazen_view = next(c for c in mazen.get("/api/conversations").json() if c["id"] == conv["id"])
    assert mazen_view["read_by"][str(mama.user_id)] == msg["id"]


def test_typing_goes_only_to_the_other_person(mazen, mama):
    conv = direct(mazen, mama)
    with mazen.websocket() as a, mama.websocket() as b:
        a.send_json({"type": "typing", "conversation_id": conv["id"]})
        typing = until(b, "typing")
        assert typing["user_id"] == mazen.user_id and typing["name"] == "Mazen"
        b.send_json(chat(conv["id"], "hi"))
        # Mazen's next chat event is Mama's message, not his own typing
        event = a.receive_json()
        while event["type"] == "presence":
            event = a.receive_json()
        assert event["type"] == "message"


def test_online_and_offline(mazen, mama):
    with mazen.websocket() as a:
        assert until(a, "presence") == {"type": "presence", "user_id": mazen.user_id, "online": True}
        users = {u["id"]: u for u in mama.get("/api/users").json()}
        assert users[mazen.user_id]["online"] is True
        with mama.websocket():
            assert until(a, "presence") == {"type": "presence", "user_id": mama.user_id, "online": True}
        assert until(a, "presence") == {"type": "presence", "user_id": mama.user_id, "online": False}


# ---------- Groups ----------

def test_groups_create_rename_add_and_leave(client, mazen, mama, logged_in):
    omar = logged_in("omar", "Omar")
    teta = logged_in("teta", "Teta")
    res = mazen.post("/api/conversations", json={"kind": "group", "title": "Cousins", "member_ids": [mama.user_id]})
    assert res.status_code == 200
    group = res.json()
    assert group["title"] == "Cousins" and len(group["members"]) == 2

    # anyone in the group can change it
    assert mama.patch(f"/api/conversations/{group['id']}", json={"title": "Family 2"}).json()["title"] == "Family 2"
    added = mama.post(f"/api/conversations/{group['id']}/members", json={"user_ids": [omar.user_id]}).json()
    assert {m["display_name"] for m in added["members"]} == {"Mazen", "Mama", "Omar"}

    # people outside the group can't see it
    assert teta.get(f"/api/conversations/{group['id']}/messages").status_code == 404
    assert all(c["id"] != group["id"] for c in teta.get("/api/conversations").json())

    assert omar.delete(f"/api/conversations/{group['id']}/members/me").status_code == 200
    assert omar.get(f"/api/conversations/{group['id']}/messages").status_code == 404


def test_group_needs_a_name_and_people(mazen, mama):
    assert mazen.post("/api/conversations", json={"kind": "group", "title": " ", "member_ids": [mama.user_id]}).status_code == 400
    assert mazen.post("/api/conversations", json={"kind": "group", "title": "Just me", "member_ids": []}).status_code == 400


def test_outsiders_cannot_send_into_a_chat(mazen, mama, logged_in):
    teta = logged_in("teta", "Teta")
    conv = direct(mazen, mama)
    with teta.websocket() as t, mazen.websocket() as a:
        t.send_json(chat(conv["id"], "sneaky"))
        t.send_json({"type": "read", "conversation_id": conv["id"], "message_id": 1})
        a.send_json(chat(conv["id"], "real message"))
        assert until(a, "message")["message"]["text"] == "real message"
    assert [m["text"] for m in mazen.get(f"/api/conversations/{conv['id']}/messages").json()] == ["real message"]


# ---------- History ----------

def test_catch_up_and_scrolling_back(mazen, mama):
    conv = direct(mazen, mama)
    ids = []
    with mazen.websocket() as a:
        for text in ["one", "two", "three", "four"]:
            a.send_json(chat(conv["id"], text))
            ids.append(until(a, "message")["message"]["id"])
    url = f"/api/conversations/{conv['id']}/messages"
    assert [m["text"] for m in mazen.get(f"{url}?after_id={ids[1]}").json()] == ["three", "four"]
    assert [m["text"] for m in mazen.get(f"{url}?before_id={ids[2]}&limit=1").json()] == ["two"]
    assert [m["text"] for m in mazen.get(f"{url}?limit=2").json()] == ["three", "four"]


def test_bad_input_is_ignored_and_connection_survives(mazen, mama):
    conv = direct(mazen, mama)
    with mazen.websocket() as ws:
        ws.send_text("this is not json")
        ws.send_json({"type": "chat", "conversation_id": conv["id"], "text": "   "})
        ws.send_json({"type": "chat", "conversation_id": "abc", "text": "x"})
        ws.send_json({"type": "something-else", "conversation_id": conv["id"]})
        ws.send_json({"type": "ping"})
        ws.send_json(chat(conv["id"], "still works"))
        assert until(ws, "message")["message"]["text"] == "still works"


def test_messages_survive_a_restart(mazen, mama):
    conv = direct(mazen, mama)
    with mazen.websocket() as ws:
        ws.send_json(chat(conv["id"], "saved in the database"))
        until(ws, "message")
    with TestClient(app) as fresh:
        texts = [m["text"] for m in fresh.get(f"/api/conversations/{conv['id']}/messages", headers=mazen.headers).json()]
    assert texts == ["saved in the database"]


# ---------- Your profile ----------

def test_time_zone_and_city(mazen, mama):
    res = mazen.patch("/api/me", json={"timezone": "Europe/Berlin", "city": "Gießen"})
    assert res.json()["city"] == "Gießen"
    assert mazen.patch("/api/me", json={"timezone": "not a zone!"}).status_code == 422
    conv = direct(mama, mazen)
    assert conv["other"] == {"id": mazen.user_id, "display_name": "Mazen", "timezone": "Europe/Berlin", "city": "Gießen"}
