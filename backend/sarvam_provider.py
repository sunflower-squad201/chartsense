"""Translate a ChartSense instructor message into a Sarvam chat request."""

import os
from pathlib import Path
from typing import Optional

import httpx
from dotenv import dotenv_values
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

# The conversational variant runs without reasoning. sarvam-105b spent the whole token budget
# reasoning over chart context and returned no text, and takes seconds instead of under one.
MODEL = "sarvam-105b-conversations"
ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
SYSTEM_MESSAGE = (
    "You are Sarita, the guide in ChartSense, a chart-reading simulator for complete beginners. "
    "Prices are fictional unless the context says they are real. Answer the learner's question in plain words a beginner understands, "
    "in at most three short sentences, as plain text without markdown or lists. "
    "Reply in the language and script of the learner's latest message: English gets English, "
    "Hinglish in Latin letters gets Hinglish, Hindi in Devanagari gets Hindi, and so on. "
    "Never say or hint what price will do next and never describe days the learner has not uncovered: "
    "if asked, invite them to examine visible evidence without predicting an outcome. Refer to a learner line only when the context explicitly includes one. Never invent an indicator, chart feature, annotation or event. If no chart is visible, offer a general explanation or ask for clarification. "
    "No investment advice or trade recommendations."
)


class ProviderError(Exception):
    """A safe description of a provider failure."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def api_key() -> str:
    """The server-side Sarvam key, from the environment or the repository's `.env`."""
    key = os.environ.get("SARVAM_API_KEY")
    if key is None:
        key = dotenv_values(ENV_FILE, interpolate=False).get("SARVAM_API_KEY")
    key = (key or "").strip()
    if not key:
        raise ProviderError("not_configured", "The instructor is missing its server credential.")
    return key


def provider_error(error: Exception) -> ProviderError:
    """Map an SDK or network failure to a stable error that never carries the provider's body."""
    if isinstance(error, ProviderError):
        return error
    if isinstance(error, ApiError):
        status = error.status_code
        if status is not None and 200 <= status < 300:
            return ProviderError("provider_payload", "Sarvam returned an unreadable response.")
        if status in (401, 403):
            return ProviderError("provider_auth", "Sarvam rejected the server credential.")
        if status == 402:
            return ProviderError("provider_credits", "The Sarvam account needs credits.")
        if status == 429:
            return ProviderError("provider_rate_limit", "Sarvam is rate limiting the instructor.")
        return ProviderError("provider_error", "Sarvam could not complete the request.")
    if isinstance(error, httpx.TimeoutException):
        return ProviderError("provider_timeout", "The Sarvam request timed out.")
    if isinstance(error, httpx.RequestError):
        return ProviderError("provider_network", "The instructor could not reach Sarvam.")
    return ProviderError("provider_payload", "Sarvam returned an unreadable response.")


def generate_reply(
    message: str, *, context: Optional[str] = None, transport: Optional[httpx.BaseTransport] = None
) -> str:
    """Ask Sarvam for an instructor reply. `context` describes only what the learner can already see."""
    key = api_key()
    try:
        with httpx.Client(transport=transport, timeout=30.0, follow_redirects=False) as http_client:
            client = SarvamAI(api_subscription_key=key, timeout=30.0, httpx_client=http_client)
            response = client.chat.completions_v2(
                model=MODEL,
                messages=[
                    {"role": "system", "content": SYSTEM_MESSAGE + (f"\n\n{context}" if context else "")},
                    {"role": "user", "content": message},
                ],
                max_tokens=2000,
                reasoning_effort=None,
                stream=False,
                request_options={"max_retries": 0},
            )
        choice = response.choices[0] if response.choices else None
        content = choice.message.content if choice and choice.message else None
    except (ApiError, httpx.TimeoutException, httpx.RequestError, ValueError, AttributeError, TypeError, KeyError) as error:
        raise provider_error(error) from None

    if not isinstance(content, str) or not content.strip():
        raise ProviderError("provider_empty", "Sarvam returned no instructor text.")

    return content.strip().replace(key, "[redacted]")
