"""Translate a ChartSense instructor message into a Sarvam chat request."""

import os
from pathlib import Path
from typing import Optional

import httpx
from dotenv import dotenv_values
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

MODEL = "sarvam-105b"
ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
SYSTEM_MESSAGE = (
    "You are ChartSense, a trading educator for a fictional simulator. "
    "Explain the concept concisely in plain language using fictional examples. "
    "Avoid personal investment advice and trade recommendations."
)


class ProviderError(Exception):
    """A safe description of a provider failure."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def generate_reply(message: str, *, transport: Optional[httpx.BaseTransport] = None) -> str:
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
                    {"role": "system", "content": SYSTEM_MESSAGE},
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
