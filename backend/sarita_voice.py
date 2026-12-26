"""Browser voice session issuance for the official Sarvam Web SDK (contract 4.1).

The SDK (`@sarvam/voice-agents-sdk`, `SocketManager.getSignedUrl`) requests
`{baseUrl}orgs/{org}/workspaces/{ws}/apps/{app}/url` with GET and expects
`{"url", "reference_id"}`. With `baseUrl` set to `/api/sarita/voice/` that
request reaches this route. Every ID in the browser's path and query, and the
`X-API-Key` header it sends, is ignored: the server uses its own configuration
and the Voice Agents API key never leaves the backend.

Failure policy: a refused reservation never calls Sarvam. If Sarvam fails after
a reservation, the reservation stays counted (it is not released). A timeout
can still have opened a billable provider session, and keeping the count stops
a failing provider from being retried without bound. The SDK surfaces the 502
and the learner is offered the text instructor.
"""
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Mapping, Optional, Tuple
from urllib.parse import quote, urlsplit
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from . import sarita_store
from .auth import verify_access_token
from .guest import guest_identity_hash, guest_secret, reference_hash, user_identity_hash, verify_guest_token
from .sarita_calls import IDENTIFIER, agent_id, configured_value, settings

PROVIDER_BASE = "https://apps.sarvam.ai/api/app-runtime/"
PROVIDER_TIMEOUT = 10.0
DEFAULTS = {"SARITA_VOICE_PER_IDENTITY_PER_DAY": 3, "SARITA_VOICE_GLOBAL_PER_DAY": 100, "SARITA_VOICE_MAX_SECONDS": 480}
NO_STORE = {"Cache-Control": "no-store"}
MAX_PROVIDER_BYTES = 16 * 1024
WS_URL_MAX = 4096


@dataclass(frozen=True)
class VoiceConfig:
    org_id: str
    workspace_id: str
    app_id: str
    app_version: int
    secret: bytes = field(repr=False)
    api_key: str = field(repr=False)


def limit_setting(config: Mapping[str, str], name: str) -> int:
    try:
        value = int(configured_value(config, name, str(DEFAULTS[name])))
        return value if value > 0 else DEFAULTS[name]
    except ValueError:
        return DEFAULTS[name]


def voice_config(config: Mapping[str, str]) -> Optional[VoiceConfig]:
    """Every server setting the route needs, or None when any is missing or invalid."""
    ids = [configured_value(config, "SARITA_ORG_ID"), configured_value(config, "SARITA_WORKSPACE_ID"), agent_id(config)]
    key = configured_value(config, "SARITA_VOICE_AGENTS_API_KEY")
    secret = guest_secret(config)
    version = configured_value(config, "SARITA_APP_VERSION")
    if not (all(ids) and key and secret and version.isdigit() and int(version) >= 1):
        return None
    if any(not IDENTIFIER.fullmatch(value) or "/" in value for value in ids):
        return None
    if not key.isascii() or any(c.isspace() for c in key):
        return None
    return VoiceConfig(ids[0], ids[1], ids[2], int(version), secret, key)


def voice_ready(config: Mapping[str, str]) -> bool:
    """Settings present and a store that may enforce limits in this environment."""
    if voice_config(config) is None:
        return False
    store = sarita_store.get_store()
    return sarita_store.store_is_durable(store) or sarita_store.memory_store_allowed(config)


