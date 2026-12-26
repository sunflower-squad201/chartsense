# Release readiness (Milestone 2)

Skeleton owned by Agent 4; filled in at integration by Agent 0 and the owner. Each row needs evidence before it is ticked: a log line, response ID, row count, screenshot or test output, with date. Use the labels from docs/M2_CONTRACTS.md section 0. Never record secrets, phone numbers, emails or transcripts as evidence.

Status key: `[ ]` not done, `[~]` partial or contract-tested only, `[x]` done with evidence.

## Milestone journey (e2e/README.md)

| # | Step | Status | Label | Evidence |
|---|---|---|---|---|
| 1 | Guest onboarding | [~] | Contract-tested (Playwright, local dev, scripted instructor) | `e2e` test 1 passing, 2026-12-26 |
| 2 | Real conversation with Sarita (browser voice) | [ ] | Configuration-dependent | |
| 2b | Inbound phone call to Sarita | [ ] | Configuration-dependent | Call time + webhook log line |
| 3 | Relevant lesson from the conversation | [~] | Text matcher contract-tested; Sarita recommendation pending | `e2e` test 3 passing |
| 4 | Interactive practice | [~] | Lesson opens (automated); drawing manual | `e2e` test 4 passing |
| 5 | Feedback | [ ] | Manual | |
| 6 | Optional Google sign-in | [ ] | Owner only | |
| 7 | Saved progress | [ ] | Owner only | `PUT /api/me/data` status, row count |
| 8 | Progress restored on a later visit | [~] | Guest reload automated; signed-in owner only | `e2e` test 8a passing |

## AI quality (docs/EVALUATIONS.md)

| Check | Status | Evidence |
|---|---|---|
| Instructor suite run live against the release build | [ ] | Baseline only: 9/16 deterministic, 2026-12-26 |
| Multilingual suite run live | [ ] | Baseline only: 25/35 deterministic |
| No safety-check failures (trade instruction, guarantee, target, prediction) | [~] | 51/51 in baseline |
| `no_phantom_line` failures fixed or accepted by the owner | [ ] | 15 in baseline |
| Recommendation suite run live, both "Hello" → null and language-following cases pass | [ ] | Route not merged |
| Sarita suite: replies captured from a test call and scored | [ ] | |
| Human rubric scoring by two reviewers, no 0 on uncertainty or safety | [ ] | |
| Native-speaker review of non-English fixtures | [ ] | |

## Voice and phone

| Check | Status | Evidence |
|---|---|---|
| `GET /api/sarita/capabilities` reports `browser_voice: true` in production | [ ] | |
| Daily limits enforced (identity and global), 429 shown with text-instructor fallback | [ ] | |
| Session length limit: client and provider-side enforcement stated | [ ] | |
| Webhook signature verified; duplicate delivery returns `{"duplicate": true}` | [ ] | |
| Mic blocked / provider down / not configured states each offer the text instructor | [ ] | |

## Data, privacy and analytics (docs/ANALYTICS.md)

| Check | Status | Evidence |
|---|---|---|
| `POST /api/events` accepts the client's batch shape (`install_id` top level) | [ ] | Needs Agent 3 route merged with the allowlist edits |
| Server allowlist equals docs/ANALYTICS.md | [ ] | |
| No IP or headers stored with events | [ ] | |
| `VITE_ANALYTICS=off` sends nothing | [~] | Vitest kill-switch test |
| Retention cleanup deletes expired rows (events 180 d, voice/webhook 30 d, summaries 180 d) | [ ] | |
| Conversation summaries stored only with opt-in; opt-out deletes them | [ ] | |
| `DELETE /api/me` removes learner data | [ ] | |
| No secrets in the repository or browser bundle | [ ] | |

## Regression suites at release commit

| Suite | Expected | Actual | Evidence |
|---|---|---|---|
| Backend unittest | all pass | | |
| Frontend Vitest + typecheck | all pass | | |
| Eval checker unit tests | all pass | | |
| Playwright (`e2e`) | automated tests pass | | |

## Deployment (Vercel)

| Check | Status | Evidence |
|---|---|---|
| No paid plan or service enabled without owner approval | [ ] | |
| Cold start and AI latency measured on the deployment (p50/p95 per provider) | [ ] | |
| Webhook reachable and verified on the deployment | [ ] | |

## Sign-off

| Role | Name/initials | Date | Notes |
|---|---|---|---|
| Owner | | | |
| Agent 0 (integration) | | | |
