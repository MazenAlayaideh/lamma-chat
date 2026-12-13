from fastapi.testclient import TestClient

from app.main import app


def chat(text: str) -> dict:
    return {"type": "chat", "text": text}


def test_chat_page_loads_when_logged_in(mazen):
    res = mazen.get("/", follow_redirects=False)
    assert res.status_code == 200
    assert "Lamma" in res.text
    assert res.headers["cache-control"] == "no-store"


def test_message_reaches_everyone_and_is_saved(mazen, mama):
    with mazen.websocket() as mazen_ws:
        assert mazen_ws.receive_json()["text"] == "Mazen joined"
        with mama.websocket() as mama_ws:
            assert mazen_ws.receive_json()["text"] == "Mama joined"
            assert mama_ws.receive_json()["text"] == "Mama joined"

            mama_ws.send_json(chat("مرحبا حبيبي"))
            received = [mazen_ws.receive_json(), mama_ws.receive_json()]

    mama_id = mama.get("/api/me").json()["id"]
    for msg in received:
        assert msg["sender"] == "Mama"  # name comes from the account, not the browser
        assert msg["sender_id"] == mama_id
        assert msg["text"] == "مرحبا حبيبي"

    history = mazen.get("/api/messages").json()
    assert history[-1]["id"] == received[0]["id"]


def test_catch_up_returns_only_newer_messages(mazen):
    with mazen.websocket() as ws:
        ws.receive_json()  # "Mazen joined"
        ids = []
        for text in ["one", "two", "three"]:
            ws.send_json(chat(text))
            ids.append(ws.receive_json()["id"])

    newer = mazen.get(f"/api/messages?after_id={ids[0]}").json()
    assert [m["text"] for m in newer] == ["two", "three"]


def test_bad_input_is_ignored_and_connection_survives(mazen):
    with mazen.websocket() as ws:
        ws.receive_json()  # "Mazen joined"
        ws.send_text("this is not json")
        ws.send_json({"type": "chat", "text": "   "})
        ws.send_json({"type": "something-else"})
        ws.send_json(chat("still works"))
        assert ws.receive_json()["text"] == "still works"


def test_messages_survive_a_restart(mazen):
    with mazen.websocket() as ws:
        ws.receive_json()
        ws.send_json(chat("saved in the database"))
        ws.receive_json()

    with TestClient(app) as fresh:  # a brand-new app startup reads the same database
        texts = [m["text"] for m in fresh.get("/api/messages", headers=mazen.headers).json()]
    assert "saved in the database" in texts


def test_health_check_needs_no_login(client):
    assert client.get("/api/health").json() == {"status": "ok"}
