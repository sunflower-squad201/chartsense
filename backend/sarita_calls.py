"""Verified Sarvam Voice Agents contracts, separate from the speech/chat APIs.

No public outbound route is exposed in this version. The outbound adapter is for
a future ownership-verified, consented and rate-limited caller.
"""
import hashlib
import hmac
import json
import math
import os
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping, Optional, Tuple
from urllib.parse import quote

import httpx
from dotenv import dotenv_values

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
MAX_WEBHOOK_BYTES = 2 * 1024 * 1024
REPLAY_SECONDS = 300
PHONE = re.compile(r"^\+[1-9][0-9]{7,14}$")
SIGNATURE = re.compile(r"sha256=[0-9a-f]{64}")
TIMESTAMP = re.compile(r"[0-9]{1,12}")
IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}")


class CallConfigurationError(Exception):
    pass


class CallProviderError(Exception):
    pass


class WebhookError(Exception):
    pass


def settings() -> Mapping[str, str]:
    """Only read configuration; never print secrets."""
    local = dotenv_values(ENV_FILE, interpolate=False)
    return {**{k: v for k, v in local.items() if v is not None}, **os.environ}


def configured_value(config: Mapping[str, str], name: str, default: str = "") -> str:
    return (config.get(name, default) or "").strip()


def agent_id(config: Mapping[str, str]) -> str:
    return configured_value(config, "SARITA_AGENT_ID")


def inbound_ready(config: Mapping[str, str]) -> bool:
    return bool(
        configured_value(config, "SARITA_WEBHOOK_SECRET").startswith("whsec_")
        and configured_value(config, "SARITA_DEPLOYMENT_ID")
        and agent_id(config)
    )


