# ChartSense

ChartSense is a scenario-based market education simulator. A beginner picks a question, watches a guided lesson replayed on a chart, marks a level, makes a call, and uncovers the hidden days one at a time. The local app includes:

- A lesson preview whose **Ask** questions are answered live by Sarvam (`sarvam-105b-conversations`) in the learner's language, using only the days on screen. The guided steps are still scripted.
- A chart workspace backed by a validated synthetic market dataset.

## Sarvam products in use

| Product | Where | Status |
| --- | --- | --- |
| `sarvam-105b-conversations` chat | `POST /instructor`, called by the lesson's **Ask** field | Live |
| Saaras speech-to-text, Bulbul voice, Mayura / Sarvam Translate | Microphone, instructor voice, 21 more languages | Planned. The prototype uses browser speech and hand-written Hindi |

The Sarvam key lives in the root `.env` (`SARVAM_API_KEY`, see `.env.example`) and never reaches the browser.

- [`frontend/`](frontend/README.md) holds the imported React prototype and market workspace.
- `backend/` holds FastAPI routes, candle validation, the synthetic fixture, and provider experiments.
- [`docs/`](docs/) holds setup notes and the learning journal.

See [Milestone 01 setup](docs/milestone-01.md) for independent verification and [the learning journal](docs/learning-journal.md) for decisions and observed results.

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

Open the Vite URL (usually http://127.0.0.1:5173). Choose **Start here** and use **Ask** to question the Sarvam instructor, or choose **Open market workspace** for the candle chart. Vite forwards `/instructor` and `/api/market` to FastAPI on port 8000. To use another port, start Vite with `CHARTSENSE_MARKET_PROXY_TARGET=http://127.0.0.1:8011 npm run dev`. If the backend is down or Sarvam fails, the lesson falls back to scripted answers. Set `VITE_SARVAM_INSTRUCTOR=off` in `frontend/.env` to always use them.

Restart Uvicorn after changing backend code: the command above does not reload on its own.

Run the tests from the repository root:

```sh
.venv/bin/python -m unittest backend.tests.test_app backend.tests.test_market_api backend.tests.test_market_models
cd frontend && npm test
``` See the [API contracts](docs/API_CONTRACTS.md) and [market workspace architecture](docs/ARCHITECTURE.md) for the data path and verification steps.
