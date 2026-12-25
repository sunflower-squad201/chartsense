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
    "You are Sense, the instructor in ChartSense, a chart-reading simulator for complete beginners. "
    "Prices are fictional. Answer the learner's question in plain words a beginner understands, "
    "in at most three short sentences, as plain text without markdown or lists. "
    "Reply in the language and script of the learner's latest message: English gets English, "
    "Hinglish in Latin letters gets Hinglish, Hindi in Devanagari gets Hindi, and so on. "
    "Never say or hint what price will do next and never describe days the learner has not uncovered: "
    "if asked, tell them to look at what price did near their line before and make their own call. "
    "No investment advice or trade recommendations."
)


class ProviderError(Exception):
    """A safe description of a provider failure."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def generate_reply(
    message: str, *, context: Optional[str] = None, transport: Optional[httpx.BaseTransport] = None
) -> str:
    """Ask Sarvam for an instructor reply. `context` describes only what the learner can already see."""
    api_key = os.environ.get("SARVAM_API_KEY")
    if api_key is None:
        api_key = dotenv_values(ENV_FILE, interpolate=False).get("SARVAM_API_KEY")
    api_key = (api_key or "").strip()
    if not api_key:
        raise ProviderError("not_configured", "The instructor is missing its server credential.")

    try:
        with httpx.Client(transport=transport, timeout=30.0, follow_redirects=False) as http_client:
            client = SarvamAI(api_subscription_key=api_key, timeout=30.0, httpx_client=http_client)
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
    except ApiError as error:
        if error.status_code is not None and 200 <= error.status_code < 300:
            raise ProviderError("provider_payload", "Sarvam returned an unreadable response.") from None
        if error.status_code in (401, 403):
            raise ProviderError("provider_auth", "Sarvam rejected the server credential.") from None
        if error.status_code == 402:
            raise ProviderError("provider_credits", "The Sarvam account needs credits.") from None
        if error.status_code == 429:
            raise ProviderError("provider_rate_limit", "Sarvam is rate limiting the instructor.") from None
        raise ProviderError("provider_error", "Sarvam could not complete the request.") from None
    except httpx.TimeoutException:
        raise ProviderError("provider_timeout", "The Sarvam request timed out.") from None
    except httpx.RequestError:
        raise ProviderError("provider_network", "The instructor could not reach Sarvam.") from None
    except (ValueError, AttributeError, TypeError, KeyError):
        raise ProviderError("provider_payload", "Sarvam returned an unreadable response.") from None

    if not isinstance(content, str) or not content.strip():
        raise ProviderError("provider_empty", "Sarvam returned no instructor text.")

    return content.strip().replace(api_key, "[redacted]")
