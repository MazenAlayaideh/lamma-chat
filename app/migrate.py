"""Brings the database up to date with Alembic. Runs on every startup; does nothing if it's current."""
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

from .database import engine

MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def alembic_config(url: str | None = None) -> Config:
    cfg = Config()
    cfg.set_main_option("script_location", str(MIGRATIONS))
    if url:
        cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return cfg


def run_migrations(url: str | None = None) -> None:
    cfg = alembic_config(url)
    tables = set(inspect(create_engine(url) if url else engine).get_table_names())
    if "alembic_version" not in tables:
        if "conversation" in tables:
            command.stamp(cfg, "head")  # tables were made directly from the models (tests)
        elif "user" in tables:
            command.stamp(cfg, "0001")  # a database from before migrations existed
    command.upgrade(cfg, "head")
