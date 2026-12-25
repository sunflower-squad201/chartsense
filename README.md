# ChartSense

ChartSense is a scenario-based market education simulator. The local app includes a Sarvam instructor API, a chart workspace backed by a validated synthetic market dataset, and a separate scripted lesson preview.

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

Open the Vite URL and choose **Open market workspace**. See the [API contracts](docs/API_CONTRACTS.md) and [market workspace architecture](docs/ARCHITECTURE.md) for the data path and verification steps.
