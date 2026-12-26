"""Signed guest tokens (contract 4.2) and the identity hashes built from them.

A guest token identifies one browser for voice limits only. It is a random ID
plus an expiry, signed with `CHARTSENSE_GUEST_SECRET`. It never names a person
and is never linked to an account.
"""
import base64
import hashlib
import hmac
import os
import secrets
import time
from collections import OrderedDict, deque
from datetime import datetime, timezone
from threading import Lock
from typing import Callable, Deque, Mapping, Optional, Tuple
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from .sarita_calls import configured_value, settings

TOKEN_PREFIX = "g1"
TOKEN_SECONDS = 30 * 24 * 3600
MIN_SECRET_LENGTH = 32
DEFAULT_ISSUES_PER_IP_PER_HOUR = 10
NO_STORE = {"Cache-Control": "no-store"}


def guest_secret(config: Mapping[str, str]) -> Optional[bytes]:
    secret = configured_value(config, "CHARTSENSE_GUEST_SECRET")
    return secret.encode("utf-8") if len(secret) >= MIN_SECRET_LENGTH else None


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _sign(secret: bytes, body: str) -> str:
    return _b64(hmac.new(secret, b"guest\0" + body.encode("ascii"), hashlib.sha256).digest())


def issue_guest_token(secret: bytes, *, now: Optional[float] = None) -> Tuple[str, int]:
    """Return (token, expiry in Unix seconds)."""
    expires = int(time.time() if now is None else now) + TOKEN_SECONDS
    body = f"{TOKEN_PREFIX}.{_b64(secrets.token_bytes(16))}.{expires}"
    return f"{body}.{_sign(secret, body)}", expires


def verify_guest_token(secret: bytes, token: str, *, now: Optional[float] = None) -> Optional[str]:
    """The guest ID for a valid, unexpired token; otherwise None."""
    if not isinstance(token, str) or len(token) > 200 or not token.isascii():
        return None
    parts = token.split(".")
    if len(parts) != 4 or parts[0] != TOKEN_PREFIX or not parts[2].isdigit():
        return None
    body = ".".join(parts[:3])
    if not hmac.compare_digest(_sign(secret, body), parts[3]):
        return None
    if int(parts[2]) < int(time.time() if now is None else now):
        return None
    return parts[1]


def _keyed_hash(secret: bytes, kind: str, value: str) -> str:
    return hmac.new(secret, f"{kind}\0{value}".encode("utf-8"), hashlib.sha256).hexdigest()


def user_identity_hash(secret: bytes, user_id: UUID) -> str:
    return _keyed_hash(secret, "user", str(user_id))


def guest_identity_hash(secret: bytes, guest_id: str) -> str:
    return _keyed_hash(secret, "guest", guest_id)


def reference_hash(secret: bytes, reference_id: str) -> str:
    """Hash of a Sarvam session reference: the only form stored for correlation."""
    return _keyed_hash(secret, "reference", reference_id)


def resolve_identity(request: Request, secret: bytes,
                     verify: Callable[[str], UUID]) -> Tuple[str, Optional[UUID]]:
    """(identity hash, signed-in learner ID) from a verified bearer token, else a guest token.

    A present but malformed or invalid bearer token is a 401 (never downgraded
    to guest). `verify` is auth.verify_access_token, passed in so callers' tests
    can replace it.
    """
    authorization = request.headers.get("authorization")
    if authorization is not None:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise HTTPException(status_code=401, detail={"code": "identity_required"}, headers=NO_STORE)
        user_id = verify(token.strip())
        return user_identity_hash(secret, user_id), user_id
    guest = verify_guest_token(secret, request.headers.get("x-chartsense-guest", ""))
    if guest is None:
        raise HTTPException(status_code=401, detail={"code": "identity_required"}, headers=NO_STORE)
    return guest_identity_hash(secret, guest), None


def client_ip(request: Request) -> str:
    # On Vercel the platform overwrites X-Forwarded-For, so its first entry is
    # the client. Elsewhere the header is client-controlled and is ignored.
    if os.environ.get("VERCEL"):
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return request.client.host if request.client else "unknown"


class IssueLimiter:
    """Sliding one-hour window per hashed IP. Process-local (see SARITA_INTEGRATION.md)."""

    def __init__(self, max_keys: int = 10000):
        self._hits: "OrderedDict[str, Deque[float]]" = OrderedDict()
        self._lock = Lock()
        self._max_keys = max_keys

    def allow(self, key: str, limit: int, *, now: Optional[float] = None) -> bool:
        current = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits.pop(key, deque())
            while hits and hits[0] <= current - 3600:
                hits.popleft()
            allowed = len(hits) < limit
            if allowed:
                hits.append(current)
            self._hits[key] = hits
            while len(self._hits) > self._max_keys:
                self._hits.popitem(last=False)
            return allowed

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


issue_limiter = IssueLimiter()
router = APIRouter()


def _limit(config: Mapping[str, str]) -> int:
    try:
        return max(1, int(configured_value(config, "CHARTSENSE_GUEST_PER_IP_PER_HOUR",
                                           str(DEFAULT_ISSUES_PER_IP_PER_HOUR))))
    except ValueError:
        return DEFAULT_ISSUES_PER_IP_PER_HOUR


@router.post("/api/sarita/guest")
def create_guest_token(request: Request):
    config = settings()
    secret = guest_secret(config)
    if secret is None:
        raise HTTPException(status_code=503, detail={"code": "guest_not_configured"}, headers=NO_STORE)
    if not issue_limiter.allow(_keyed_hash(secret, "ip", client_ip(request)), _limit(config)):
        raise HTTPException(status_code=429, detail={"code": "guest_rate_limited", "retry_after_seconds": 3600},
                            headers={**NO_STORE, "Retry-After": "3600"})
    token, expires = issue_guest_token(secret)
    expires_at = datetime.fromtimestamp(expires, timezone.utc).isoformat().replace("+00:00", "Z")
    return JSONResponse({"guest_token": token, "expires_at": expires_at}, headers=NO_STORE)
