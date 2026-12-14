"""Database connection.

Locally this uses a SQLite file (lamma.db). In Docker it uses PostgreSQL. Only the
DATABASE_URL environment variable changes - the rest of the code stays the same.
"""
import os

from sqlmodel import Session, create_engine

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./lamma.db")

# Hosting providers often give "postgres://..." - tell SQLAlchemy to use the psycopg driver.
for prefix in ("postgres://", "postgresql://"):
    if DATABASE_URL.startswith(prefix):
        DATABASE_URL = "postgresql+psycopg://" + DATABASE_URL[len(prefix):]

if DATABASE_URL.startswith("sqlite"):
    # Allow the connection to be used from FastAPI's worker threads.
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
else:
    engine = create_engine(
        DATABASE_URL,
        # Test a pooled connection before using it: hosted databases like Neon go to
        # sleep when idle and drop connections.
        pool_pre_ping=True,
        # Don't use server-side prepared statements, so it also works through
        # connection poolers like PgBouncer (Neon's "pooled" connection string).
        connect_args={"prepare_threshold": None},
    )


def create_tables() -> None:
    """Upgrade the database to the newest structure (Alembic migrations)."""
    from .migrate import run_migrations

    run_migrations()


def get_session():
    """Gives each HTTP request its own database session, closed automatically."""
    with Session(engine) as session:
        yield session
