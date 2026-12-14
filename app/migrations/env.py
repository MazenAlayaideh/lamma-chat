"""Alembic runs this to upgrade the database. The app calls it on startup (app/migrate.py)."""
from alembic import context
from sqlalchemy import create_engine
from sqlmodel import SQLModel

from app import models  # noqa: F401  (registers every table)
from app.database import engine as app_engine

config = context.config
url = config.get_main_option("sqlalchemy.url")  # only set by tests; normally the app's DATABASE_URL

connectable = create_engine(url) if url else app_engine
with connectable.connect() as connection:
    context.configure(
        connection=connection,
        target_metadata=SQLModel.metadata,
        render_as_batch=True,  # lets SQLite change existing tables too
    )
    with context.begin_transaction():
        context.run_migrations()
