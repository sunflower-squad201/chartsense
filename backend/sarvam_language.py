"""Sarvam translation and language identification for the learner's interface and replies."""

from concurrent.futures import ThreadPoolExecutor
import json
import logging
import os
from pathlib import Path
from threading import Lock
from typing import Dict, List, Optional, Tuple

import httpx
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

from .sarvam_provider import MODEL as CHAT_MODEL, ProviderError, api_key, provider_error

logger = logging.getLogger("uvicorn.error.chartsense.language")

# Mayura is conversational and covers these eleven. Sarvam Translate covers all 22 Indic languages, formally.
MAYURA = ("en-IN", "hi-IN", "bn-IN", "gu-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN")
TRANSLATE_ONLY = (
    "as-IN", "brx-IN", "doi-IN", "kok-IN", "ks-IN", "mai-IN", "mni-IN", "ne-IN", "sa-IN", "sat-IN", "sd-IN", "ur-IN",
)
LANGUAGES = MAYURA + TRANSLATE_ONLY
SOURCE = "en-IN"

# Vercel's filesystem is read-only except /tmp (kept only while an instance lives).
CACHE_FILE = (Path("/tmp/chartsense") if os.environ.get("VERCEL") else Path(__file__).with_name(".cache")) / "translations.json"
_lock = Lock()
_cache: Optional[Dict[str, str]] = None


# Bump when the translation method changes, so cached results from the old method are not reused.
METHOD = "ctx1"


def _key(to: str, text: str) -> str:
    return f"{METHOD}\u241f{to}\u241f{text}"


# Context-aware translation (Sarvam chat model) for the languages it handles well. Mayura and
# Sarvam Translate see one line with no context, so "it turned down" came back as "it refused" and
# "then turn down" as an instruction to the learner. The model gets the lesson context and a glossary.
CONTEXT_LANGUAGES = MAYURA[1:]  # every Mayura language except English itself
LANGUAGE_NAMES = {
    "hi-IN": "Hindi", "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada", "ml-IN": "Malayalam",
    "mr-IN": "Marathi", "od-IN": "Odia", "pa-IN": "Punjabi", "ta-IN": "Tamil", "te-IN": "Telugu",
}
KEEP_IN_ENGLISH = ("support", "resistance", "candle", "bar", "breakout", "false breakout", "chart", "stop loss", "Sarita", "ChartSense")
CONTEXT_PROMPT = (
    "You translate the interface and lesson text of ChartSense, a free practice app that teaches complete "
    "beginners in India to read a price chart. Prices are made up; nobody trades real money.\n"
    "Rules:\n"
    "1. Translate the meaning into simple, spoken, conversational {language}, the way a friendly teacher talks "
    "to a beginner, not formal written language. Address the learner respectfully (Hindi: aap; Bengali: "
    "apni; Tamil: neenga).\n"
    "2. Unless the text says otherwise, 'it' means the price on the chart. 'Goes back down', 'falls', 'turns down' and "
    "'drops' mean the price moves down, never that someone refuses. A 'day' is one bar (candle) on the chart; 'bar' never means 'times'.\n"
    "3. Keep these terms as the English word in Latin letters: " + ", ".join(KEEP_IN_ENGLISH) + ". "
    "Translate every other word. Always translate 'price' into the everyday word (Hindi: कीमत, Bengali: দাম, "
    "Tamil: விலை). Never leave English words untranslated except these terms.\n"
    "4. Keep numbers, symbols such as ₹ and %, and placeholders exactly as written.\n"
    "5. A short label (a button or a heading) stays short. Never explain, add or drop information.\n"
    "Return only JSON: {{\"translations\": [...]}} with one string per input text, in the same order."
)
CONTEXT_BATCH = 12


def _looks_translated(source: str, out: str, to: str) -> bool:
    """Plausible, and actually in a non-Latin script for these languages (not English sent back)."""
    if not out or not _plausible(source, out):
        return False
    letters = [c for c in out if c.isalpha()]
    if not letters:
        return out.strip() == source.strip()
    native = sum(1 for c in letters if ord(c) > 0x024F)
    return native / len(letters) >= 0.4


def _translate_with_context(client: SarvamAI, texts: List[str], to: str) -> Dict[str, str]:
    """One chat request per batch. Returns only the texts that came back valid; the caller falls back for the rest."""
    done: Dict[str, str] = {}
    system = CONTEXT_PROMPT.format(language=LANGUAGE_NAMES[to])
    for start in range(0, len(texts), CONTEXT_BATCH):
        batch = texts[start:start + CONTEXT_BATCH]
        user = json.dumps({"target_language": LANGUAGE_NAMES[to], "texts": batch}, ensure_ascii=False)
        try:
            response = client.chat.completions_v2(
                model=CHAT_MODEL,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                max_tokens=min(4000, 300 + 6 * sum(len(t) for t in batch)),
                temperature=0.1,
                reasoning_effort=None,
                response_format={"type": "json_object"},
                stream=False,
                request_options={"max_retries": 1},
            )
            choice = response.choices[0] if response.choices else None
            content = choice.message.content if choice and choice.message else None
            data = json.loads(content[content.index("{"):content.rindex("}") + 1]) if content else None
        except (ApiError, httpx.TimeoutException, httpx.RequestError, ValueError, AttributeError, TypeError, IndexError):
            continue
        outs = data.get("translations") if isinstance(data, dict) else None
        if not isinstance(outs, list) or len(outs) != len(batch):
            continue
        for text, out in zip(batch, outs):
            if isinstance(out, str) and _looks_translated(text, out.strip(), to):
                done[text] = out.strip()
    return done


