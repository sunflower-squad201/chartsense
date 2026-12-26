# ChartSense database

The browser stays fully usable without an account. A hosted Supabase PostgreSQL database stores signed-in learning progress; guest progress stays in the browser until the learner explicitly saves it to an account.

## Local setup

Run these commands at the repository root. Keep the actual `DATABASE_URL` only in the ignored root `.env`, never in a browser bundle, Git, issue or screenshot. Use a Supabase session pooler URI when the direct connection is not reachable. The backend requires TLS; set `sslmode=verify-full` and configure the root certificate for certificate-verified connections in production.

```sh
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m backend.db
.venv/bin/python -m alembic upgrade head --sql
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m alembic current
```

The third command previews migration SQL without connecting. The fourth changes the configured database. The final command should show `0002_learning_loop (head)`. Do not run downgrades on a database containing learner data without a backup and an explicit decision: downgrading 0002 drops every learning-loop table.

## Migrations

| Revision | Contents |
|---|---|
| `0001_learner_state` | `learner_profiles`, `learner_settings`, `lesson_progress`, `practice_attempts` |
| `0002_learning_loop` | Extends `practice_attempts`; adds `learning_sessions`, `concept_mastery`, `lesson_recommendations`, `sarita_conversations`, `voice_sessions`, `recommend_usage`, `webhook_events`, `analytics_events` |

Every table is in the private `chartsense` schema, with RLS enabled and no policies, and all privileges revoked from `PUBLIC`, `anon` and `authenticated`. Supabase's Data API therefore cannot reach these tables from the browser. The FastAPI service is the only reader and writer; it verifies the Supabase access token and scopes every learner query to that verified user ID. The service currently connects with the migration credential, which bypasses RLS. Before public launch, a separate least-privilege runtime role should be created (decision for the owner, see below).

Catalogue values (lesson IDs, concept IDs, enums) are enforced with `CHECK` constraints. 0002 freezes those lists; a catalogue change needs a new migration (`backend/tests/test_catalog.py` fails if they drift).

## Table review for migration 0002

The owner asked for no speculative infrastructure. Each table below was checked against the milestone journey (guest onboarding → Sarita → lesson → practice → feedback → optional sign-in → saved progress → restored progress).

### Kept

| Table | Purpose (why now) | Owner and relationships | Retention | Access | Personal data |
|---|---|---|---|---|---|
| `practice_attempts` (extended) | Adds `session_id`, `concept_ids`, `assessment`, `client_attempt_id`. Mastery needs the assessment and concepts; `client_attempt_id` makes a retried submit safe. | Learner (cascade from `learner_profiles`). `(learner_id, session_id)` is a composite foreign key to `learning_sessions(learner_id, id)`, so an attempt can only point at the same learner's session. `(learner_id, client_attempt_id)` is unique. | Until account deletion | `POST /api/me/attempts`, read in `GET /api/me/data` (latest 10) | None |
| `learning_sessions` | Groups attempts into one pass through a lesson and records how the learner got there (`source`, `recommendation_id`). Without it, "did the recommended lesson lead to practice?" cannot be answered. | Learner (cascade). `(learner_id, recommendation_id)` is a composite foreign key to `lesson_recommendations(learner_id, id)`. | Until account deletion | `POST /api/me/sessions`, `PATCH /api/me/sessions/{id}` | None |
| `concept_mastery` | The current estimate per concept, shown to the learner with its evidence. A **derived** table: fully rebuilt from `practice_attempts` by `backend/mastery.py` in the same transaction as each attempt insert, so it can never drift from attempts and can be dropped and rebuilt without loss. Kept (instead of computing on every read) so `GET /api/me/data` stays one cheap read as attempt history grows. | Learner (cascade). Primary key `(learner_id, concept_id)`. | Until account deletion | Written only by attempt insert; read in `GET /api/me/data` | None |
| `lesson_recommendations` | A recommendation the signed-in learner accepted or dismissed. Needed to restore "what Sarita suggested" on a later visit and to measure recommendation accuracy. | Learner (cascade). Referenced by `learning_sessions.recommendation_id`. | Until account deletion | `POST /api/me/recommendations`; latest 5 in `GET /api/me/data` | `reason` (≤160 chars). Text containing `@`, a URL or a run of 4+ digits is replaced by an empty string before storage. |
| `sarita_conversations` | Consented learning summaries so Sarita and the learner can pick up where they left off. | Learner (cascade). Written only by `SqlSaritaStore.save_conversation_summary`, which checks `cloud_history_opt_in` inside the writing transaction while holding a share lock on the settings row. | Deleted on opt-out (same transaction as the setting change), on `DELETE /api/me/conversations`, on `DELETE /api/me`, or after 180 days | `GET`/`DELETE /api/me/conversations` | `summary` (≤300 chars, about "the learner") and concept IDs. Never a transcript, recording or phone number. |
| `voice_sessions` | Durable daily voice limits (per identity and global) that survive serverless restarts, and the hashed reference ID that lets a webhook result be linked safely. | No owner: identity is a hash. `learner_id` is set only when the learner was signed in **and** opted in at issuance (checked in SQL); `ON DELETE SET NULL`, and cleared on opt-out or account deletion. | 30 days | `SqlSaritaStore` only (no HTTP route reads it) | Hashes only |
| `recommend_usage` | Per-identity daily cap on `POST /api/sarita/recommend` (each call costs a model request). One counter row per `(identity_hash, UTC day)`, incremented by a single atomic upsert (`INSERT … ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < limit RETURNING`). A separate table, not columns on `voice_sessions`: that table is a ledger with one row per voice issuance, and mixing counter rows into it would distort the voice limits and the webhook correlation. | No owner: identity is a hash. Primary key `(identity_hash, day)`. | 30 days (by `updated_at`) | `SqlSaritaStore.consume_recommendation` only | Hashes only |
| `webhook_events` | Durable deduplication of Sarvam deliveries: retried webhooks must not write twice. | No owner. `dedup_hash` primary key. | 30 days | `SqlSaritaStore.claim_webhook` | Hash, status, received time |
| `analytics_events` | First-party product analytics for the milestone funnel. | No owner: random per-browser `install_id`, no learner ID, no IP, no free text (props are allowlisted enums, bounded integers and booleans). | 180 days (by `received_at`) | `POST /api/events` (anonymous) | None |

