"""Database connection.

Locally this uses a SQLite file (chat.db). Later, to use PostgreSQL, only the
DATABASE_URL environment variable changes - the rest of the code stays the same.
"""
import os

from sqlmodel import Session, SQLModel, create_engine

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./chat.db")

# SQLite only: allow the connection to be used from FastAPI's worker threads.
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args)


def create_tables() -> None:
    SQLModel.metadata.create_all(engine)


def get_session():
    """Gives each HTTP request its own database session, closed automatically."""
    with Session(engine) as session:
        yield session
