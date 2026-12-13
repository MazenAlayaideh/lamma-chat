import os
import tempfile

# Tests use their own throwaway database, never your real chat.db.
# This must be set BEFORE the app is imported.
os.environ["DATABASE_URL"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(), "test.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture
def client():
    with TestClient(app) as c:  # "with" runs startup, which creates the tables
        yield c
