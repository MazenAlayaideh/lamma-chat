import os
import tempfile

# Tests use their own throwaway database, never your real one. This must be set BEFORE
# the app is imported. Default: a temporary SQLite file. To test against PostgreSQL,
# set TEST_DATABASE_URL (every table in that database gets wiped).
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL") or (
    "sqlite:///" + os.path.join(tempfile.mkdtemp(), "test.db")
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlmodel import Session, SQLModel  # noqa: E402

from app import auth  # noqa: E402
from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "olive-tiger-4821"


@pytest.fixture(autouse=True)
def fresh_database():
    """Every test starts with empty tables and no login lockouts."""
    SQLModel.metadata.drop_all(engine)
    SQLModel.metadata.create_all(engine)
    auth.login_limiter.failures.clear()
    yield


def make_user(username: str, display_name: str, password: str = PASSWORD):
    with Session(engine) as db:
        return auth.create_user(db, username, display_name, password)


def login(client: TestClient, username: str, password: str = PASSWORD):
    return client.post("/api/login", json={"username": username, "password": password})


@pytest.fixture
def client():
    """The test server. One per test, so all WebSockets share one event loop."""
    with TestClient(app) as c:
        yield c


class Browser:
    """One logged-in person. Shares the test client but sends their own login cookie."""

    def __init__(self, client: TestClient, token: str, user_id: int) -> None:
        self.client = client
        self.user_id = user_id
        self.headers = {"cookie": f"{auth.SESSION_COOKIE}={token}"}

    def get(self, url: str, **kwargs):
        return self.client.get(url, headers=self.headers, **kwargs)

    def post(self, url: str, **kwargs):
        return self.client.post(url, headers=self.headers, **kwargs)

    def patch(self, url: str, **kwargs):
        return self.client.patch(url, headers=self.headers, **kwargs)

    def delete(self, url: str, **kwargs):
        return self.client.delete(url, headers=self.headers, **kwargs)

    def upload(self, url: str, data: bytes, content_type: str = "application/octet-stream"):
        return self.client.post(url, headers={**self.headers, "content-type": content_type}, content=data)

    def websocket(self, extra_headers: dict | None = None):
        return self.client.websocket_connect("/ws", headers={**self.headers, **(extra_headers or {})})


def login_as(client: TestClient, username: str, display_name: str) -> Browser:
    user = make_user(username, display_name)
    with Session(engine) as db:
        token = auth.start_session(db, user)
    return Browser(client, token, user.id)


@pytest.fixture
def logged_in(client):
    """Make more logged-in people: logged_in("omar", "Omar")."""
    return lambda username, display_name: login_as(client, username, display_name)


@pytest.fixture
def mazen(client) -> Browser:
    return login_as(client, "mazen", "Mazen")


@pytest.fixture
def mama(client) -> Browser:
    return login_as(client, "mama", "Mama")
