"""Vercel entry point: the whole FastAPI app as one Python function (see vercel.json rewrites)."""
from backend.app import app  # noqa: F401
