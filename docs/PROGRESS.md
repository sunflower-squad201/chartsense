# ChartSense: progress so far (as of 27 Dec 2026)

Read this first to pick up where we left off. It covers what exists, what is live, what was verified, what is still open, and where things live.

## In one paragraph

ChartSense teaches complete beginners in India to read a price chart in their own language. Sarita, a guide built on Sarvam AI, shows a price move. The learner marks a level, makes a call, and sees what happened next, with made-up prices and no real money. The app is **live at https://learnchartsense.vercel.app**. The frontend and the FastAPI backend run as one Vercel project, with Supabase Postgres and Auth behind them. Milestone 2 (the Sarita learning loop) is merged into `main` (PR #6, merge commit `1c7c464`).

## What a visitor gets today

| Area | State |
| --- | --- |
| Welcome page | Opens first each browser session, and at `/welcome` |
| Sign in with Google | The only sign-in method. A **Sign in with Google** button sits in the welcome header, and every welcome choice ("Start with one day", the three cards, "Back to home") asks the learner to sign in first, then continues to what they chose. No email/password and no guest option in the dialog. (Existing guest progress in a browser still works.) |
| Lessons | Six scripted lessons: your first chart, the invisible ceiling (resistance), changing sides, the false breakout, too messy to call, worth waiting for |
| Narration | Sarvam Bulbul (`bulbul:v3`, speaker `ritu` by default via `SARITA_VOICE`). The browser's own voice (the "weird man voice") is used only if `/api/speak` fails |
| Languages | 23 interface languages. In any language other than English, the original English shows in small text under each caption (toggle in the language menu) |
| Translation | Sarvam chat model (`sarvam-105b-conversations`) with lesson context and a glossary: support, resistance, candle and bar stay in English, and "price" becomes the everyday word. Mayura and Sarvam Translate are the fallback. Ambiguous English lines were reworded (e.g. "turned down" → "went back down") |
| Ask Sarita | Home chat and in-lesson **Ask**, answered by the Sarvam instructor. Voice input via Saaras |
| Call Sarita (phone) | Number from `VITE_SARITA_PHONE`. Computers show a QR code and a **Copy number** button. Phones get a **Call Sarita** button that opens the dialler with the number filled in |
| Talk in the browser | Built (Sarvam Web SDK through a backend proxy, with server-side limits) but **hidden** until the Voice Agents settings are configured |
| Market workspace | Made-up market, 15m–1D timeframes, line, trend and zone tools, **Ask Sarita**. Works without a backend (bundled candles) |
| Real prices | Bitcoin, gold (PAXG) and EUR/USD from Kraken. **On locally only** (`CHARTSENSE_REAL_DATA=kraken`); off in public until Kraken grants permission |
| Progress | Guests: kept in the browser. Signed in: attempts, lesson progress and concept mastery saved to Supabase (migration `0002_learning_loop` applied) |
| Analytics | Anonymous events go to our own Supabase (`POST /api/events`) |

## Verified live on the public site

Each checked with real requests:
- `/health` returns ok.
- `/api/speak` returns Sarvam audio. The lesson narration requests in the browser returned 200.
- `/api/translate` returns the new context-aware Hindi.
- `/api/events` is stored in Supabase (`accepted: 1`).
- `/welcome` returns 200.
- Capabilities: `phone: true`, `browser_voice: false`.
- The Google OAuth start reaches Google's sign-in page, with no more `redirect_uri_mismatch`.

**Not yet verified:**
- A full Google sign-in round trip, with a lesson answer then saved to the database (needs the owner to sign in once).
- Browser voice (needs keys).

## Deployment and automation

