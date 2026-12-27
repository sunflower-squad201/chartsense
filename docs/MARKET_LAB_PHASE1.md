# ChartSense 2.0 — Phase 0 audit and Phase 1 synthetic vertical slice

Date: 27 December 2026. Branch: `codex/market-lab-phase1` (based on `m2/integration` at `5e9885b`, which is ahead of main). Decisions: guest-first learning, CSV datasets, hybrid Python/Sarvam, synthetic-first verification. Preserve the existing learning application and its optional Google/Supabase account flow.

## Scope and evidence

The existing React/Vite app, FastAPI endpoints, Supabase/Postgres migrations, charts, replay, local progress, Sarvam provider, phone and browser call routes, and tests were inspected. The local application showed a sign-in gate on initial learning, while an isolated guest build rendered the welcome, phone call QR and market chart. One-candle free replay reduced the hidden count by one. `/health` responded; local capability response advertised phone, not browser voice, outbound callback or webhook. This does not establish a live call or production deployment.

Baseline: frontend 153 tests; backend 157 passed, 9 skipped out of 166; existing 34 evaluation checker tests passed. Historical instructor eval records (not a fresh live run) show 9/16 instructor and 25/35 multilingual checks passing. No model calls or new telephony charges were incurred by the synthetic pipeline.

### Bug register

| Priority | Defect / reproduction | Likely cause | Verification / status |
|---|---|---|---|
| P0 | As guest with Supabase configured, click Learn / Ask / Practise on welcome; sign-in blocks the journey | Welcome intent called account gate | Entry now opens directly; optional explicit sign-in retained. Verify in configured browser and on production. |
| P0 | Free replay: annotate chart, ask about full data, then Test yourself; prior knowledge can enter the new practice | Shared annotation/conversation state; asynchronous responses can arrive after context changed | Isolated practice state, invalidation of old requests; regression tests. Not a secure blind assessment. |
| P0 | A grounded line with reason `purple elephant` earns `sound`; waiting without a reason earns `sound` | Browser heuristic treated presence as understanding | Now only partial/unsupported from this heuristic. Server still accepts client-reported assessments; do not use this as independent mastery. |
| P0 | Browser network response to free market candles includes the full series even when UI hides later candles | Client-only replay masking | Existing free practice labelled accordingly. New synthetic lab returns the visible prefix only; caller can explicitly request more, so no secure assessment claim. Historical session-owned cursor and authorization still needed. |
| P1 | Instructor replies reference a learner line before one exists; existing evals include invented RSI | Prompt presumed a line, model not constrained by typed verified evidence | Prompt no longer presumes drawings, asks clarify absent context. Fresh held-out live evaluation still needed. |
| P1 | Lesson phases appear scripted even with Sarvam present | Client mock API owns catalog/tutorial sequences. Dynamic free questions call model; errors may silently fall back to scripted answers | Preserve legacy lessons; new lab uses user-driven requests and discloses provider failure. No full agent loop replacement yet. |
| P1 | Sarita phone capability present, browser/outbound/webhook not locally configured | Deployment secrets and verified public endpoints absent/unconfirmed | Configure from Sarvam console, then verify real browser/phone calls and call summaries; no provider success claim. |
| P1 | Webhook event is claimed then summary is written separately | Separate transaction boundaries; failure may lose callback | Make atomic or retryable with idempotent write, add failure/retry tests. |
| P1 | Compact mobile controls can collide | Dense toolbar and fixed layout | Wrapped controls and stacked charts; 375×812 browser verification passed for welcome, market toolbar, replay controls and twins. Other widths/languages remain unverified. |
| P2 | Production bundle large (~839 kB baseline, before gzip) | SDK and chart bundle; code split not yet optimized | Measure and defer unused routes after core journey stabilized. |
| P2 | Market data source entitlement unconfirmed | Data availability and licensing are separate | Strict CSV provenance and permission attestation. Use only historical CSV with independently confirmed rights. |

## One hackathon journey: Market Twins

1. Generate a deliberately controlled, synthetic OHLCV CSV (two separately constructed episodes with matching initial geometry at different price scales and differing continuations).
2. Validate strict regular UTC buckets, finite values, OHLC bounds, positive prices, nonnegative volume and source metadata. Hash input contents and require a historical permission reference for a historical import. No gap filling. First implementation only accepts contiguous intervals; exchange-session gaps require future segmentation support.
3. Scan repeated local price highs and subsequent breakout using ATR-scaled tolerance. Observation and future outcome windows are distinct; the outcome is labeled from actual rows in the fixture, not a model's prediction.
4. Compare normalized observable candle geometry using RMS distance. Require non-overlapping observation+outcome windows and contrasting observed outcomes. Candidate/pair counts and CLI input are bounded.
5. Compose a scenario from a vetted plan; optional model adapter can select a plan and evidence indices. Validate all boundaries and evidence; historical scenarios need explicit expert review. No external model has been invoked in this run. Keep private review records apart from learner views. The UI uses a synthetic preview explicitly pending review.
6. Guest opens Market Twins, sees two charts, checks an uncertainty concept, uncovers one candle at a time or all remaining. User may ask Sarita about a selected chart (existing conversational provider, server reconstructs only visible rows; browser-supplied candles are rejected); provider errors are visible. The concept check is deterministic and **not** an independent learner assessment.

Reproduce:

```sh
mkdir -p data
.venv/bin/python -m backend.market_scout --demo --output data/scout-demo.json
.venv/bin/python -m unittest discover -s backend/tests -q
npm --prefix frontend test
npm --prefix frontend run build
```

