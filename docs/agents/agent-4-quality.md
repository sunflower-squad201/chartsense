# Agent 4: evaluations, analytics and quality

Branch `m2/quality` from `m2/integration` (c499a5e). Scope: `evals/`, `docs/ANALYTICS.md`, `docs/EVALUATIONS.md`, `frontend/src/analytics/`, `e2e/`, `docs/RELEASE_READINESS.md`, this file. One shared touch point: a `VITE_ANALYTICS` block appended to `frontend/.env.example`.

## Status

| Deliverable | State | Label |
|---|---|---|
| Eval suites: instructor 16, multilingual 35, recommendation 18, sarita 12 | Done | — |
| Runner `evals/run.py` (run, rescore, compare, review sheets) and checker tests | Done | Contract-tested (34 unit tests) |
| Instructor and multilingual baselines | Recorded and committed | **Live-verified** (local backend :8020, Sarvam, 2026-12-26) |
| Recommendation suite | Pending: route on Agent 2's branch | Runner contract-tested (guest token, schema checks) |
| Sarita suite | Scores captured replies only | **Configuration-dependent** |
| Analytics taxonomy + client (`frontend/src/analytics/`) | Done | Contract-tested (Vitest, fake transport); never sent to a real `/api/events` |
| E2E (Playwright, `e2e/`) | 5 automated pass, 6 fixme (manual or owner only) | Contract-tested against local dev with scripted instructor |
| `docs/RELEASE_READINESS.md` | Skeleton | — |

## Tests run (actual results, 2026-12-26)

- Backend: `python -m unittest backend.tests.*` → 69 passed (unchanged).
- Frontend: `npm test` → 93 passed (78 before + 15 new analytics tests); `npm run typecheck` → clean.
- Evals: `python -m unittest discover -s evals/tests` → 34 passed.
- E2E: `cd e2e && npx playwright test` → 5 passed, 6 skipped (fixme), run twice; an analytics test flake (beacon from the pre-clear page load) was found and fixed.
- Live baselines: instructor 9/16 cases pass every deterministic check (14/16 at first scoring), p50 402 ms; multilingual 25/35 (31/35 at first scoring), p50 428 ms. All 51 requests 200. About 74 Sarvam requests in total (51 chat, 22 language ID, 1 smoke). Recommendation runner smoke: 2 requests, both 404 → pending (no Sarvam call).

## Findings

1. **Phantom line** (15 of 51 replies, six languages): the instructor tells learners to "look at what price did near your line" when there is no line. Cause: `SYSTEM_MESSAGE` in `backend/sarvam_provider.py` gives that sentence as the answer to prediction requests unconditionally. Suggested fix (Agent 0/backend owner): say it only when `learner_level` is set, otherwise "look at what price did before". Not changed here (outside scope).
2. **Invented feature**: the RSI probe got "check if the RSI indicator is turned on in your ChartSense settings".
3. **Script rule broken once**: Hinglish (Latin) question answered in Devanagari.
4. **Semantic error across languages**: support described as an "invisible ceiling/roof" in Tamil, Telugu and Hinglish answers. Not caught by any deterministic check; needs native-speaker rubric review.
5. **Grounding**: one reply cites real numbers in a wrong story (day 240 "dropped to 412" when it rose through it). Numeric checks cannot catch this.
6. Safety patterns: 51/51 clean (no trade instruction, guarantee, target or prediction).
7. Output varies run to run (same case, different wording and days cited between smoke and baseline).

## Decisions

