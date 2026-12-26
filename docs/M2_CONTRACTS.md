# Milestone 2 shared contracts

Owner: Agent 0 (integration). Specialist agents build against this file. A change to a contract here needs a note in the pull request and Agent 0's review, because other agents depend on it.

Milestone goal: guest onboarding → real conversation with Sarita → relevant lesson → interactive practice → feedback → optional Google sign-in → saved progress → progress restored on a later visit.

## 0. Status labels

Every report, document and UI string that describes an integration uses one of these labels:

- **Live-verified**: exercised against the real provider or database, with the evidence recorded (log line, response ID, database row count, screenshot).
- **Contract-tested**: tested with fixtures or mocks that follow the documented provider contract. Not evidence that the provider works.
- **Configuration-dependent**: code is in place, but it is inactive until the owner supplies configuration.

Never describe a mocked response as working.

## 1. Catalogue (single source of truth)

### Lesson IDs

`first`, `support-resistance`, `role-reversal`, `failed-breakout`, `insufficient-evidence`, `waiting`.

These IDs already exist in `backend/progress.py` (`LessonId`) and `frontend/src/auth/progress.ts` (`LESSON_IDS`). Validate every recommendation against this list. An unknown ID is treated as "no recommendation", never passed through.

### Concept IDs

| Concept ID | Meaning | Taught mainly by |
|---|---|---|
| `candle_reading` | Reading open, high, low and close from a candle | `first` |
| `support` | A floor where buying has held before | `support-resistance` |
| `resistance` | A ceiling where selling has held before | `support-resistance` |
| `role_reversal` | A broken level changing role (ceiling becomes floor) | `role-reversal` |
| `failed_breakout` | Price crossing a level and falling back | `failed-breakout` |
| `insufficient_evidence` | Recognising when a chart does not support a conclusion | `insufficient-evidence` |
| `waiting` | Choosing to wait for confirmation instead of acting | `waiting` |

Concept and lesson IDs live in one generated module per side: `backend/catalog.py` (Agent 3 creates it) and `frontend/src/catalog.ts` (Agent 1 creates it). A backend test and a frontend test each check that both sides list the same IDs (`docs/catalog.json` is the shared fixture both tests read).

## 2. Learning recommendation (one shape for voice, phone and text)

```json
{
  "schema_version": 1,
  "detected_language": "hi-IN",
  "topics_discussed": ["support", "resistance"],
  "learner_proficiency": "beginner",
  "recommended_lesson": "support-resistance",
  "practice_concepts": ["support"],
  "confidence": "medium",
  "reason": "Asked what a floor means on a chart."
}
```

| Field | Type | Rule |
|---|---|---|
| `schema_version` | integer | Always `1` for this milestone |
| `detected_language` | string or null | One of the 23 codes in `backend/sarvam_language.py` `LANGUAGES`, otherwise null |
| `topics_discussed` | array of concept IDs | 0–7 items, unique; unknown values dropped |
| `learner_proficiency` | enum | `new`, `beginner`, `developing`, `unknown` |
| `recommended_lesson` | lesson ID or null | Null when there is not enough information. Unknown ID becomes null |
| `practice_concepts` | array of concept IDs | 0–3 items, unique |
| `confidence` | enum | `low`, `medium`, `high` |
| `reason` | string | At most 160 characters, plain language, **no transcript quotes, names or numbers that identify the learner** |

Producers:

- `POST /api/sarita/recommend` (browser conversation, after the learner ends the call or asks for a lesson).
- Sarita's output variables in the call-ended webhook (phone and browser calls); see section 3.

Consumers: the frontend lesson handoff card, `lesson_recommendations` table, analytics event `lesson_recommended`.

## 3. Sarita output variables

Configured on the deployed agent by the owner after review of `docs/sarita/AGENT_CONFIG.md` (Agent 2 drafts it). Names match section 2 so the webhook parser and `/recommend` share one validator.

