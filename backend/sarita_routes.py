"""Signed Sarita call-ended webhook and truthful provider capability flags."""
import re

from fastapi import APIRouter, HTTPException, Request

from . import sarita_store
from .guest import guest_secret, reference_hash
from .sarita_calls import (
    MAX_WEBHOOK_BYTES,
    PHONE,
    WebhookError,
    agent_id,
    configured_value,
    inbound_ready,
    parse_inbound_result,
    settings,
    verify_signature,
)
from .sarita_voice import limit_setting, voice_ready

router = APIRouter()


def phone_ready(config) -> bool:
    number = configured_value(config, "SARITA_AGENT_PHONE") or configured_value(config, "VITE_SARITA_PHONE")
    return bool(PHONE.fullmatch(re.sub(r"[\s-]", "", number)))


@router.get("/api/sarita/capabilities")
def sarita_capabilities():
    """Local configuration, not a live provider probe. Outbound stays off this milestone."""
    config = settings()
    return {
        "inbound_webhook": inbound_ready(config),
        "outbound_call": False,
        "browser_voice": voice_ready(config),
        "phone": phone_ready(config),
        "limits": {
            "per_identity_per_day": limit_setting(config, "SARITA_VOICE_PER_IDENTITY_PER_DAY"),
            "max_seconds": limit_setting(config, "SARITA_VOICE_MAX_SECONDS"),
        },
    }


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

    store = sarita_store.get_store()
    # Durable dedup before any side effect: a retried delivery does nothing.
    if not store.claim_webhook(result.dedup_key):
        return {"accepted": True, "duplicate": True, "linked": False}

    linked = False
    secret = guest_secret(config)
    # Phone calls are never linked. Browser calls link only through the hashed
    # reference recorded at issuance, and only via an enabled payload field
    # (sarita_calls.ENABLED_WEB_REFERENCE_FIELDS, empty until confirmed).
    if not result.is_phone and result.web_reference and secret:
        learner = store.linked_learner_for_reference(reference_hash(secret, result.web_reference))
        if learner is not None and result.call_summary:
            recommendation = result.recommendation
            store.save_conversation_summary(
                learner, result.call_summary, list(recommendation.get("topics_discussed", [])),
                recommendation.get("recommended_lesson"),
            )
            linked = True
    # TODO(Agent 4): emit the aggregate `lesson_recommended` analytics event
    # from result.recommendation once the analytics store is merged.
    return {"accepted": True, "duplicate": False, "linked": linked}