def seconds_until_next_utc_day(now: Optional[datetime] = None) -> int:
    current = now or datetime.now(timezone.utc)
    tomorrow = datetime.combine(current.date() + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
    return max(1, int((tomorrow - current).total_seconds()))


def _identity(request: Request, voice: VoiceConfig) -> Tuple[str, Optional[UUID]]:
    """(identity hash, signed-in learner ID). A present but invalid bearer is a 401."""
    authorization = request.headers.get("authorization")
    if authorization is not None:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token:
            raise HTTPException(status_code=401, detail={"code": "identity_required"}, headers=NO_STORE)
        user_id = verify_access_token(token.strip())
        return user_identity_hash(voice.secret, user_id), user_id
    guest = verify_guest_token(voice.secret, request.headers.get("x-chartsense-guest", ""))
    if guest is None:
        raise HTTPException(status_code=401, detail={"code": "identity_required"}, headers=NO_STORE)
    return guest_identity_hash(voice.secret, guest), None


def provider_transport() -> Optional[httpx.BaseTransport]:
    """Tests replace this with an httpx.MockTransport. Production uses the default."""
    return None


def _provider_error() -> HTTPException:
    return HTTPException(status_code=502, detail={"code": "voice_provider_error"}, headers=NO_STORE)


def request_signed_url(voice: VoiceConfig, identity_hash: str) -> Tuple[str, str]:
    """One GET to Sarvam's fixed origin. Returns (signed wss URL, reference ID)."""
    url = (
        PROVIDER_BASE + "orgs/" + quote(voice.org_id, safe="") + "/workspaces/" + quote(voice.workspace_id, safe="")
        + "/apps/" + quote(voice.app_id, safe="") + "/url"
    )
    params = {
        "interaction_type": "call",
        "version": str(voice.app_version),
        # A keyed hash, never an email or account ID. Note: the SDK also appends
        # its own user_identifier to the WebSocket URL; that value is browser-set.
        "user_identifier": identity_hash[:32],
        "user_identifier_type": "custom",
    }
    try:
        with httpx.Client(timeout=PROVIDER_TIMEOUT, transport=provider_transport(), follow_redirects=False) as client:
            response = client.get(url, params=params, headers={"X-API-Key": voice.api_key, "Accept": "application/json"})
            if response.status_code != 200 or len(response.content) > MAX_PROVIDER_BYTES:
                raise _provider_error()
            data = response.json()
    except (httpx.HTTPError, ValueError):
        raise _provider_error() from None
    signed = data.get("url") if isinstance(data, dict) else None
    reference = data.get("reference_id") if isinstance(data, dict) else None
    if not isinstance(signed, str) or not isinstance(reference, str) or not IDENTIFIER.fullmatch(reference):
        raise _provider_error()
    try:
        parts = urlsplit(signed)
    except ValueError:
        raise _provider_error() from None
    if parts.scheme != "wss" or not parts.hostname or len(signed) > WS_URL_MAX:
        raise _provider_error()
    return signed, reference


router = APIRouter()


@router.get("/api/sarita/voice/orgs/{org}/workspaces/{ws}/apps/{app}/url")
def issue_voice_session(request: Request, org: str, ws: str, app: str):
    # org, ws, app and every query value are intentionally unused.
    config = settings()
    voice = voice_config(config)
    if voice is None or not voice_ready(config):
        raise HTTPException(status_code=503, detail={"code": "voice_not_configured"}, headers=NO_STORE)
    identity_hash, learner_id = _identity(request, voice)

    store = sarita_store.get_store()
    today: date = datetime.now(timezone.utc).date()
    reservation = store.reserve_voice_session(
        identity_hash,
        limit_setting(config, "SARITA_VOICE_PER_IDENTITY_PER_DAY"),
        limit_setting(config, "SARITA_VOICE_GLOBAL_PER_DAY"),
        today,
    )
    if not reservation.ok or reservation.row_id is None:
        retry = seconds_until_next_utc_day()
        code = "voice_limit_global" if reservation.reason == "global" else "voice_limit_identity"
        return JSONResponse({"code": code, "retry_after_seconds": retry}, status_code=429,
                            headers={**NO_STORE, "x-retry-after": str(retry)})

    signed, reference = request_signed_url(voice, identity_hash)
    # The store records learner_id only if the learner is opted into history.
    store.complete_voice_session(reservation.row_id, reference_hash(voice.secret, reference), learner_id)
    return JSONResponse({"url": signed, "reference_id": reference}, headers=NO_STORE)


def max_seconds(config: Mapping[str, str]) -> int:
    return limit_setting(config, "SARITA_VOICE_MAX_SECONDS")

