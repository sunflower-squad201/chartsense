"""Send one fictional ChartSense lesson to Sarvam and inspect the response."""

import json
import os
from pathlib import Path
import sys

import httpx
from dotenv import load_dotenv
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

MODEL = "sarvam-105b"
ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


def report_error(message: str, exit_code: int = 1) -> int:
    print(message, file=sys.stderr)
    return exit_code


def main() -> int:
    load_dotenv(ENV_FILE, interpolate=False)
    api_key = os.environ.get("SARVAM_API_KEY", "").strip()
    if not api_key:
        return report_error("Missing credentials: set SARVAM_API_KEY locally.", 2)

    client = SarvamAI(api_subscription_key=api_key, timeout=30.0, follow_redirects=False)
    try:
        raw = client.chat.with_raw_response.completions_v2(
            model=MODEL,
            messages=[
                {
                    "role": "system",
                    "content": "You are ChartSense, a trading educator. Use fictional examples. "
                    "Teach concepts for a simulator and avoid trade recommendations.",
                },
                {
                    "role": "user",
                    "content": "A fictional chart opens at 100 and closes at 104. "
                    "In two sentences, explain what those prices describe on a candlestick.",
                },
            ],
            max_tokens=2000,
            reasoning_effort=None,
            stream=False,
            request_options={"max_retries": 0},
        )
    except ApiError as error:
        status = error.status_code
        if status in (401, 403):
            return report_error(f"Authentication or access denied (HTTP {status}).")
        if status == 402:
            return report_error("Sarvam credits required (HTTP 402).")
        if status == 429:
            return report_error("Sarvam rate limit reached (HTTP 429).")
        return report_error(f"Sarvam rejected the request or had an error (HTTP {status}).")
    except httpx.TimeoutException:
        return report_error("Network failure: the Sarvam request timed out.")
    except httpx.RequestError:
        return report_error("Network failure: could not complete the Sarvam request.")
    except ValueError:
        return report_error("Unexpected response: the SDK could not parse Sarvam's reply.")

    response = raw.data
    choice = response.choices[0] if response.choices else None
    usage = response.usage
    token_details = usage.completion_tokens_details if usage else None
    metadata = {
        "status_code": raw.status_code,
        "model": response.model,
        "choice_count": len(response.choices or []),
        "finish_reason": choice.finish_reason if choice else None,
        "total_tokens": usage.total_tokens if usage else None,
        "reasoning_tokens": token_details.reasoning_tokens if token_details else None,
    }
    raw.close()
    print(json.dumps(metadata, indent=2).replace(api_key, "[redacted]"), flush=True)

    content = choice.message.content if choice and choice.message else None
    if not isinstance(content, str) or not content.strip():
        return report_error("Empty response: Sarvam returned no user-visible answer.")

    print(content.strip().replace(api_key, "[redacted]"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
