# ChartSense

**Existing production site:** https://learnchartsense.vercel.app · **Welcome page:** https://learnchartsense.vercel.app/welcome

**Market Lab development:** `codex/market-lab-phase1` — synthetic-first, guest-first. See [the implementation and audit](docs/MARKET_LAB_PHASE1.md). The branch is not proof of a production deployment.

ChartSense teaches complete beginners in India to read a price chart, in their own language. Sarita, an AI guide built on Sarvam, shows a move on the chart. The learner marks a level, makes a call, and then sees the hidden days play out. All prices are made up, so a wrong guess costs nothing.

## What is in it

- **Welcome page.** It opens first in each new browser session, and at `/welcome`. From there a visitor can start a lesson, ask Sarita, or open the charts.
- **Learn as a guest.** Sign-in with Google is optional and only needed for account-level progress saving.
- **Six playable lessons:**
  - Your first chart
  - The invisible ceiling (resistance)
  - Changing sides
  - The false breakout
  - Too messy to call
  - Worth waiting for

  Each one is scripted. Sarita narrates it aloud with Sarvam's Bulbul voice.
- **A home screen that works as a chat.** Ask Sarita anything about charts, in any Indian language, and get an answer plus a lesson to try. Saved chats stay in the sidebar.
- **Sarita, on the phone.** **Call Sarita** shows the number with a QR code on computers. On phones it opens the dialler with the number filled in. She speaks 11 languages and switches between them automatically.
- **23 interface languages.** In any language other than English, the original English appears in small text under each translated caption. A learner or helper can check it, and turn it off in the language menu.
- **Market Twins (synthetic demo).** Compare two discovered CSV situations, make an observation, reveal subsequent candles and ask Sarita about the visible context. The fixture is engineered, not historical proof; no independent mastery score is claimed.
- **Market workspace.**
  - 15m to 1D timeframes on a made-up market.
  - Horizontal line, trend line and zone tools.
  - Full screen.
  - **Ask Sarita** about the chart and your drawings.
  - Real Bitcoin, gold and EUR/USD history can be switched on locally (see [market data](docs/MARKET_DATA.md)).
- **Progress.**
  - Guests: progress is kept in the browser.
  - Signed-in learners (Supabase Auth with Google): attempts, lesson progress and concept mastery are saved to Supabase Postgres.

## Sarvam products in use

| Product | Where | Notes |
| --- | --- | --- |
| `sarvam-105b-conversations` chat | `POST /instructor`, the home chat and the lesson's **Ask** field | Answers only from the days on screen |
| Same chat model, as a translator | `POST /api/translate`, for the 10 Indic languages Mayura covers | Uses lesson context and a glossary: *support*, *resistance*, *candle* and *bar* stay in English |
| Mayura (`mayura:v1`) and Sarvam Translate (`sarvam-translate:v1`) | `POST /api/translate`: fallback, and the other 12 languages | Results are cached |
| Text language identification | `POST /api/detect-language` | Switches the interface to the language the learner types in |
| Saaras speech-to-text (`saaras:v4`) | `POST /api/transcribe` | Microphone input in 23 languages |
| Bulbul (`bulbul:v3`) | `POST /api/speak` | Lesson narration. Speaker set by `SARITA_VOICE` (default `ritu`). The browser's own voice is used only if this fails |
| Voice agent (Sarita) | Call Sarita (phone), and the call-ended webhook at `POST /api/webhooks/sarvam/call-ended` | Browser voice is built (`/api/sarita/voice/…`) but stays hidden until the Voice Agents settings are configured |

Every key stays on the server. Nothing prefixed `VITE_` is secret, and the browser never sees a Sarvam key.

## How it fits together

```
Browser (React + Vite + Lightweight Charts)
   │  same origin
   ▼
FastAPI (backend/) ──► Sarvam APIs (chat, translate, Saaras, Bulbul, voice agent)
   │
   └──► Supabase Postgres, schema `chartsense` (Alembic migrations 0001–0002)
        Supabase Auth (Google) for accounts
```

- [`frontend/`](frontend/README.md): React app. Lessons are in `src/mock/`, the first lesson in `src/first/`, Sarita in `src/sarita/` and `src/call/`.
- `backend/`: FastAPI routes, Sarvam adapters, learner state, analytics and the market API.
- `api/index.py` and `vercel.json`: Vercel deployment (see below).
- `evals/`: evaluation suites for the instructor, multilingual answers, recommendations, Sarita, and translation before/after (`evals/results/translation/`).
- `e2e/`: Playwright end-to-end tests.
- [`docs/`](docs/):
  - [configuration checklist](docs/CONFIGURATION_CHECKLIST.md)
  - [database](docs/DATABASE.md)
  - [auth and progress](docs/AUTH_PROGRESS.md)
  - [Sarita integration](docs/SARITA_INTEGRATION.md)
  - [Milestone 2 contracts](docs/M2_CONTRACTS.md)
  - [analytics](docs/ANALYTICS.md)
  - [evaluations](docs/EVALUATIONS.md)
  - [release readiness](docs/RELEASE_READINESS.md)