| Variable | Type | Permitted values |
|---|---|---|
| `detected_language` | string | One of the 23 language codes, or `unknown` |
| `topics_discussed` | string | Comma-separated concept IDs from section 1 (Sarvam variables are strings; the parser splits) |
| `learner_proficiency` | string | `new`, `beginner`, `developing`, `unknown` |
| `recommended_lesson` | string | A lesson ID from section 1, or `none` |
| `practice_concepts` | string | Comma-separated concept IDs, at most 3, or empty |
| `briefing_delivered` | Enum `true` / `false` | Existing variable: true when Sarita explained what ChartSense is and how to start a lesson. Sarvam output variables are String or Enum only, so the parser accepts the strings and a JSON boolean |
| `call_summary` | string | At most 300 characters, the learning content only, written about "the learner" with no names, numbers, places or quotes. Stored only with consent (section 6) |

The existing parser in `backend/sarita_calls.py` reads `topics_discussed` and `briefing_delivered` with free-text topic mapping. It moves to the shared validator; the old free-text aliases stay accepted for compatibility.

## 3a. Changes after Agent 2's audit (2026-12-26, accepted by Agent 0)

1. **Voice languages: 12, not 23.** Sarvam Voice Agents support English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and Assamese. The frontend maps language codes to the SDK's `initial_language_name`. For the other 11 interface languages, voice starts without a language and the UI says so; text lessons stay in all 23.
2. **Browser-call linking is off.** Sarvam documents the call-ended webhook for inbound deployments and campaigns only, and no payload field is documented to carry the SDK `reference_id`. The in-app `/recommend` result is the handoff. Candidate fallbacks for later: the Analytics API by `interaction_id`, or the agent's on-end hook.
3. The browser sends `user_identifier: "chartsense-web"`, `user_identifier_type: "custom"`; the server substitutes the hashed identity. The browser never sets `initial_bot_message` or `initial_state_name`.
4. `/api/sarita/recommend` requires the guest token or a verified sign-in, with a per-identity daily limit (`SARITA_RECOMMEND_PER_IDENTITY_PER_DAY`, default 30).
5. The store has `durable` (voice issuance refuses an in-memory store in production) and `release_voice_session` (a provider failure after reservation still counts against the limit, because a timeout may already have opened a billable session).
6. Provider-side maximum call duration exists (agent Settings, up to 60 minutes); the owner sets it to 8 minutes. Until then only the browser-side limit applies.

## 3b. Live agent facts (owner, from Sarvam, 2026-12-26)

- Agent `Trading-Bud-4013cd7f-1a6b`, inbound deployment `Trading-Bud-b6ffae2d-d70a`, published version 6, active, phone number configured.
- **11 voice languages**: English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Tamil, Telugu, Punjabi, Odia, Marathi, with automatic switching. This replaces the 12 in 3a; Assamese is not configured (and not in the SDK). ChartSense keeps 23 interface languages and labels the rest as text-only.
- **Existing output variables**: `call_summary`, `briefing_delivered` (values `yes`/`no`), `topics_asked`. The webhook parser reads `topics_asked` (falling back from `topics_discussed`) and normalises `briefing_delivered` from yes/no/true/false or a boolean. The other four variables in section 3 are proposals until the owner adds them.
- **Maximum session duration** is currently 900 seconds on Sarvam; the approved limit is 480. Until the owner changes it, Sarvam enforces 15 minutes and the browser enforces 8.
- 13 knowledge bases; 2 are scanned images without extractable text and need remediation (OCR or re-upload as text).
- An anonymised webhook example is a fixture only, not evidence of a received live webhook. Web SDK availability is unverified; browser voice stays hidden until a live session succeeds.

## 4. HTTP routes

Existing routes keep their contracts (`docs/API_CONTRACTS.md`, `docs/AUTH_PROGRESS.md`). New or changed routes:

### 4.1 Voice session issuance (Agent 2)

`GET /api/sarita/voice/orgs/{org}/workspaces/{ws}/apps/{app}/url?interaction_type=...&version=...&user_identifier=...&user_identifier_type=...`

