"""Optional Supabase Auth verification. The browser's user object is never trusted."""
import os
from typing import Annotated, Optional
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from dotenv import dotenv_values
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from .db import ENV_FILE

bearer = HTTPBearer(auto_error=False)
router = APIRouter(prefix="/api", tags=["learner"])
NO_STORE = {"Cache-Control": "no-store"}


def _unavailable() -> HTTPException:
    return HTTPException(status_code=503, detail="Sign-in verification is unavailable.", headers=NO_STORE)


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail="A valid sign-in is required.",
        headers={**NO_STORE, "WWW-Authenticate": "Bearer"},
    )


def auth_config() -> tuple[str, str]:
    settings = dotenv_values(ENV_FILE)
    url = (os.environ.get("SUPABASE_URL") or settings.get("SUPABASE_URL") or "").strip().rstrip("/")
    key = (os.environ.get("SUPABASE_PUBLISHABLE_KEY") or settings.get("SUPABASE_PUBLISHABLE_KEY") or "").strip()
    # Use the project's HTTPS Auth endpoint, not arbitrary callback URLs. Never
    # send a learner's access token or API key to a redirect destination.
    try:
        parts = urlsplit(url)
        valid_url = (
            parts.scheme == "https"
            and bool(parts.hostname)
            and parts.hostname.endswith(".supabase.co")
            and not parts.username
            and not parts.password
            and parts.port in {None, 443}
            and not parts.path
            and not parts.query
            and not parts.fragment
        )
    except ValueError:
        valid_url = False
    if not valid_url or not key.startswith("sb_publishable_") or not key.isascii() or any(c.isspace() for c in key):
        raise _unavailable()
    return url, key


def verify_access_token(token: str, *, transport: Optional[httpx.BaseTransport] = None) -> UUID:
    """Verify the access token with Supabase Auth; return only the authentic subject.

    The Auth service checks the token rather than trusting client-supplied JWT
    claims. No refresh token, email, phone, or user metadata is persisted.
    """
    if not token or len(token) > 8192 or not token.isascii() or any(c.isspace() for c in token):
        raise _unauthorized()
    url, key = auth_config()
    try:
        with httpx.Client(transport=transport, timeout=8.0, follow_redirects=False) as client:
            response = client.get(
                f"{url}/auth/v1/user",
                headers={"apikey": key, "Authorization": f"Bearer {token}", "Accept": "application/json"},
            )
    except httpx.HTTPError:
        raise _unavailable() from None
    if response.status_code in {400, 401, 403}:
        raise _unauthorized()
    if response.status_code != 200:
        raise _unavailable()
    try:
        user = response.json()
        if not isinstance(user, dict):
            raise ValueError
        # Supabase anonymous sessions are not accounts for cloud sync.
        if user.get("role") != "authenticated" or user.get("is_anonymous", False):
            raise _unauthorized()
        user_id = UUID(user["id"])
        return user_id
    except (ValueError, TypeError, KeyError, AttributeError):
        raise _unavailable() from None


def optional_user(
    request: Request,
    credentials: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)],
) -> Optional[UUID]:
    if credentials is None:
        if "authorization" in request.headers:
            raise _unauthorized()
        return None
    return verify_access_token(credentials.credentials)


def require_user(user_id: Annotated[Optional[UUID], Depends(optional_user)]) -> UUID:
    if user_id is None:
        raise _unauthorized()
    return user_id


class Identity(BaseModel):
    id: UUID


@router.get("/me", response_model=Optional[Identity])
def me(response: Response, user_id: Annotated[Optional[UUID], Depends(optional_user)]):
    response.headers["Cache-Control"] = "no-store"
    return Identity(id=user_id) if user_id is not None else None
