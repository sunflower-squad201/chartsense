"""Lazy PostgreSQL setup; importing the app never opens a database connection."""
import os
from functools import lru_cache
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.pool import NullPool

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


def database_url() -> URL:
    raw = os.environ.get("DATABASE_URL") or dotenv_values(ENV_FILE).get("DATABASE_URL")
    if not raw:
        raise RuntimeError("DATABASE_URL is not configured.")
    try:
        url = make_url(raw)
    except (ArgumentError, ValueError):
        raise RuntimeError("DATABASE_URL must be a valid PostgreSQL URI.") from None
    if url.get_backend_name() not in {"postgresql", "postgres"} or not url.host or not url.username or not url.password:
        raise RuntimeError("DATABASE_URL must include PostgreSQL host, username and password.")
    url = url.set(drivername="postgresql+psycopg")
    # Default to encrypted transport; allow stricter certificate verification.
    sslmode = url.query.get("sslmode", "require")
    if sslmode not in {"require", "verify-ca", "verify-full"}:
        raise RuntimeError("DATABASE_URL must require TLS.")
    return url.update_query_dict({"sslmode": sslmode})


@lru_cache(maxsize=1)
def get_engine():
    url = database_url()
    connect_args = {"connect_timeout": 10}
    if url.port == 6543:
        # Supabase's transaction pooler hands each transaction to any server connection,
        # so server-side prepared statements would collide. psycopg: never prepare.
        connect_args["prepare_threshold"] = None
    if os.environ.get("VERCEL"):
        # Serverless instances come and go; the pooler does the pooling. Hold nothing open.
        return create_engine(url, poolclass=NullPool, connect_args=connect_args, hide_parameters=True)
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=3,
        max_overflow=2,
        connect_args=connect_args,
        hide_parameters=True,
    )


def check_database() -> bool:
    with get_engine().connect() as connection:
        return connection.execute(text("SELECT 1")).scalar_one() == 1


if __name__ == "__main__":
    try:
        print("Database connection: OK" if check_database() else "Database connection: failed")
    except Exception as exc:
        # Never print the URL, password, or unfiltered provider error.
        print(f"Database connection: failed ({type(exc).__name__})")
        raise SystemExit(1)