The generated private scout report is ignored by git. The observed synthetic run found exactly 2 candidates and 1 contrasting twin pair. The demonstration is engineered fixture evidence, not empirical pattern accuracy, not historical evidence. The report output path must be new (exclusive creation).

Historical import when the data license permits:

```sh
.venv/bin/python -m backend.market_scout --csv data/authorized.csv \
  --instrument BTC/USD --timeframe 15m --source 'provider/export reference' \
  --data-kind historical --permission-ref 'documented license reference' \
  --output data/private-scout-report.json
```

A reference is an operator attestation, not automated verification of authenticity or legal permission. Do not commit the imported CSV or generated private report. The public demo route cannot load arbitrary or historical file paths.

## Hybrid architecture decision

Python owns CSV ingestion, deterministic feature extraction, replay slices, validation, consent/guest state, and durable evidence. A model may propose educational actions, never numerical ground truth. Sarvam conversational chat is the existing live learner interface. The structured draft adapter is an explicit seam, currently tested with a stub rather than a live provider. Keep any managed execution out of the real-time chart/replay path until measured.

Official documentation reviewed (27 Dec 2026):
- [Managed Agents](https://docs.sarvam.ai/managed-agents/overview): hosted session/orchestration, configurable tools, output schemas, tool approval, subdivisions, schedules and triggers. Good candidate for a **background** worker consuming bounded scout candidates through explicit read-only contracts. Remote session storage and additional hops complicate debugging, state synchronization, latency and privacy; compare actual cost and trace quality before migration. Do not assume a specific webhook event contract from overview alone.
- [Voice Agents](https://docs.sarvam.ai/voice-agents/overview): hosted telephony and SDK/web channels, plus custom orchestration with individual speech/chat services. Browser capability in our deployment remains unverified. Keep chart-specific text and current voice path; test interrupt/resume, trace context and channel languages separately.
- [Chat Completions](https://docs.sarvam.ai/api/token-factory/chat-completions): V2 conversation, streaming, tools and structured output. Good for a bounded real-time context request. Use server key only, verify model/feature combination before adding calls.
- [Prism](https://docs.sarvam.ai/api/token-factory/models/sarvam-prism): typed categorical decisions via synchronous `/v2/systemone`, not a generative model; limited documented language set. Use an independently expert-labeled assessment set to compare agreement, false positives, abstention and language performance. Never equate confidence with learner competence.
- [Document AI](https://docs.sarvam.ai/doc-ai/getting-started/overview): parsing and extraction of authorized learning documents. Defer until scenario pipeline is validated; treat extracted text as untrusted input and retain references.
- [Documentation index](https://docs.sarvam.ai/llms.txt): official endpoint/model reference. Language coverage varies by product; do not promise all 23 for voice or Prism without testing.

## End-of-session verification

- Backend: 183 tests total, 174 passed, 9 skipped. Frontend: all 159 passed, typecheck and production build passed. Bundle warning remains (~846 kB main JS).
- Local frontend `http://127.0.0.1:5181/` proxied to new FastAPI process at port 8002; live HTTP returned two 41-candle initial views with 12 hidden each. No provider call was made.
- In-app browser: opened Market Twins as guest, selected an observation, checked deterministic feedback, and clicked Reveal one candle. Both previews advanced from 12 to 11 hidden candles.
- Actual 375×812 viewport: document width and scroll width both 375 CSS px on welcome, Market Twins and legacy market workspace. Welcome buttons had 44px height and separated x-ranges. Twins charts stacked at 351px wide; three replay action buttons stacked at 317×46px. Legacy market toolbar had 44px controls; replay buttons occupy two separate 158.5px cells and a 325px full-width row; one-candle replay reduced hidden count from 178 to 177. Other device widths and translated strings require further coverage.
- Server-side contextual instructor route has tests with a mocked provider, rejects arbitrary candle fields and omits dates/outcome. Live Sarvam credentials, pricing quotas, voice and independent learning improvement were not verified.

## Next implementation (sequenced for submission)

1. Expand guest journey verification to additional phone widths, translated strings and desktop. Confirm branch checks and deploy preview. Record one clean synthetic demo with the real state labels visible.
2. Provide one permission-confirmed CSV and metadata; run Scout and have a qualified reviewer approve/reject a candidate and pair. Build review metrics on a held-out sample. Do not use historical examples to claim predictive accuracy.
3. Wire the structured educational plan selector to an approved Sarvam model with strict output schema, bounded requests and cost traces; if it fails, report failure or explicitly use deterministic practice mode.
4. Add server-owned guest replay sessions, evidence references and event-driven instructor actions (`ask`, `hint`, `explain`, `silence`, `request_reveal`) with authorized tool execution. No automatic unsolicited speech. Validate provider output and evaluate leakage/relevance without live future data.
5. Add independently labeled Prism or human assessment benchmark and structured learning record, then optional Supabase persistence and cross-device sign-in; never store voice transcripts by default. Track scenario approval, pattern precision, comparison quality, latency, token spend, intervention rate, output validation, and repeated held-out learning improvements. Compare old instructor with new on the same tasks.

## Help needed

For the synthetic-first demo no new database, market data API, or paid integration is required. For historical production: an authorized dataset, documented rights, and a person to review the examples. For Sarita: confirm browser/SDK deployment access and webhook signing/auth scheme, configure secrets only server-side, test phone/browser capabilities separately. For final submission: confirm the exact deadline, deployed URL / Vercel access if not already configured, and the intended submission constraints. Preserve existing application; do not merge or ship unfinished work to production solely because the demo compiles.
