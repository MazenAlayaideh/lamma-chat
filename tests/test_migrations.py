"""The database upgrades (Alembic) keep everyone's data and match the code."""
import importlib.util
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from alembic import command
from sqlalchemy import create_engine, text
from sqlmodel import SQLModel

from app.migrate import alembic_config, run_migrations

OLD_SCHEMA = '''
from datetime import datetime
from sqlalchemy import DateTime
from sqlmodel import Field, SQLModel

class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    username: str = Field(unique=True, index=True, max_length=30)
    display_name: str = Field(max_length=30)
    password_hash: str
    created_at: datetime = Field(sa_type=DateTime(timezone=True))

class LoginSession(SQLModel, table=True):
    token_hash: str = Field(primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(sa_type=DateTime(timezone=True))
    expires_at: datetime = Field(sa_type=DateTime(timezone=True))

class Message(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    sender: str = Field(max_length=30)
    text: str = Field(max_length=2000)
    created_at: datetime = Field(sa_type=DateTime(timezone=True))
'''


def temp_url() -> str:
    return "sqlite:///" + os.path.join(tempfile.mkdtemp(), "db.sqlite")


def build_old_database(url: str) -> None:
    """A database exactly like the one deployed before chats and groups existed."""
    path = Path(tempfile.mkdtemp()) / "old_models.py"
    path.write_text(OLD_SCHEMA)
    spec = importlib.util.spec_from_file_location("old_models", path)
    module = importlib.util.module_from_spec(spec)
    real = SQLModel.metadata
    SQLModel.metadata = type(real)()
    try:
        spec.loader.exec_module(module)
        engine = create_engine(url)
        SQLModel.metadata.create_all(engine)
    finally:
        SQLModel.metadata = real
    now = datetime.now(timezone.utc)
    with engine.begin() as c:
        c.execute(text('INSERT INTO "user" (username, display_name, password_hash, created_at) VALUES '
                       "('mazen', 'Mazen', 'h1', :n), ('mama', 'Mama', 'h2', :n)"), {"n": now})
        c.execute(text("INSERT INTO message (user_id, sender, text, created_at) VALUES "
                       "(1, 'Mazen', 'Hioii', :n), (2, 'Mama', 'heloo', :n)"), {"n": now})
        c.execute(text("INSERT INTO loginsession (token_hash, user_id, created_at, expires_at) VALUES ('t', 1, :n, :n)"), {"n": now})


def test_a_new_database_matches_the_code():
    url = temp_url()
    run_migrations(url)
    command.check(alembic_config(url))  # fails if a model changed without a migration


def test_upgrading_the_live_database_keeps_everything():
    url = temp_url()
    build_old_database(url)
    run_migrations(url)
    run_migrations(url)  # running again changes nothing
    command.check(alembic_config(url))
    with create_engine(url).connect() as c:
        assert c.execute(text('SELECT username FROM "user" ORDER BY id')).scalars().all() == ["mazen", "mama"]
        assert c.execute(text("SELECT count(*) FROM loginsession")).scalar() == 1  # nobody is logged out
        family = c.execute(text("SELECT id, kind, title FROM conversation")).one()
        assert family.kind == "group" and family.title == "العيلة"
        assert c.execute(text("SELECT user_id FROM member ORDER BY user_id")).scalars().all() == [1, 2]
        assert c.execute(text("SELECT DISTINCT conversation_id FROM message")).scalars().all() == [family.id]
        # old messages don't show up as unread
        assert c.execute(text("SELECT DISTINCT last_read_id FROM member")).scalars().all() == [2]
        # old messages are text messages, and nothing has a file
        assert c.execute(text("SELECT DISTINCT kind FROM message")).scalars().all() == ["text"]
        assert c.execute(text("SELECT count(*) FROM mediafile")).scalar() == 0
        assert c.execute(text("SELECT version_num FROM alembic_version")).scalar() == "0003"