def verify_signature(secret: str, timestamp: str, signature: str, body: bytes, *, now: Optional[float] = None) -> None:
    """Verify Sarvam's signed saved webhook before parsing the original bytes."""
    if not (secret.startswith("whsec_") and len(body) <= MAX_WEBHOOK_BYTES):
        raise WebhookError("invalid_webhook")
    if not TIMESTAMP.fullmatch(timestamp) or not SIGNATURE.fullmatch(signature):
        raise WebhookError("invalid_signature")
    current = time.time() if now is None else now
    if abs(current - int(timestamp)) > REPLAY_SECONDS:
        raise WebhookError("expired_signature")
    expected = "sha256=" + hmac.new(
        secret.encode("utf-8"), timestamp.encode("ascii") + b"." + body, hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise WebhookError("invalid_signature")


# Payload fields that might carry the browser session's reference ID. Sarvam's
# webhook documentation lists no such field and does not say the call-ended
# webhook fires for Web SDK sessions (docs/SARITA_INTEGRATION.md). Candidates:
#   "reference_id"   - the value the signed-URL endpoint returns (not documented in payloads)
#   "interaction_id" - documented payload field; the SDK learns it only after the
#                      WebSocket start acknowledgement, and whether it equals
#                      reference_id is unconfirmed.
# Linking stays disabled (empty tuple) until a real, redacted web-session delivery
# shows which field matches the reference recorded at issuance.
CANDIDATE_WEB_REFERENCE_FIELDS: Tuple[str, ...] = ("reference_id", "interaction_id")
ENABLED_WEB_REFERENCE_FIELDS: Tuple[str, ...] = ()


@dataclass(frozen=True)
class InboundCallResult:
    # A replay marker (hash), not an identifier for fetching recordings.
    dedup_key: str
    duration_seconds: int
    briefing_delivered: Optional[bool]
    lesson_ids: Tuple[str, ...]
    # Validated section 2 object built from Sarita's output variables.
    recommendation: Mapping[str, Any] = field(default_factory=dict, repr=False)
    # Sanitised (section 3 rules) and only ever stored for an opted-in, linked learner.
    call_summary: str = field(default="", repr=False)
    is_phone: bool = True
    # Raw candidate reference from an enabled field. Hashed before any lookup; never stored.
    web_reference: Optional[str] = field(default=None, repr=False)


def _lesson_ids(concepts: Tuple[str, ...]) -> Tuple[str, ...]:
    from .recommend import CONCEPT_LESSON
    result = []
    for concept in concepts:
        lesson = CONCEPT_LESSON[concept]
        if lesson not in result:
            result.append(lesson)
    return tuple(result)


def _web_reference(data: Mapping[str, Any]) -> Optional[str]:
    for name in ENABLED_WEB_REFERENCE_FIELDS:
        value = data.get(name)
        if isinstance(value, str) and IDENTIFIER.fullmatch(value):
            return value
    return None


BRIEFING_VALUES = {"true": True, "yes": True, "false": False, "no": False}


def briefing_value(value: Any) -> Optional[bool]:
    """Sarita reports `briefing_delivered` as "yes"/"no" (live agent) or "true"/"false"; JSON booleans too."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return BRIEFING_VALUES.get(value.strip().lower())
    return None


def parse_inbound_result(body: bytes, *, expected_agent: str, expected_deployment: str) -> InboundCallResult:
    """Call after verification only; return a safe projection.

    Raw transcript, recording URLs and phone numbers are never copied. Output
    variables go through the shared recommendation validator. Phone calls are
    never linked to an account (contract section 6).
    """
    from .recommend import MAX_SUMMARY, MAX_TOPICS, concept_ids, safe_text, validate_recommendation
    try:
        data = json.loads(body)
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise WebhookError("invalid_payload") from None
    if not isinstance(data, dict):
        raise WebhookError("invalid_payload")
    if data.get("app_id") != expected_agent or data.get("deployment_id") != expected_deployment:
        raise WebhookError("unexpected_deployment")
    interaction = data.get("interaction_id")
    if not isinstance(interaction, str) or not IDENTIFIER.fullmatch(interaction):
        raise WebhookError("invalid_payload")
    duration = data.get("duration", 0.0)
    if (
        isinstance(duration, bool)
        or not isinstance(duration, (int, float))
        or not 0 <= duration <= 86400
        or not math.isfinite(duration)
    ):
        raise WebhookError("invalid_payload")
    final = data.get("final_agent_variables")
    output = data.get("output_agent_variables")
    # Neither dict is ever stored; read allowlisted typed values only.
    reported = {**(final if isinstance(final, dict) else {}), **(output if isinstance(output, dict) else {})}
    brief = briefing_value(reported.get("briefing_delivered"))
    # Sarita's live agent (version 6) reports topics as `topics_asked`; the
    # proposed `topics_discussed` is accepted too, and wins when both exist.
    if reported.get("topics_discussed") in (None, "", []) and reported.get("topics_asked") not in (None, ""):
        reported = {**reported, "topics_discussed": reported.get("topics_asked")}
    recommendation = validate_recommendation(reported)
    # Output variables carry no confidence; a named lesson from the full call is "medium".
    recommendation["confidence"] = "medium" if recommendation["recommended_lesson"] else "low"
    topics = tuple(concept_ids(reported.get("topics_discussed"), MAX_TOPICS))
    phone = data.get("user_phone_number")
    is_phone = isinstance(phone, str) and bool(phone.strip())
    digest = hashlib.sha256(f"{expected_agent}\0{expected_deployment}\0{interaction}".encode("utf-8")).hexdigest()
    return InboundCallResult(
        digest, round(duration), brief, _lesson_ids(topics),
        recommendation=recommendation,
        call_summary=safe_text(reported.get("call_summary"), MAX_SUMMARY),
        is_phone=is_phone,
        web_reference=None if is_phone else _web_reference(data),
    )


@dataclass(frozen=True)
class OutboundConfig:
    org_id: str
    workspace_id: str
    app_id: str
    app_version: int
    connection_id: str
    agent_phone_number: str
    # Avoid leaking an API key through dataclass repr.
    api_key: str = field(repr=False)

    @classmethod
    def from_settings(cls, config: Mapping[str, str]):
        required = {k: configured_value(config, k) for k in (
            "SARITA_ORG_ID", "SARITA_WORKSPACE_ID", "SARITA_APP_VERSION",
            "SARITA_CONNECTION_ID", "SARITA_AGENT_PHONE", "SARITA_VOICE_AGENTS_API_KEY",
        )}
        if not all(required.values()):
            raise CallConfigurationError("Voice Agents outbound credentials are not configured.")
        try:
            version = int(required["SARITA_APP_VERSION"])
            if version < 1 or not PHONE.fullmatch(required["SARITA_AGENT_PHONE"]):
                raise ValueError
            ids = [required["SARITA_ORG_ID"], required["SARITA_WORKSPACE_ID"], agent_id(config), required["SARITA_CONNECTION_ID"]]
            if any(not IDENTIFIER.fullmatch(value) for value in ids):
                raise ValueError
        except ValueError:
            raise CallConfigurationError("Voice Agents outbound settings are invalid.") from None
        return cls(ids[0], ids[1], ids[2], version, ids[3], required["SARITA_AGENT_PHONE"],
                   required["SARITA_VOICE_AGENTS_API_KEY"])


def initiate_verified_outbound(
    config: OutboundConfig, *, verified_recipient: str, consented: bool,
    transport: Optional[httpx.BaseTransport] = None,
) -> str:
    """Send exactly one provider request for a previously verified recipient.

    Caller must verify the recipient owns the number, establish explicit consent,
    and enforce durable idempotency/rate limits before invoking this adapter.
    Never retry on an ambiguous response, because it might already be ringing.
    The provider's documented instant-outbound webhook is unsigned, so we do
    not attach one or consume it; signed completion must be verified separately.
    """
    if consented is not True or not PHONE.fullmatch(verified_recipient):
        raise ValueError("Verified recipient and call consent required.")
    url = (
        "https://apps.sarvam.ai/api/outbounds/v1/orgs/"
        + quote(config.org_id, safe="") + "/workspaces/"
        + quote(config.workspace_id, safe="") + "/outbounds"
    )
    body = {
        "app_config": {
            "app_id": config.app_id,
            "app_version": config.app_version,
            "connection_config": {
                "connection_id": config.connection_id,
                "agent_phone_number": config.agent_phone_number,
            },
        },
        "user_config": {"user_phone_number": verified_recipient},
    }
    try:
        with httpx.Client(timeout=15, transport=transport, follow_redirects=False) as client:
            response = client.post(url, headers={"X-API-Key": config.api_key}, json=body)
        if response.status_code != 200:
            raise CallProviderError("Sarvam did not accept the outbound request.")
        payload = response.json()
        attempt = payload.get("attempt_id") if isinstance(payload, dict) else None
        if not isinstance(attempt, str) or not IDENTIFIER.fullmatch(attempt):
            raise CallProviderError("Sarvam returned an invalid attempt identifier.")
        return attempt
    except (httpx.HTTPError, ValueError, TypeError):
        raise CallProviderError("Outbound request failed; do not retry automatically.") from None
