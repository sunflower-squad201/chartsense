# ChartSense

ChartSense is a scenario-based market education simulator. A beginner picks a question, watches a guided lesson replayed on a chart, marks a level, makes a call, and watches the hidden days play out. The local app includes:

- Six playable lessons: your first chart, the invisible ceiling, changing sides, the false breakout, too messy to call, and worth waiting for. Their guided steps are scripted.
- Optional real Bitcoin, gold and euro history in the workspace. See [market data](docs/MARKET_DATA.md).
- A home screen that works as a chat: ask Sarita anything about charts, get an answer and a lesson to try, and come back to saved chats from the sidebar.
- A Sarvam instructor that answers questions in the home chat and inside lessons, in the learner's language, using only the days on screen.
- Voice input in all 23 languages through Sarvam Saaras.
- An interface in all 23 languages Sarvam supports. The language switches automatically to the one the learner types in, or can be picked from the menu.
- A TradingView-style market workspace: 15m to 1D timeframes over 60 days of synthetic data, horizontal line, trend line and zone tools, full screen, and **Ask Sarita** about the chart and your drawings.

## Sarvam products in use

| Product | Where | Status |
| --- | --- | --- |
| `sarvam-105b-conversations` chat | `POST /instructor`: the home chat and the lesson's **Ask** field | Live |
| Mayura (`mayura:v1`, classic colloquial) | `POST /api/translate` for English plus 10 Indic languages | Live, cached in `backend/.cache/` |
| Sarvam Translate (`sarvam-translate:v1`) | `POST /api/translate` for the other 12 languages, and as Mayura's fallback | Live, cached |
| Text language identification | `POST /api/detect-language`, switches the interface to the learner's language | Live |
| Saaras speech-to-text (`saaras:v4`) | `POST /api/transcribe`: the microphone records in the browser and Saaras writes it down, detecting the language | Live |
| Bulbul (`bulbul:v3`) | `POST /api/speak`: reads lesson lines aloud in 11 languages | Live, with the browser's voice as fallback |
| Voice agent (Sarita) | Call Sarita: dials her number, or shows a code to scan | Live on Sarvam's platform |

The Sarvam key lives in the root `.env` (`SARVAM_API_KEY`, see `.env.example`) and never reaches the browser.

- [`frontend/`](frontend/README.md) holds the imported React prototype and market workspace.
- `backend/` holds FastAPI routes, candle validation, the synthetic fixture, and provider experiments.
- [`docs/`](docs/) holds setup notes and the learning journal.

See [Milestone 01 setup](docs/milestone-01.md) for independent verification and [the learning journal](docs/learning-journal.md) for decisions and observed results.

## Optional learner accounts and voice integration

See [database setup](docs/DATABASE.md), [authentication and progress](docs/AUTH_PROGRESS.md), [Sarita voice integration](docs/SARITA_INTEGRATION.md), and [single-origin deployment](docs/DEPLOYMENT.md). Guest learning does not require a database or authentication. Account sync requires a migrated Supabase project and native Supabase Auth configuration; live Sarita calls require the existing deployed agent.

## Run the complete app locally

From the repository root, use `bash scripts/run-local.sh` to build the current frontend and serve it together with FastAPI at http://127.0.0.1:5173. Keep that Terminal open. This avoids stale development servers and cross-origin configuration.

## Launch the chart workspace

From the repository root, start FastAPI after installing the Python dependencies in the [setup guide](docs/milestone-01.md). Keep it running.

```sh
.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

In another terminal, install the locked frontend dependencies and start Vite.

```sh
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

Open the Vite URL (usually http://127.0.0.1:5173). Type a question in any Indian language to get an answer and a suggested lesson, choose **Start here** on a lesson and use **Ask** during it, or choose **Open market workspace** for the candle chart. Vite forwards `/instructor` and `/api` to FastAPI on port 8000. To use another port, start Vite with `CHARTSENSE_MARKET_PROXY_TARGET=http://127.0.0.1:8011 npm run dev`. If the backend is down or Sarvam fails, the app falls back to scripted answers, English, and the hand-written Hindi. Set `VITE_SARVAM_INSTRUCTOR=off` in `frontend/.env` to always use them.

Restart Uvicorn after changing backend code: the command above does not reload on its own.

To show **Call Sarita**, add her number to `frontend/.env` as `VITE_SARITA_PHONE=+91…` and restart Vite. Phones dial it; other devices show a code to scan. Do not commit the number.

To try the app on a phone, start Vite with `--host 0.0.0.0`, put both devices on the same Wi-Fi, and open the Network address Vite prints.

Run the tests from the repository root:

```sh
.venv/bin/python -m unittest backend.tests.test_app backend.tests.test_language backend.tests.test_market_api backend.tests.test_market_models
cd frontend && npm test
``` See the [API contracts](docs/API_CONTRACTS.md) and [market workspace architecture](docs/ARCHITECTURE.md) for the data path and verification steps.
