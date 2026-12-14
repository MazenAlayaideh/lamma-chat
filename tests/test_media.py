"""Photos and voice notes: sending, who can see them, the 24-hour rule, and the storage guard."""
from datetime import timedelta

from sqlmodel import Session, select

from app import storage
from app.database import engine
from app.models import MediaFile, Message, utc_now
from tests.test_chat import direct, until

JPEG = b"\xff\xd8\xff\xe0" + b"photo-bytes" * 100
MP4 = b"\x00\x00\x00\x18ftypM4A " + b"voice-bytes" * 100
WEBM = b"\x1a\x45\xdf\xa3" + b"voice-bytes" * 100


def send_photo(person, conv_id, data=JPEG):
    return person.upload(f"/api/conversations/{conv_id}/media?kind=photo&width=1200&height=900", data, "image/jpeg")


def test_photo_reaches_the_chat_and_only_members_can_open_it(mazen, mama, logged_in):
    teta = logged_in("teta", "Teta")
    conv = direct(mazen, mama)
    with mama.websocket() as ws:
        res = send_photo(mazen, conv["id"])
        assert res.status_code == 200, res.text
        got = until(ws, "message")["message"]
    assert got["kind"] == "photo" and got["text"] == ""
    media = got["media"]
    assert media["type"] == "image/jpeg" and media["size"] == len(JPEG)
    assert (media["width"], media["height"]) == (1200, 900)
    assert media["expired"] is False

    file = mama.get(media["url"])
    assert file.status_code == 200 and file.content == JPEG
    assert file.headers["content-type"] == "image/jpeg"
    assert file.headers["x-content-type-options"] == "nosniff"
    cache = file.headers["cache-control"]
    assert cache.startswith("private") and 86000 < int(cache.split("max-age=")[1].split(",")[0]) <= 86400
    assert teta.get(media["url"]).status_code == 404  # not in the chat
    assert send_photo(teta, conv["id"]).status_code == 404  # can't send into it either

    history = mama.get(f"/api/conversations/{conv['id']}/messages").json()
    assert history[-1]["id"] == got["id"]
    listed = next(c for c in mama.get("/api/conversations").json() if c["id"] == conv["id"])
    assert listed["last_message"]["kind"] == "photo" and listed["unread"] == 1


def test_voice_note_keeps_its_length_and_waveform(mazen, mama):
    conv = direct(mazen, mama)
    for data, kind in [(MP4, "audio/mp4"), (WEBM, "audio/webm")]:
        res = mazen.upload(f"/api/conversations/{conv['id']}/media?kind=voice&duration_ms=18000&waveform=0123456789", data, kind)
        assert res.status_code == 200, res.text
        media = res.json()["media"]
        assert media["type"] == kind and media["duration_ms"] == 18000 and media["waveform"] == "0123456789"
        assert media["width"] is None


def test_wrong_files_are_refused(mazen, mama):
    conv = direct(mazen, mama)
    url = f"/api/conversations/{conv['id']}/media"
    assert mazen.upload(f"{url}?kind=photo", MP4).status_code == 400  # a voice note isn't a photo
    assert mazen.upload(f"{url}?kind=voice", JPEG).status_code == 400
    assert mazen.upload(f"{url}?kind=photo", b"<html><script>alert(1)</script>", "image/jpeg").status_code == 400
    assert mazen.upload(f"{url}?kind=video", JPEG).status_code == 422
    assert mazen.upload(f"{url}?kind=voice&waveform=abc", MP4).status_code == 422
    too_big = JPEG + b"x" * storage.LIMITS["photo"]
    assert mazen.upload(f"{url}?kind=photo", too_big).status_code == 413


def test_after_24_hours_the_file_is_gone_but_the_message_stays(mazen, mama):
    conv = direct(mazen, mama)
    sent = send_photo(mazen, conv["id"]).json()
    with Session(engine) as db:
        msg = db.get(Message, sent["id"])
        msg.expires_at = utc_now() - timedelta(minutes=1)
        db.add(msg)
        db.commit()
    assert mama.get(sent["media"]["url"]).status_code == 410
    history = mama.get(f"/api/conversations/{conv['id']}/messages").json()
    assert history[-1]["media"]["expired"] is True

    with Session(engine) as db:
        storage.maybe_clean(db, force=True)
        assert db.get(MediaFile, sent["id"]) is None  # the bytes are deleted
        assert db.get(Message, sent["id"]) is not None  # "Photo expired" stays in the chat


def test_cleanup_keeps_fresh_files(mazen, mama):
    conv = direct(mazen, mama)
    sent = send_photo(mazen, conv["id"]).json()
    with Session(engine) as db:
        assert storage.delete_expired(db) == 0
        assert db.get(MediaFile, sent["id"]) is not None


def test_storage_full_is_refused(mazen, mama, monkeypatch):
    conv = direct(mazen, mama)
    monkeypatch.setattr(storage, "MEDIA_CAP", len(JPEG) + 10)
    assert send_photo(mazen, conv["id"]).status_code == 200
    res = send_photo(mazen, conv["id"])
    assert res.status_code == 507


def test_storage_guard_removes_oldest_text_first(mazen, mama):
    conv = direct(mazen, mama)
    with mazen.websocket() as ws:
        for text in ["first", "second", "third", "fourth"]:
            ws.send_json({"type": "chat", "conversation_id": conv["id"], "text": text})
            until(ws, "message")
    photo = send_photo(mazen, conv["id"]).json()
    with Session(engine) as db:
        used = storage.text_bytes(db) + storage.media_bytes(db)
        assert storage.prune_old_text(db, prune_at=used + 1, prune_to=0) == 0  # not full: nothing happens
        removed = storage.prune_old_text(db, prune_at=used - 1, prune_to=used - 2 * storage.ROW_OVERHEAD)
        assert removed == 2
        left = [m.text or m.kind for m in db.exec(select(Message).order_by(Message.id)).all()]
    assert left == ["third", "fourth", "photo"]
    assert photo["id"]
