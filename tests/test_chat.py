def chat(text: str) -> dict:
    return {"type": "chat", "text": text}


def test_page_loads(client):
    assert client.get("/").status_code == 200


def test_message_reaches_everyone_and_is_saved(client):
    with client.websocket_connect("/ws/Mazen") as mazen:
        assert mazen.receive_json()["text"] == "Mazen joined"
        with client.websocket_connect("/ws/Mama") as mama:
            assert mazen.receive_json()["text"] == "Mama joined"
            assert mama.receive_json()["text"] == "Mama joined"

            mama.send_json(chat("مرحبا حبيبي"))
            received = [mazen.receive_json(), mama.receive_json()]

    for msg in received:
        assert msg["sender"] == "Mama"
        assert msg["text"] == "مرحبا حبيبي"
        assert isinstance(msg["id"], int)

    history = client.get("/api/messages").json()
    assert history[-1]["id"] == received[0]["id"]


def test_catch_up_returns_only_newer_messages(client):
    with client.websocket_connect("/ws/Mazen") as ws:
        ws.receive_json()  # "Mazen joined"
        ids = []
        for text in ["one", "two", "three"]:
            ws.send_json(chat(text))
            ids.append(ws.receive_json()["id"])

    newer = client.get(f"/api/messages?after_id={ids[0]}").json()
    assert [m["text"] for m in newer] == ["two", "three"]


def test_bad_input_is_ignored_and_connection_survives(client):
    with client.websocket_connect("/ws/Mazen") as ws:
        ws.receive_json()  # "Mazen joined"
        ws.send_text("this is not json")
        ws.send_json({"type": "chat", "text": "   "})
        ws.send_json({"type": "something-else"})
        ws.send_json(chat("still works"))
        assert ws.receive_json()["text"] == "still works"


def test_messages_survive_a_restart(client):
    with client.websocket_connect("/ws/Mazen") as ws:
        ws.receive_json()
        ws.send_json(chat("saved in the database"))
        ws.receive_json()

    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as fresh:  # a brand-new app startup reads the same database
        texts = [m["text"] for m in fresh.get("/api/messages").json()]
    assert "saved in the database" in texts
