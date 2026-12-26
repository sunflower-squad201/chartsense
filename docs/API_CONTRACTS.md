# ChartSense API contracts

## Market candles

`GET /api/market/candles` reads a validated fixture: 60 days (5,760 fifteen-minute candles) of synthetic `DEMO/USD`. The last day is the original v1 fixture; the 59 before it come from `backend/fixtures/generate_synthetic.py`, which is deterministic. It has no request body and accepts these query parameters.

| Parameter | Default | Accepted values |
| --- | --- | --- |
| `instrument` | `DEMO/USD` | Available series is `DEMO/USD`. Other well-formed market pairs return `404`. |
| `timeframe` | `15m` | `15m`, `30m`, `1h`, `4h` or `1d`. The fixture stores 15-minute candles; longer ones are built from them on UTC boundaries (open of the first, close of the last, highest high, lowest low). Other well-formed intervals return `404`. |
| `limit` | `96` | Integer from `1` through `2000`. Returns up to this many candles, taking the most recent rows and preserving ascending order. |

The JSON response contains `metadata` and `candles`. Each candle has a UTC Unix-seconds opening `timestamp`, numeric `open`, `high`, `low`, `close`, and a numeric or `null` `volume`. Series metadata includes `instrument`, `timeframe`, `currency`, `data_kind`, `source`, and `volume_unit`. The synthetic fixture reports no volume. FastAPI derives the response schema from `CandleSeries`.

| HTTP code | Meaning |
| --- | --- |
| `200` | A valid candle series, possibly empty. |
| `404` | The instrument or timeframe is well formed but unavailable. |
| `422` | A query parameter failed validation. |
| `503` | The fixture is unavailable or fails validation. |

With Uvicorn running, open [FastAPI docs](http://127.0.0.1:8000/docs), expand **GET /api/market/candles**, click **Try it out**, set `limit` to `2`, and execute. Or send the same query in a terminal. Keep the URL in quotes so the shell leaves `&` intact.

```sh
curl -i 'http://127.0.0.1:8000/api/market/candles?instrument=DEMO%2FUSD&timeframe=15m&limit=2'
```

`GET /api/market/instruments` lists `BTC/USD`, `PAXG/USD`, `EUR/USD` (`historical`) and `DEMO/USD` (`synthetic`), each with `available`. Real ones are available only when real data is switched on. See [market data](MARKET_DATA.md).

## Instructor

`POST /instructor` takes `message` (1–2,000 characters) and an optional `context` describing what is on the learner's screen, and returns `{"reply": "..."}` from Sarvam's `sarvam-105b-conversations` model. `context` holds `lesson`, a description of up to 1,500 characters (on the home chat it includes the last two exchanges), up to 60 `visible_candles` (`day`, `open`, `high`, `low`, `close`), and optional `timeframe` (such as `15 minutes`; left out, candles are daily), `learner_level`, `learner_stance` (`holds`, `breaks` or `unsure`) and `days_uncovered_since_call`. It goes into the system message only. Send uncovered days only: the route trusts the client not to include hidden ones. Unknown fields return `422`. Provider failures return `502`, `503` or `504` with a `detail.code`. `sarvam-105b` was replaced because, with chart context, it spent the whole 2,000-token budget on reasoning and returned no text.

The home-screen box calls this route with a short description of the lessons, and in a lesson the **Ask** field calls it through the Vite proxy with the last 40 days on screen. If the call fails, the scripted answer is shown and a warning is logged to the console. Set `VITE_SARVAM_INSTRUCTOR=off` to always use the scripted answers.

## Languages

All three routes use the server-side Sarvam key and return `502`, `503` or `504` with a `detail.code` when Sarvam fails.

| Route | Body | Response |
| --- | --- | --- |
| `GET /api/languages` | none | `{"languages": [...]}`: the 23 codes the interface can use |
| `POST /api/translate` | `{"texts": [...], "to": "ta-IN"}`, up to 100 texts of up to 1,000 characters | `{"texts": [...]}` in the same order |
| `POST /api/detect-language` | `{"text": "..."}` | `{"language": "hi-IN"}`, or `null` if unsupported |
| `POST /api/transcribe?language=` | Raw audio body (webm, ogg, mp4, mp3 or wav; under 2 MB, about 30 s), `Content-Type` set to its type. `language` only when the learner chose one by hand | `{"transcript": "...", "language": "hi-IN"}`. 413 too long, 415 wrong format, 422 empty. Audio is not stored |

Translation uses Mayura in classic colloquial mode for the 11 languages it covers and Sarvam Translate for the rest. A result that contains markdown or is much longer than its source (a short label explained instead of translated) is retried with Sarvam Translate. A text that still fails comes back unchanged. If every text fails, the route returns an error. Results are cached in `backend/.cache/translations.json`, which Git ignores, so each string is translated once per language. Hinglish in Latin letters is detected as `hi-IN`.

`POST /api/speak` takes `{"text": "...", "language": "hi-IN"}` (up to 1,000 characters, one of Bulbul's 11 languages) and returns MP3 audio from `bulbul:v3`. Repeated lines are kept in memory. The interface falls back to the browser's voice.

## Prototype lesson

`GET /health` is described in the [Milestone 01 guide](milestone-01.md). The imported lesson uses a separate `TrainerApi` mock by default. Its proposed session, search, translation, and replay routes are not implemented by the current FastAPI app.