### Changed from the contract proposal

- **`lesson_recommendations.session_id` dropped.** The contract listed an optional `session_id` on recommendations *and* a recommendation ID on sessions. Keeping both makes a cycle that can disagree. The link lives in one place: `learning_sessions.recommendation_id` (a recommendation is saved first, then the lesson session that follows it points back).
- **Composite same-learner foreign keys** on `practice_attempts → learning_sessions` and `learning_sessions → lesson_recommendations`, so the database itself refuses a cross-account reference even if application code had a bug.
- **`voice_sessions.status` (`pending`/`issued`/`failed`) and `day`** added so a limit slot can be reserved atomically before calling Sarvam (advisory lock per UTC day, global limit checked before the per-identity limit). If the provider call fails, `release_voice_session` marks the row `failed` **but it still counts against both daily limits**. This is Agent 2's decision: a timed-out provider call may already have opened a billable session, so the slot is not given back.

### Not created

- A table of mastery evidence or attempt history snapshots: evidence is recomputed from attempts.
- A consent audit log: the current consent state is the setting; nothing needs consent history yet.
- Anything for outbound calling, phone-number storage, raw transcripts or recordings (contract section 5).
- A table for guest progress: guest progress stays in the browser.

## Retention

`backend/retention.py` deletes expired rows in one transaction:

| Table | Deleted when |
|---|---|
| `sarita_conversations` | `created_at` older than 180 days |
| `analytics_events` | `received_at` older than 180 days |
| `voice_sessions` | `created_at` older than 30 days |
| `webhook_events` | `received_at` older than 30 days |
| `recommend_usage` | `updated_at` older than 30 days |

```sh
.venv/bin/python -m backend.retention --dry-run   # counts only
.venv/bin/python -m backend.retention             # deletes
```

`retention.run_if_due()` is provided for app startup (at most once per day per process; never raises). It is not wired into `backend/app.py` yet: Agent 0 decides where startup hooks go. A scheduled Vercel cron needs owner approval if it costs money. `GET /api/me/conversations` also hides summaries older than 180 days, so a late cleanup run never shows expired data.

## Account and consent deletion

- `PUT /api/me/data` with `settings.cloud_history_opt_in: false` writes the setting, deletes every saved summary and clears voice-session links, in one transaction.
- `DELETE /api/me/conversations` deletes every summary.
- `DELETE /api/me` deletes the learner profile; every learner-owned row cascades; voice-session rows keep only their hashes. The Supabase Auth user is not deleted (see `docs/AUTH_PROGRESS.md`).

## Verification

| Check | How | Status |
|---|---|---|
| Migration SQL renders offline | `alembic upgrade head --sql` | Contract-tested |
| Route logic, isolation, cascades | `backend/tests/test_learning_loop.py` (SQLite) | Contract-tested |
| Migration up → down → up, model/migration parity, RLS and revoked grants, concurrency (attempt retries, voice reservations, recommend counter, webhook claims), opt-in gating, retention | `backend/tests/test_postgres_integration.py` against a throwaway local PostgreSQL 16 | Live-verified on local PostgreSQL only |
| The same on Supabase | Agent 0 applies 0002 after review | Not yet run |

Run the live suite against a **local throwaway** server only (the test refuses non-local hosts and creates/drops its own database):

```sh
CHARTSENSE_TEST_DATABASE_URL=postgresql+psycopg://postgres@127.0.0.1:55432/postgres \
  .venv/bin/python -m unittest backend.tests.test_postgres_integration
```

## Decisions for the owner

1. **Runtime role.** Create a least-privilege `chartsense_api` role (USAGE on `chartsense`, DML on its tables, no DDL) and use it for `DATABASE_URL` at runtime, keeping the privileged credential for migrations only.
2. **Retention schedule.** Run `python -m backend.retention` from app startup (free) or a scheduled job (may cost money; needs approval).
