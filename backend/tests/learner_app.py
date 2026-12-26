"""Shared fixture: the learner and analytics routers with mocked Supabase Auth and a given engine.

Not a test module itself (the runner only loads test_*.py).
"""
import os
from functools import partial
from unittest.mock import patch
from uuid import UUID

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend import analytics_store, auth, progress
from backend.db_models import Base

USER_A = UUID("00000000-0000-0000-0000-00000000000a")
USER_B = UUID("00000000-0000-0000-0000-00000000000b")
TOKENS = {"token-a": USER_A, "token-b": USER_B}
ENV = {"SUPABASE_URL": "https://test-project.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test"}


def sqlite_engine():
    """In-memory SQLite with the auth and chartsense schemas attached and foreign keys on."""
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def attach_schemas(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("ATTACH DATABASE ':memory:' AS auth")
        cursor.execute("ATTACH DATABASE ':memory:' AS chartsense")
        cursor.close()

    Base.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(Base.metadata.tables["auth.users"].insert(), [{"id": USER_A}, {"id": USER_B}])
    return engine


class LearnerAppMixin:
    """Call `start_app(engine)` from setUp."""

    def start_app(self, engine):
        self.engine = engine
        env = patch.dict(os.environ, ENV)
        env.start()
        self.addCleanup(env.stop)
        self.app = FastAPI()
        for module in (auth, progress, analytics_store):
            self.app.include_router(module.router)
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

        def session_override():
            with Session(engine, expire_on_commit=False) as db:
                yield db

        def handler(request):
            user = TOKENS.get(request.headers["authorization"].removeprefix("Bearer "))
            if user is None:
                return httpx.Response(401, json={})
            return httpx.Response(200, json={"id": str(user), "role": "authenticated"})

        self.app.dependency_overrides[progress.get_db_session] = session_override
        real = partial(auth.verify_access_token, transport=httpx.MockTransport(handler))
        verifier = patch("backend.auth.verify_access_token", side_effect=real)
        verifier.start()
        self.addCleanup(verifier.stop)

    @staticmethod
    def as_user(token="token-a"):
        return {"Authorization": f"Bearer {token}"}