- **Vercel:** project `learnchartsense` on the owner's current Vercel account, domain `learnchartsense.vercel.app`. The project on the previous account was deleted.
- **How it is built:** `vercel.json` builds `frontend/` as static files and runs FastAPI as one Python function (`api/index.py`). `/api/*`, `/instructor` and `/health` go to FastAPI.
- **Secrets:** only in Vercel environment variables (production). Root `.env` and `frontend/.env` stay local; `.vercelignore` keeps every `.env` out of uploads. No keys are in git.
  - Backend: `SARVAM_API_KEY`, `DATABASE_URL`, `CHARTSENSE_GUEST_SECRET`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the `SARITA_*` values.
  - Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_GOOGLE_ENABLED` and `VITE_SARITA_PHONE`.
- **Database:** the Supabase transaction pooler (port 6543), with prepared statements off and no connection pool on Vercel. Tables live in the `chartsense` schema.
- **Auto-deploy:** GitHub Actions (`.github/workflows/deploy.yml`) runs on every push. It runs the backend and frontend tests, then deploys: `main` goes to production, other branches get a preview link.
  - Repository secrets `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` are set.
  - **`VERCEL_TOKEN` is still missing.** Create it at vercel.com/account/settings/tokens and run `gh secret set VERCEL_TOKEN`. Until then the tests run, the deploy step stops, and deploys are manual: `npx vercel@latest deploy --prod --yes` from the repo root.
  - Preview deployments have no environment variables, so their AI features are off.

## Owner configuration status

| Item | Status |
| --- | --- |
| Google OAuth redirect URI (the Supabase project's `/auth/v1/callback`) | Done |
| Supabase Site URL and Redirect URLs (`https://learnchartsense.vercel.app/**`) | Done |
| `VERCEL_TOKEN` repository secret | **To do** |
| Sarvam org ID, workspace ID, Voice Agents key (browser voice) | **To do** |
| `SARITA_WEBHOOK_SECRET` (call-ended webhook) | **To do** |
| Sarita's max session: change 900 s → 480 s in the Sarvam dashboard (see `docs/sarita/AGENT_CONFIG.md`) | **To do** |
| `SARITA_VOICE`, so lesson narration matches Sarita's phone voice | **To do** (needs the speaker name) |
| Kraken written permission (real prices in public) | Open |
| Vercel two-factor sign-in | Recommended |

## Known gaps and ideas for next time

**Product:**
- Sign-in is Google only and required on the welcome page. If Google sign-in fails for someone, they cannot get past the welcome page: consider a fallback.
- A native speaker should review the Bengali and Tamil translations (`evals/results/translation/2026-12-27-compare.md`).
- Recommendations: one live result named a topic but returned no lesson. Tune the recommendation prompt.
- The instructor has an unconditional "look at your line" sentence in `backend/sarvam_provider.py`; remove it and re-run the evals. The evals also flagged an RSI hallucination, and support called an "invisible ceiling" in Tamil and Telugu.
- Only support and resistance can reach "demonstrated" mastery (one scenario per lesson). Add more scenarios.
- Assamese is not in the voice SDK.

**Engineering:**
- The translation cache is in `/tmp` on Vercel, so it resets with each instance. Move it to Postgres to make it durable and cheaper.
- Guest-token issuance is limited in memory only. Add a durable per-IP limit. `/api/events` has no rate limit.
- The app connects as the privileged database role. Create a least-privilege role.
- Webhook claim and summary writes are not atomic.
- The main JS bundle is about 830 kB. Split it.
- The root `requirements.txt` duplicates `backend/requirements.txt` (Vercel cannot follow `-r`). Keep them in step.

## Where to look

- `README.md`: overview, run locally, deploy, tests.
- `docs/M2_CONTRACTS.md`: Milestone 2 contracts (recommendation shape, routes, tables, mastery rules, live Sarita facts).
- `docs/CONFIGURATION_CHECKLIST.md`: every setting and where it lives.
- `docs/SARITA_INTEGRATION.md` and `docs/sarita/`: Sarita setup and agent prompt.
- `docs/EVALUATIONS.md` and `evals/`: evaluation suites and baselines.
- `docs/ANALYTICS.md`: event taxonomy.

## Timeline

- **25 Dec:** project foundation; Sarvam instructor verified live.
- **26 Dec:** chat home, Saaras mic, timeframes and drawing tools, saved drawings. Milestone 2 planned and built by five agents (PRs #2–#5): voice proxy, learner state and migration 0002, frontend loop, evaluations, analytics and e2e. Migration 0002 applied to Supabase.
- **27 Dec:**
  - English under translations, and the half-Hindi fix.
  - Phone QR code and dial button.
  - Context-aware translation.
  - Welcome page first; real prices locally.
  - Full deploy to Vercel, then the move to the owner's current Vercel account.
  - Sign-in before the app opens.
  - README rewritten; GitHub Actions auto-deploy.
  - PR #6 merged into `main`.
