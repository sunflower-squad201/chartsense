"""Single-origin production entry point; the original API remains usable on its own."""
import os
from pathlib import Path
from typing import Optional

from fastapi import FastAPI
from starlette.staticfiles import StaticFiles

from .app import app

DEFAULT_DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"


def mount_frontend(application: FastAPI, directory: Optional[Path] = None) -> None:
    """Mount compiled files after existing API routes, never source or secret files."""
    dist = directory or Path(os.environ.get("CHARTSENSE_FRONTEND_DIR", str(DEFAULT_DIST)))
    if not (dist / "index.html").is_file():
        raise RuntimeError("Frontend production build missing. Run npm run build in frontend/ first.")
    # The application has no client-side pathname router: OAuth returns to /.
    # Do not serve index.html for unknown API endpoints.
    application.mount("/", StaticFiles(directory=dist, html=True), name="frontend")


mount_frontend(app)