## Run it locally

1. Copy `.env.example` to `.env` and `frontend/.env.example` to `frontend/.env`, then fill in the values. Synthetic Market Twins and guest learning need neither a Sarvam key nor a database. Live AI uses `SARVAM_API_KEY`; learner accounts need the Supabase values. Never commit either file.
2. Install the backend and start it. Keep this terminal open.

   ```sh
   python3 -m venv .venv
   .venv/bin/pip install -r backend/requirements.txt
   .venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
   ```

3. In another terminal, start the frontend:

   ```sh
   cd frontend
   npm ci
   npm run dev -- --host 127.0.0.1
   ```

4. Open the Vite address, usually http://127.0.0.1:5173. Vite forwards `/api` and `/instructor` to FastAPI on port 8000. To use another backend port, start Vite with `CHARTSENSE_MARKET_PROXY_TARGET=http://127.0.0.1:8011 npm run dev`.

Restart Uvicorn after changing backend code; it does not reload by itself.

**Shortcut:** `bash scripts/run-local.sh` builds the frontend and serves everything from FastAPI at http://127.0.0.1:5173.

**Database:** apply the migrations once with `.venv/bin/alembic upgrade head`. See [database setup](docs/DATABASE.md).

**Without a backend:** the app still runs. Lessons use scripted answers and the hand-written Hindi, and the market uses the bundled made-up candles. To always use the scripted answers, set `VITE_SARVAM_INSTRUCTOR=off` in `frontend/.env`.

**Real prices (local only):** add `CHARTSENSE_REAL_DATA=kraken` to `.env`. Kraken's terms ask for permission before its data is shown in another app, so keep this off in public deployments.

**Phone testing:** start Vite with `--host 0.0.0.0` and open the Network address Vite prints from a phone on the same Wi-Fi.

## Deploy (Vercel)

The live site is one Vercel project. `vercel.json` builds `frontend/` as static files and runs FastAPI as a single Python function (`api/index.py`). `/api/*`, `/instructor` and `/health` go to that function; every other path serves the app.

```sh
npx vercel@latest link --project learnchartsense
npx vercel@latest deploy --prod
```

- **Secrets:** set them in Vercel → Project → Settings → Environment Variables, never in git.
  - Backend: `SARVAM_API_KEY`, `DATABASE_URL`, `CHARTSENSE_GUEST_SECRET`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the `SARITA_*` values.
  - Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_GOOGLE_ENABLED` and `VITE_SARITA_PHONE`.
- **Uploads:** `.vercelignore` keeps every `.env` file out of the upload.
- **Database:** use Supabase's **transaction pooler** (port 6543) for `DATABASE_URL`. The backend then turns off prepared statements and keeps no connection pool on Vercel.
- **Dependencies:** root `requirements.txt` is a copy of `backend/requirements.txt`, because Vercel cannot follow `-r`. Keep the two in step.
- **Translation cache:** it lives in `/tmp` on Vercel, so it resets when an instance restarts.
- **Google sign-in** needs two settings:
  - In the Google OAuth client, the redirect URI `https://<project>.supabase.co/auth/v1/callback`.
  - In Supabase → Authentication → URL Configuration, the site's URL (for example `https://learnchartsense.vercel.app/**`).

A Docker image that serves both from one container is also available (`Dockerfile`, see [deployment](docs/DEPLOYMENT.md)).

### Auto-deploy (GitHub Actions)

`.github/workflows/deploy.yml` runs on every push. It runs the backend and frontend tests, then deploys only if they pass:

- `main` goes to production (https://learnchartsense.vercel.app).
- Any other branch gets a preview link. Previews have no environment variables, so their AI features are off.

It needs three repository secrets: `VERCEL_TOKEN` (create one at vercel.com/account/settings/tokens), and `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (from `.vercel/project.json`). Set them with `gh secret set <NAME>`. App secrets stay in Vercel; `vercel pull` fetches them at build time.

## Tests

From the repository root:

```sh
.venv/bin/python -m unittest $(ls backend/tests/test_*.py | sed 's#/#.#g; s#\.py$##')
cd frontend && npm run typecheck && npm test
```

The Postgres integration tests run only when `CHARTSENSE_TEST_DATABASE_URL` is set.

To compare lesson translations before and after (this makes live Sarvam calls):

```sh
PYTHONPATH=. .venv/bin/python evals/tools/translation_compare.py hi-IN bn-IN ta-IN
```

## Status

**Live and verified on the public site:**
- Lessons with Sarvam narration
- Sarvam translations
- The chat instructor
- Call Sarita by phone
- Analytics stored in Supabase

**Needs owner configuration:**
- A full Google sign-in round trip (the redirect settings are done)
- The `VERCEL_TOKEN` repository secret, for auto-deploy
- Sarita in the browser (Sarvam org ID, workspace ID and Voice Agents key)
- The Sarita webhook secret

**Local only:** real Kraken prices, until permission is granted.

For the full state of the product, open items and next ideas, see [docs/PROGRESS.md](docs/PROGRESS.md).