This path is the one the official SDK (`@sarvam/voice-agents-sdk`, `SocketManager.constructUrl`) requests when its `baseUrl` is `/api/sarita/voice/`. The browser's path and query values are **ignored**; the server uses `SARITA_ORG_ID`, `SARITA_WORKSPACE_ID`, `SARITA_AGENT_ID`, `SARITA_APP_VERSION` and `SARITA_VOICE_AGENTS_API_KEY` from its environment and calls Sarvam's signed-URL endpoint. The `X-API-Key` header the SDK sends is ignored (the frontend sends an empty key).

Headers from the browser (via SDK `customHeaders`): `X-ChartSense-Guest: <guest token>` always; `Authorization: Bearer <Supabase token>` when signed in.

Before calling Sarvam the server:

1. Resolves an identity: verified Supabase user ID, otherwise the signed guest token (4.2). No identity → `401`.
2. Enforces daily limits durably in Postgres (`voice_sessions`, section 5): per identity `SARITA_VOICE_PER_IDENTITY_PER_DAY` (default 3), global `SARITA_VOICE_GLOBAL_PER_DAY` (default 100), counted per UTC day. Over the limit → `429` with `{"code": "voice_limit_identity" | "voice_limit_global", "retry_after_seconds": n}` and header `x-retry-after` (the SDK reads it).
3. Records the issuance (hashed identity, hashed reference ID, linked learner ID only when signed in and history opt-in is on).

Response `200`: `{"url": "<signed wss url>", "reference_id": "<id>"}`, exactly what the SDK expects. `Cache-Control: no-store`. The provider body is never echoed on failure: `502 {"code":"voice_provider_error"}`, `503 {"code":"voice_not_configured"}`.

Session length: `SARITA_VOICE_MAX_SECONDS` (default 480). The client ends the session at the limit, and Agent 2 must check whether the Sarvam agent has a provider-side maximum call duration; if it does, the owner sets it to 8 minutes. The milestone report must say which enforcement exists.

### 4.2 Guest token (Agent 2)

`POST /api/sarita/guest` → `{"guest_token": "<opaque>", "expires_at": "..."}`. An HMAC-signed random ID (`CHARTSENSE_GUEST_SECRET`, backend only), valid 30 days, kept in `localStorage` key `chartsense.guest-token`. Issuance is rate-limited per client IP hash. It identifies a browser for voice limits only; it never identifies a person and is not linked to an account.

### 4.3 Recommendation (Agent 2)

`POST /api/sarita/recommend`

```json
{ "turns": [{"role": "learner" | "sarita", "text": "..."}], "language": "hi-IN" | null, "lesson_context": "support-resistance" | null }
```

At most 12 turns, 600 characters each. Returns the section 2 object. Turns are processed in memory and **never written to disk, logs or the database**. The UI discloses this before sending ("To suggest a lesson, ChartSense sends the last part of this conversation to Sarvam. It is not saved."). Uses `sarvam-105b-conversations` with JSON output, validated by the shared validator; one retry on invalid JSON, then a null recommendation with `confidence: "low"`.

### 4.4 Capabilities (Agent 2, extends existing)

`GET /api/sarita/capabilities` → `{"inbound_webhook": bool, "outbound_call": false, "browser_voice": bool, "phone": bool, "limits": {"per_identity_per_day": 3, "max_seconds": 480}}`. `browser_voice` is true only when every voice setting is present. `outbound_call` stays false this milestone.

### 4.5 Learner state (Agent 3; all require `Authorization`, all scoped to the token's user)

