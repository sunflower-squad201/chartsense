# ChartSense API contracts

## Market candles

`GET /api/market/candles` reads a validated fixture. It has no request body and accepts these query parameters.

| Parameter | Default | Accepted values |
| --- | --- | --- |
| `instrument` | `DEMO/USD` | Available series is `DEMO/USD`. Other well-formed market pairs return `404`. |
| `timeframe` | `15m` | Available timeframe is `15m`. Other well-formed intervals return `404`. |
| `limit` | `96` | Integer from `1` through `200`. Returns up to this many candles, taking the most recent rows and preserving ascending order. |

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

## Instructor

`POST /instructor` takes `message` (1–2,000 characters) and an optional `context` describing what is on the learner's screen, and returns `{"reply": "..."}` from Sarvam's `sarvam-105b-conversations` model. `context` holds `lesson`, up to 60 `visible_candles` (`day`, `open`, `high`, `low`, `close`), and optional `learner_level`, `learner_stance` (`holds`, `breaks` or `unsure`) and `days_uncovered_since_call`. It goes into the system message only. Send uncovered days only: the route trusts the client not to include hidden ones. Unknown fields return `422`. Provider failures return `502`, `503` or `504` with a `detail.code`. `sarvam-105b` was replaced because, with chart context, it spent the whole 2,000-token budget on reasoning and returned no text.

In the preview lesson, the **Ask** field calls this route through the Vite proxy with the last 40 days on screen. If the call fails, the scripted answer is shown and a warning is logged to the console. Set `VITE_SARVAM_INSTRUCTOR=off` to always use the scripted answers.

## Prototype lesson

`GET /health` is described in the [Milestone 01 guide](milestone-01.md). The imported lesson uses a separate `TrainerApi` mock by default. Its proposed session, search, translation, and replay routes are not implemented by the current FastAPI app.