def _load() -> Dict[str, str]:
    global _cache
    if _cache is None:
        try:
            data = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            _cache = {k: v for k, v in data.items() if isinstance(k, str) and isinstance(v, str)}
        except (OSError, ValueError):
            _cache = {}
    return _cache


def _save(cache: Dict[str, str]) -> None:
    try:
        CACHE_FILE.parent.mkdir(exist_ok=True)
        tmp = CACHE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True), encoding="utf-8")
        tmp.replace(CACHE_FILE)
    except OSError:
        logger.warning("Translation cache could not be written.")


def _client(key: str, transport: Optional[httpx.BaseTransport]) -> Tuple[httpx.Client, SarvamAI]:
    http_client = httpx.Client(transport=transport, timeout=20.0, follow_redirects=False)
    return http_client, SarvamAI(api_subscription_key=key, timeout=20.0, httpx_client=http_client)


def _plausible(source: str, out: str) -> bool:
    """Short labels sometimes come back explained rather than translated, with markdown. Reject those."""
    return "**" not in out and "\n" not in out.strip() and len(out) <= 3 * len(source) + 30


def _translate_one(client: SarvamAI, text: str, to: str) -> str:
    attempts = []
    if to in MAYURA:
        attempts.append({"model": "mayura:v1", "mode": "classic-colloquial"})
    # Sarvam Translate covers every language and keeps closer to the source; it is also Mayura's fallback.
    attempts.append({"model": "sarvam-translate:v1"})
    for options in attempts:
        response = client.text.translate(
            input=text, source_language_code="auto", target_language_code=to,
            request_options={"max_retries": 1}, **options,
        )
        out = getattr(response, "translated_text", None)
        if isinstance(out, str) and out.strip() and _plausible(text, out.strip()):
            return out.strip()
    raise ProviderError("provider_empty", "Sarvam returned no usable translation.")


def translate_texts(texts: List[str], to: str, *, transport: Optional[httpx.BaseTransport] = None) -> List[str]:
    """Translate interface or instructor text, in order. Cached across requests and restarts.

    A text that fails comes back unchanged, so the interface shows English instead of breaking.
    If every request fails, the error is raised so the client can tell Sarvam is unavailable.
    """
    if to == SOURCE or not texts:
        return list(texts)
    with _lock:
        cache = _load()
        missing = list(dict.fromkeys(t for t in texts if t.strip() and _key(to, t) not in cache))
    if missing:
        key = api_key()
        http_client, client = _client(key, transport)
        failures: List[ProviderError] = []

        def work(text: str) -> Optional[str]:
            try:
                return _translate_one(client, text, to)
            except (ApiError, ProviderError, httpx.TimeoutException, httpx.RequestError, ValueError, AttributeError, TypeError) as error:
                failures.append(provider_error(error))
                return None

        try:
            done: Dict[str, str] = {}
            if to in CONTEXT_LANGUAGES:
                done = _translate_with_context(client, missing, to)
            rest = [text for text in missing if text not in done]
            with ThreadPoolExecutor(max_workers=6) as pool:
                results = list(pool.map(work, rest))
        finally:
            http_client.close()
        done.update({text: out for text, out in zip(rest, results) if out is not None})
        if not done and failures:
            raise failures[0]
        if failures:
            logger.warning("%s", json.dumps({"event": "translation_partial", "to": to, "failed": len(failures)}))
        with _lock:
            cache = _load()
            cache.update({_key(to, text): out.replace(key, "[redacted]") for text, out in done.items()})
            _save(cache)
    with _lock:
        cache = _load()
        return [cache.get(_key(to, t), t) for t in texts]


def detect_language(text: str, *, transport: Optional[httpx.BaseTransport] = None) -> Optional[str]:
    """The learner's language code, or None if Sarvam cannot tell or does not support it."""
    key = api_key()
    http_client, client = _client(key, transport)
    try:
        response = client.text.identify_language(input=text[:1000], request_options={"max_retries": 0})
    except (ApiError, httpx.TimeoutException, httpx.RequestError, ValueError, AttributeError, TypeError) as error:
        raise provider_error(error) from None
    finally:
        http_client.close()
    code = getattr(response, "language_code", None)
    return code if code in LANGUAGES else None


STT_MODEL = "saaras:v4"
AUDIO_CODECS = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav"}


def transcribe_audio(
    audio: bytes, content_type: str, language: Optional[str] = None, *, transport: Optional[httpx.BaseTransport] = None,
) -> Tuple[str, Optional[str]]:
    """Speech to text with Saaras. Returns (transcript, language code or None).

    Saaras detects the language itself; a hint is passed only when the learner chose one by hand,
    because short clips are hard to detect.
    """
    base = content_type.split(";")[0].strip().lower()
    codec = AUDIO_CODECS.get(base)
    if codec is None:
        raise ProviderError("unsupported_audio", "That audio format is not supported.")
    key = api_key()
    http_client, client = _client(key, transport)
    options = {"language_code": language} if language in LANGUAGES else {}
    try:
        response = client.speech_to_text.transcribe(
            file=(f"speech.{codec}", audio, base), model=STT_MODEL, mode="transcribe",
            input_audio_codec=codec, request_options={"max_retries": 1, "timeout_in_seconds": 30}, **options,
        )
    except (ApiError, httpx.TimeoutException, httpx.RequestError, ValueError, AttributeError, TypeError) as error:
        raise provider_error(error) from None
    finally:
        http_client.close()
    transcript = getattr(response, "transcript", None)
    if not isinstance(transcript, str):
        raise ProviderError("provider_payload", "Sarvam returned no transcript.")
    code = getattr(response, "language_code", None)
    return transcript.strip().replace(key, "[redacted]"), code if code in LANGUAGES else None
