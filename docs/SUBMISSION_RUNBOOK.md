# ChartSense hackathon submission runbook

## Current release baseline (2026-12-27 IST)

Development branch: `codex/market-lab-phase1`, originally verified at `5f228e4d33b2b2f0f7c84acbb50e49769a8c6f17`.

[GitHub Actions run 52133636984](https://github.com/sunflower-squad201/chartsense/actions/runs/52133636984) confirmed the unit-test job passed. Deployment did **not** happen: the deploy job failed before building with `Repository secret VERCEL_TOKEN is not set`. The Mac was disconnected; source is accessible through GitHub. Do not confuse an existing production site with an updated Market Twins deployment.

## Owner action — configure the existing Vercel project

Choose one route, not both competing deploy pipelines:

1. Existing GitHub Actions workflow: in GitHub repository Settings → Secrets and variables → Actions, add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID`. The IDs come from the linked project's local `.vercel/project.json` or the corresponding Vercel settings. Use least privilege and expiry where available. Enter actual secret values directly into GitHub, **not in chat or in committed files**. Re-run the latest workflow. A preview is expected for this branch, not a production-domain change.
2. Or use Vercel's existing Git integration to deploy this branch as a preview. Confirm the repository and project match; keep all private runtime variables in Vercel. If the old Actions deploy workflow is redundant, explicitly agree on disabling it before changing CI.

A public preview can intentionally be credential-free. It can show guest practice and the deterministic synthetic demo, but live Sarita cannot answer without a server-side key and suitable usage limits. The existing `learnchartsense.vercel.app` is documented in the README; do not claim `chartsense.vercel.app` availability or change production alias until ownership and deploy are verified.

## Release gates

- [ ] Preview URL loads in a new browser, without signing in.
- [ ] `/health` returns 200; `/api/lab/twins` gives two synthetic scenarios with a visible prefix and hidden count.
- [ ] Market Twins is accessible from welcome/home, distinct from the legacy course.
- [ ] Complete observation, feedback, reveal-one and reveal-all journey; compare actual subsequent candles.
- [ ] Confirm desktop, 375px and 320px widths; no horizontal document overflow. Verify chart selection, mobile buttons and keyboard usage.
- [ ] Separate source provenance, deterministic templates and independently validated mastery; show clear synthetic status and avoid implying real prices.
- [ ] For paid live model use: verify server credentials and quotas/rate limit, run a consented minimal test, check answers are based on only visible evidence, inspect failure state, and confirm phone/browser voice capabilities separately.
- [ ] No future-candle/assessment claims beyond observed tests; no secrets, historical data, raw phone records, or PII in commits.
- [ ] Review test and CI results, then decide whether to merge to main. Do not merge failed checks or untested production deployment.

## Browser test with a real local backend

From a fresh clone, dependencies installed and with no live model credentials required:

```sh
pip install -r backend/requirements.txt
npm --prefix frontend ci --include=dev
VITE_SARVAM_INSTRUCTOR=off npm --prefix frontend run build
python -m uvicorn backend.static_frontend:app --host 127.0.0.1 --port 8000
```

From a separate terminal:

```sh
npm --prefix e2e ci
cd e2e
npx playwright install chromium
E2E_BASE_URL=http://127.0.0.1:8000 E2E_LAB=1 npx playwright test tests/market-lab.spec.ts
```

The browser checks do not invoke live AI, authentication, or phone services. Run a separate controlled, credentialed Sarvam validation and label it as such. Browser-only coverage is not empirical learner competence or pattern-discovery validation.

## Demo video narrative (45–60 seconds)

1. Start with a beginner who recognizes a pattern but is unsure about what it means.
2. Open Market Twins as a guest. Two chart structures appear; outcomes are still hidden.
3. Choose an observation, use a contextual question or hint, and reveal one candle.
4. Reveal the remaining candles and compare both actual synthetic continuations.
5. Close with the purpose: evidence-based learning, not forecasting. Show the visible synthetic-data label and do not represent the fixture as historical market data.