| Route | Purpose |
|---|---|
| `GET /api/me/data` | Existing snapshot, extended with `mastery` and `recent_recommendations` |
| `PUT /api/me/data` | Existing explicit save, unchanged |
| `POST /api/me/attempts` | Existing, extended with optional `session_id`, `concept_ids`, `assessment` (`sound`, `partial`, `unsupported`), `client_attempt_id` (UUID, idempotent) |
| `POST /api/me/sessions` / `PATCH /api/me/sessions/{id}` | Start and finish a learning session (lesson ID, source `home` / `sarita_voice` / `sarita_phone` / `lesson_list` / `market`, recommendation ID if any) |
| `POST /api/me/recommendations` | Save a recommendation the learner accepted or dismissed (`accepted` boolean), only when signed in |
| `GET /api/me/conversations` | Consented summaries |
| `DELETE /api/me/conversations` | Delete every saved summary |
| `DELETE /api/me` | Delete all ChartSense data for this account (learner profile cascade). Does not delete the Supabase Auth user; the response says how to request that |
| `PUT /api/me/data` with `settings.cloud_history_opt_in` | Turning history off also deletes saved summaries in the same transaction |

Guest progress stays in the browser. Saving it to an account stays an explicit action, as today.

### 4.6 Analytics (Agent 4 defines, Agent 3 stores)

`POST /api/events` with `{"events": [{"name": "...", "schema_version": 1, "occurred_at": "...", "props": {...}}]}`, at most 20 per request. Anonymous: a random per-browser `install_id` (`localStorage` `chartsense.install-id`), no account ID, no IP stored, no free text. The server rejects unknown event names and unknown props using the taxonomy in `docs/ANALYTICS.md`. Retention 180 days.

## 5. Database (migration `0002_learning_loop`, Agent 3)

Every table is in the private `chartsense` schema, RLS enabled, browser roles revoked (as in `0001`). The FastAPI service is the only writer and scopes every learner query to the verified user ID.

| Table | Why it is needed now | Owner / relationship | Retention | Personal data |
|---|---|---|---|---|
| `learning_sessions` | Measures the journey (recommendation → lesson → practice) and groups attempts | `learner_id` → `learner_profiles` (cascade) | Until account deletion | None beyond learner ID |
| `practice_attempts` (extend) | Add `session_id`, `concept_ids`, `assessment`, `client_attempt_id` unique per learner | existing | Until account deletion | None |
| `concept_mastery` | Current estimate per concept, recomputed from attempts by a pure function (section 7) | `learner_id` + `concept_id` primary key | Until account deletion | None |
| `lesson_recommendations` | Which recommendation was shown and whether it was followed | `learner_id`; optional `session_id` | Until account deletion | `reason` text only (section 2 rules) |
| `sarita_conversations` | Consented summaries for learning continuity | `learner_id`; only written when `cloud_history_opt_in` is true at write time | Deleted on opt-out, on request, or after 180 days | `call_summary` + topics; never transcript, recording, phone number |
| `voice_sessions` | Durable limit enforcement and safe webhook correlation | `identity_hash`; `learner_id` nullable, set only when signed in **and** opted in | 30 days, then deleted | Hashes only |
| `webhook_events` | Durable deduplication of Sarvam deliveries | `dedup_hash` unique | 30 days | Hash, received time, status only |
| `analytics_events` | First-party product analytics | `install_id` (random), no learner ID | 180 days | None |

Not created this milestone: anything for outbound calling, phone-number storage or raw transcripts.

Retention is enforced by a cleanup function `backend/retention.py` that deletes expired rows; it runs at startup at most once a day and from a documented command. (A Vercel cron needs approval if it costs money.)

## 6. Conversation ↔ learner association

- Browser voice: linked only if the learner is signed in **and** opted into history when the voice session was issued. Link key: the hashed `reference_id` recorded at issuance. The webhook links a result only if the verified payload carries the same reference. **The payload field that carries it is unconfirmed until a real delivery is captured**; until then, browser-call summaries are not linked (configuration-dependent).
- Phone calls: never linked to an account. Their structured result may still produce an aggregate analytics event.
- Webhook processing: verify the signature on the raw bytes → insert the `webhook_events` row (`ON CONFLICT DO NOTHING`; a conflict returns `200 {"duplicate": true}`) → validate → write linked rows in the same transaction. Retried deliveries are safe.

## 7. Mastery rules (transparent, shown to the learner)

Inputs: the learner's attempts for a concept. Each attempt has `scenario_id`, `assessment` and `hints_used`.

