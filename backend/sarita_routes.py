"""Signed Sarita inbound endpoint and truthful provider capability flags."""
from collections import OrderedDict
from threading import Lock
import time

from fastapi import APIRouter, HTTPException, Request

from .sarita_calls import (
    MAX_WEBHOOK_BYTES,
    REPLAY_SECONDS,
    WebhookError,
    agent_id,
    configured_value,
    inbound_ready,
    parse_inbound_result,
    settings,
    verify_signature,
)

router = APIRouter()

# A bounded, process-local replay cache. Only hashed IDs are kept; no phone
# numbers, transcript, summary, recording URL, or topic values are stored.
# A future DB-enabled linked delivery must deduplicate persistently.
_seen = OrderedDict()
_seen_lock = Lock()
MAX_SEEN = 4096


def _seen_before(key: str) -> bool:
    now = time.monotonic()
    with _seen_lock:
        while _seen and next(iter(_seen.values())) < now - REPLAY_SECONDS * 2:
            _seen.popitem(last=False)
        if key in _seen:
            return True
        _seen[key] = now
        while len(_seen) > MAX_SEEN:
            _seen.popitem(last=False)
    return False


@router.get("/api/sarita/capabilities")
def sarita_capabilities():
    """Never advertise raw outbound or browser voice before safe integration."""
    return {"inbound_webhook": inbound_ready(settings()), "outbound_call": False, "browser_voice": False}


@router.post("/api/webhooks/sarvam/call-ended")
async def sarita_call_ended(request: Request):
    config = settings()
    if not inbound_ready(config):
        raise HTTPException(status_code=503, detail={"code": "sarita_webhook_not_configured"})
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_WEBHOOK_BYTES:
            raise HTTPException(status_code=413, detail={"code": "webhook_body_too_large"})
        body.extend(chunk)
    raw = bytes(body)
    try:
        verify_signature(
            configured_value(config, "SARITA_WEBHOOK_SECRET"),
            request.headers.get("Sarvam-Timestamp", ""),
            request.headers.get("Sarvam-Signature", ""),
            raw,
        )
    except WebhookError:
        # Do not echo provider data, signatures or secrets.
        raise HTTPException(status_code=401, detail={"code": "invalid_webhook_signature"}) from None
    try:
        result = parse_inbound_result(
            raw,
            expected_agent=agent_id(config),
            expected_deployment=configured_value(config, "SARITA_DEPLOYMENT_ID"),
        )
    except WebhookError:
        raise HTTPException(status_code=400, detail={"code": "unexpected_webhook_payload"}) from None
    duplicate = _seen_before(result.dedup_key)
    # There is no authenticated learner correlation for a plain inbound call.
    # Drop the transient projection; do not attach a result to any account.
    return {"accepted": True, "duplicate": duplicate, "linked": False}
