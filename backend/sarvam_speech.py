"""Sarita's spoken lines, with Sarvam's Bulbul."""

import base64
import binascii
from collections import OrderedDict
import os
from threading import Lock
from typing import Optional, Tuple

import httpx
from sarvamai.core.api_error import ApiError

from .sarvam_language import MAYURA, _client
from .sarvam_provider import ProviderError, api_key, provider_error

MODEL = "bulbul:v3"  # one named speaker covers all eleven languages
VOICES = MAYURA  # the languages Bulbul speaks are the ones Mayura translates
KEEP = 200

# Lesson lines repeat for everyone. Kept in memory only: answers to learners are never written to disk.
_cache: "OrderedDict[Tuple[str, str, str], bytes]" = OrderedDict()
_lock = Lock()


def speak(text: str, language: str, *, transport: Optional[httpx.BaseTransport] = None) -> bytes:
    """MP3 of `text`. Set SARITA_VOICE to match the voice chosen for the phone agent."""
    voice = (os.environ.get("SARITA_VOICE") or "ritu").strip().lower()
    entry = (voice, language, text)
    with _lock:
        if entry in _cache:
            _cache.move_to_end(entry)
            return _cache[entry]
    http_client, client = _client(api_key(), transport)
    try:
        response = client.text_to_speech.convert(
            text=text, language_code=language, model=MODEL, speaker=voice, output_audio_codec="mp3",
            enable_preprocessing=True, request_options={"max_retries": 1, "timeout_in_seconds": 30},
        )
        audio = b"".join(base64.b64decode(part, validate=True) for part in response.audios)
    except binascii.Error:
        raise ProviderError("provider_payload", "Sarvam returned unreadable audio.") from None
    except (ApiError, httpx.TimeoutException, httpx.RequestError, ValueError, AttributeError, TypeError) as error:
        raise provider_error(error) from None
    finally:
        http_client.close()
    if not audio:
        raise ProviderError("provider_empty", "Sarvam returned no audio.")
    with _lock:
        _cache[entry] = audio
        while len(_cache) > KEEP:
            _cache.popitem(last=False)
    return audio
