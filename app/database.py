"""Database connection.

Locally this uses a SQLite file (lamma.db). In Docker it uses PostgreSQL. Only the
DATABASE_URL environment variable changes - the rest of the code stays the same.
"""
import os

from sqlmodel import Session, SQLModel, create_engine

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./lamma.db")

# Hosting providers often give "postgres://..." - tell SQLAlchemy to use the psycopg driver.
for prefix in ("postgres://", "postgresql://"):
    if DATABASE_URL.startswith(prefix):
        DATABASE_URL = "postgresql+psycopg://" + DATABASE_URL[len(prefix):]

if DATABASE_URL.startswith("sqlite"):
    # Allow the connection to be used from FastAPI's worker threads.
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
else:
    # pool_pre_ping: test a pooled connection before using it, in case the database restarted.
    engine = create_engine(DATABASE_URL, pool_pre_ping=True)


def create_tables() -> None:
    from . import models  # noqa: F401  (makes sure every table is registered)

    SQLModel.metadata.create_all(engine)


def get_session():
    """Gives each HTTP request its own database session, closed automatically."""
    with Session(engine) as session:
        yield session