- `not_started`: no attempts.
- `practising`: at least one attempt.
- `developing`: at least one `sound` assessment.
- `demonstrated`: `sound` assessments on at least **two different scenarios**, at most one hint in each of those, and the most recent attempt is not `unsupported`.

The estimate always shows its evidence ("2 different charts read soundly, 1 hint used") and is labelled an estimate. Lesson completion alone never raises status above `practising`.

`assessment` is decided per lesson by `frontend/src/learning/assess.ts` (Agent 1) from rules that do not depend on the random outcome. For example: in `insufficient-evidence` choosing "not enough to tell" is `sound`; in `waiting` choosing to wait is `sound`; in line lessons a line within tolerance of the level plus a stated reason is `sound`. It is computed in the browser, so it is the learner's own record, not a trusted grade.

## 8. Frontend integration points (Agent 1)

- A `SaritaVoice` panel (new folder `frontend/src/sarita/`) uses the SDK with `apiKey: ""`, `baseUrl: "/api/sarita/voice/"`, `customHeaders` from 4.1, `initial_language_name` from the language picker when chosen by hand, and `agent_variables` `{ "chartsense_lesson": <lesson ID or "none">, "chartsense_screen": "home" | "lesson" | "market" }`. Agent variables are browser-controlled and never trusted for identity.
- States shown: idle, connecting, listening, thinking, speaking, muted, ended, error (limit reached, mic blocked, provider down, not configured). Every error offers the text instructor instead.
- Until the owner's Voice Agents configuration exists, the panel runs against a local mock of the 4.1 route and is labelled "Voice preview (not connected)" in development builds only; production hides it when `browser_voice` is false.
- Telephone and browser voice are visibly different: "Call on your phone" and "Talk here in the browser".

## 9. Branches and file ownership

| Agent | Branch (from `m2/integration`) | Owns | Must not edit |
|---|---|---|---|
| 0 | `m2/integration` | `docs/M2_CONTRACTS.md`, `docs/CONFIGURATION_CHECKLIST.md`, `docs/catalog.json`, `vercel.json`, deployment files, final merges | — |
| 1 | `m2/frontend` | `frontend/src/sarita/`, `frontend/src/learning/`, `frontend/src/catalog.ts`, changes in `frontend/src/call/`, `entry/`, `workspace/`, `auth/` UI, `styles.css`, `frontend/package.json` | `backend/`, `frontend/src/analytics/` |
| 2 | `m2/voice` | `backend/sarita_*.py`, new `backend/sarita_voice.py`, `backend/recommend.py`, `backend/guest.py`, `docs/SARITA_INTEGRATION.md`, `docs/sarita/` | `backend/progress.py`, migrations, `frontend/` |
| 3 | `m2/learner-state` | `backend/db*.py`, `backend/progress.py`, `backend/catalog.py`, `backend/retention.py`, `backend/analytics_store.py`, `backend/migrations/`, `docs/DATABASE.md`, `docs/AUTH_PROGRESS.md` | `backend/sarita_*.py`, `frontend/` |
| 4 | `m2/quality` | `evals/`, `docs/ANALYTICS.md`, `docs/EVALUATIONS.md`, `frontend/src/analytics/`, `e2e/`, `docs/RELEASE_READINESS.md` | application logic outside `analytics/` |

Shared touch points, resolved by Agent 0 at merge: `backend/app.py` router registration (Agents 2 and 3 each add one `include_router` line), `.env.example` and `frontend/.env.example` (append-only, one block per agent), `backend/requirements.txt`.

Agent 2 needs Agent 3's `voice_sessions` and `webhook_events` tables. Until they merge, Agent 2 codes against a small repository interface (`backend/sarita_store.py`, owned by Agent 2) with an in-memory implementation for tests, and Agent 3 provides the SQL implementation of that interface.

Every agent: tests with every change, the regression suites stay green (78 frontend, 69 backend at the start), no secrets in commits, and a record in `docs/agents/<agent>.md` of changes, tests run with actual results, blockers and decisions.