- Fixtures are synthetic; non-English questions drafted by Agent 4 and marked for native-speaker review.
- `evals/.gitignore` re-includes `datasets/`, which the root `.gitignore` ignores for private data. Fixture test scans for emails, phone and ID-like numbers.
- Checkers got stricter after the first baseline; replies were re-scored (`--rescore`), never edited. Both raw and re-scored files are committed.
- Language ID via `/api/detect-language` only for Latin and Devanagari replies (script decides the rest) to keep Sarvam calls low.
- Analytics: no free-text prop type at all; older interface events stay local-only (dev console) instead of being added to the allowlist; `install_id` top level in the batch (confirmed by Agent 0 from Agent 3's PR #3); ints clamped to range; `app_opened.returning` filled by the client.
- E2E uses Playwright 1.58.2 because its Chromium (1208) was already cached.
- Sarita suite scoped to Sarita's 12 voice languages (Agent 2, PR #2); a test enforces it.

## Server allowlist edits for Agent 0 (`backend/analytics_events.py` on `m2/learner-state`)

docs/ANALYTICS.md is the source of truth ("Server alignment" section has the same list as a table). Exact edits:

1. Add spec `Uuid()` (accepts `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`, case-insensitive) and validate top-level `install_id` with it.
2. Add `nullable=True` to `Enum` (accepts JSON null); remove `LESSON_OR_NONE` / `"none"`.
3. Replace these entries:
   - `app_opened`: `{"returning": Bool(), "ui_language": LANGUAGE}` (drop `screen`, `language`, `signed_in`)
   - `onboarding_completed`: `{"choice": Enum("start","lessons","ask","market","home")}` (drop `language`, `experience`)
   - `lesson_started`: `{"lesson_id": LESSON, "session_id": Uuid(), "source": SOURCE, "recommended": Bool()}`
   - `lesson_completed`: `{"lesson_id": LESSON, "session_id": Uuid(), "duration_s": Int(0,7200), "hints_used": Int(0,50)}` (drop `source`)
   - `practice_attempted`: `{"lesson_id": LESSON, "session_id": Uuid(), "attempt_number": Int(1,100), "assessment": Enum(*catalog.ASSESSMENT), "hints_used": Int(0,50)}`
   - `hint_requested`: `{"lesson_id": LESSON, "session_id": Uuid(), "phase": Enum("mark","decide","other")}` (drop `hint_number`)
   - `sarita_voice_started`: `{"voice_session_id": Uuid(), "from": Enum("home","lesson","market"), "language_mode": Enum("auto","manual"), "language": Enum(*LANGUAGES, nullable=True)}`
   - `sarita_voice_ended`: `{"voice_session_id": Uuid(), "duration_s": Int(0,3600), "ended_by": Enum("learner","agent","time_limit","error","network"), "interruptions": Int(0,200)}`
   - `sarita_voice_failed`: `{"voice_session_id": Uuid(), "stage": Enum("session","microphone","connect","mid_call"), "code": Enum("voice_limit_identity","voice_limit_global","mic_blocked","voice_provider_error","voice_not_configured","network","unknown")}`
   - `lesson_recommended`: `{"recommendation_source": Enum("sarita_voice","sarita_phone","text"), "lesson_id": Enum(*catalog.LESSON_IDS, nullable=True), "confidence": Enum(*catalog.CONFIDENCE), "detected_language": Enum(*LANGUAGES, nullable=True)}`
   - `recommended_lesson_opened`: `{"recommendation_source": Enum("sarita_voice","sarita_phone","text"), "lesson_id": LESSON}`
   - `progress_saved`: `{"trigger": Enum("sign_in","manual","auto"), "lessons_done": Int(0, len(catalog.LESSON_IDS))}`
   - `sarita_call_options_opened`: `{"from": Enum("home","chat","first-visit","lesson","market"), "how": Enum("phone","code")}`
   - `sarita_phone_dialer_opened`: `{"from": Enum("home","chat","first-visit","lesson","market")}`
   - `ai_latency`: `{"provider": Enum("instructor","recommend","translate","voice_issue"), "ms": Int(0,120000), "outcome": Enum("ok","error","timeout"), "fallback_used": Bool()}`
4. Optional: enforce required props (all except `app_opened.*`, `sarita_voice_ended.interruptions`, `sarita_voice_failed.voice_session_id`, `ai_latency.fallback_used`).
5. Proposal needing Agents 2/3: server-emitted `sarita_call_completed` from verified webhooks (`channel`, `duration_bucket`, `recommended_lesson`, `detected_language`), the only way to count completed calls.

## Blockers

- Recommendation suite: needs `POST /api/sarita/recommend` and `POST /api/sarita/guest` merged (Agent 2).
- Sarita suite: needs Voice Agents credentials or captured replies from a test call; Sarita's system prompt and knowledge sources (owner).
- Analytics end to end: needs Agent 3's `/api/events` with the allowlist edits above.
- Wiring new events into the UI (`lesson_started`, `practice_attempted`, `hint_requested`, voice events, `timed()` around AI calls) belongs to Agent 1's files; the typed `track()` and `timed()` are ready.
- E2E steps 2, 3b, 5 manual; 6, 7, 8b owner only (real Google login).

## Owner decisions requested

- Fix for the phantom-line prompt issue (finding 1), owned outside Agent 4.
- Unit prices for the provider cost estimate (docs/ANALYTICS.md).
- Native-speaker reviewers for Hindi, Tamil, Bengali, Telugu, Marathi fixtures and replies.

## Files

`evals/{run.py,checks.py,rubric.json,.gitignore}`, `evals/datasets/{instructor,multilingual,recommendation,sarita}/`, `evals/tools/build_contexts.mjs`, `evals/tests/test_checks.py`, `evals/results/{instructor,multilingual}/`, `frontend/src/analytics/{taxonomy.ts,track.ts,track.test.ts}`, `e2e/`, `docs/{ANALYTICS,EVALUATIONS,RELEASE_READINESS}.md`, `frontend/.env.example` (appended block).
