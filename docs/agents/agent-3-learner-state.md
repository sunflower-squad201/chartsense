# Agent 3: backend, authentication and learner state

Branch: `m2/learner-state` (from `m2/integration` at `c499a5e`). Status labels follow contract section 0.

## Status

The code is complete and in review. Migration 0002 has **not** been applied to Supabase; Agent 0 applies it after review. No command in this work connected to the Supabase database.

| Area | Status |
|---|---|
| Migration `0002_learning_loop` (up, down, up; model parity; RLS; revoked grants) | **Live-verified on a throwaway local PostgreSQL 16.2** (not Supabase) |
| Learner routes (contract 4.5), cross-account isolation, cascades, opt-out deletion | Key paths live-verified on local PostgreSQL; every route contract-tested on SQLite |
| Idempotent attempts under 8 concurrent retries | Live-verified on local PostgreSQL (exactly one row) |
| `SqlSaritaStore`: 24 concurrent reservations, 20 concurrent `/recommend` consumptions, 10 concurrent webhook claims | Live-verified on local PostgreSQL. Mutation check: the concurrency test fails when the advisory lock is removed |
| `POST /api/events` and the allowlist | Insert live-verified on local PostgreSQL; validation contract-tested |
| Retention cleanup | Live-verified on local PostgreSQL. `python -m backend.retention` itself was run only against SQLite and a mocked engine |
| All of the above on Supabase | **Configuration-dependent / not run** |

## Audit findings (before changes)

- `POST /api/me/attempts` had no idempotency, so a retry created a duplicate (already documented as a gap). Fixed with `client_attempt_id`.
- Attempts were ordered by `now()`. On SQLite (whole seconds) and within one Postgres transaction, `now()` values tie, so "most recent attempt" in the mastery rule was nondeterministic. Attempts now get an explicit microsecond UTC timestamp.
- The contract proposed both `lesson_recommendations.session_id` and `learning_sessions.recommendation_id`. That is a cycle whose two sides can disagree, so only the session → recommendation link is kept.
- Nothing in the database stopped one learner's attempt pointing at another learner's session. Composite same-learner foreign keys now prevent it.
- The runtime still uses the privileged migration credential, which bypasses RLS. Left unchanged here; owner decision below.

## Changes

- `backend/catalog.py`: mirrors `docs/catalog.json`, plus normalisers (`normalize_lesson_id`, `normalize_concept_ids`, `concepts_for_lesson`) that Agent 2's validator can reuse.
- `backend/mastery.py`: pure `estimate()` implementing contract section 7, with evidence text that starts "Estimate:".
- `backend/db_models.py` and `backend/migrations/versions/0002_learning_loop.py`: the tables described in `docs/DATABASE.md`. `backend/migrations/env.py` now also accepts a connection passed in by tests.
- `backend/progress.py`:
  - `GET /api/me/data` gains `mastery` and `recent_recommendations`; `POST /api/me/attempts` gains the new optional fields.
  - New routes: sessions, recommendations, conversations, `DELETE /api/me`.
  - Opting out deletes summaries in the same transaction.
- `backend/sarita_store_sql.py`: `SqlSaritaStore` (`durable = True`), with copies of the `SaritaStore` Protocol and `Reservation`.
- `backend/analytics_events.py` (the allowlist) and `backend/analytics_store.py` (the `POST /api/events` router).
- `backend/retention.py`: `purge_expired`, `run_if_due`, and the command `python -m backend.retention [--dry-run]`.
- `backend/app.py`: one import and `app.include_router(analytics_router)`. Nothing else.
- Docs: `docs/DATABASE.md` (table review), `docs/AUTH_PROGRESS.md` (route contract).

### Store interface

Matches `origin/m2/voice:backend/sarita_store.py` exactly: all 9 Protocol methods were compared with `inspect.signature`.

```python
@dataclass(frozen=True)
class Reservation: ok: bool; reason: Optional[Literal["identity", "global"]]; row_id: Optional[str]

class SqlSaritaStore:   # SqlSaritaStore(engine=None, engine_factory=None); lazy; defaults to backend.db.get_engine
    durable = True
    reserve_voice_session(identity_hash, per_identity_limit, global_limit, day) -> Reservation  # pg_advisory_xact_lock(ns, day); global checked first
    complete_voice_session(row_id, reference_hash, learner_id) -> None   # learner kept only if opted in (checked in SQL)
    release_voice_session(row_id) -> None      # pending -> failed; STILL COUNTS against both limits (Agent 2's decision)
    count_voice_sessions(identity_hash, day) -> int
    count_all_voice_sessions(day) -> int
    record_voice_session(identity_hash, reference_hash, learner_id) -> None
    linked_learner_for_reference(reference_hash) -> Optional[UUID]
    consume_recommendation(identity_hash, per_identity_limit, day) -> bool   # atomic upsert on recommend_usage
    claim_webhook(dedup_hash) -> bool           # INSERT … ON CONFLICT DO NOTHING RETURNING
    save_conversation_summary(learner_id, summary, topics, recommended_lesson) -> None  # no-op unless opted in; FOR SHARE on the settings row
```

### Analytics allowlist (provisional, meant to be edited)

`backend/analytics_events.py` holds the 15 seed event names. Their props are my guesses, and every prop is optional. Values may only be enums, bounded integers or booleans, never free text.

**Agent 4 owns the taxonomy in `docs/ANALYTICS.md`.** To align with it, edit the `EVENTS` dict: one line per event, nothing else to change.

The request also carries a top-level `install_id` (UUID). Contract 4.6 shows only `events`, so this is a clarification.

## Tests (actual results)

Command: `<venv>/bin/python -m unittest $(ls backend/tests/test_*.py | sed 's#/#.#g; s#\.py$##')`

- Baseline before changes: `Ran 69 tests … OK`.
- Offline (no database): `Ran 125 tests … OK (skipped=9)`. The 9 skipped tests are the live PostgreSQL suite.
- With `CHARTSENSE_TEST_DATABASE_URL=postgresql+psycopg://postgres@127.0.0.1:55432/postgres`: `Ran 125 tests … OK`.
  - The server was a local PostgreSQL 16.2 from the `pgserver` wheel, installed into the session scratchpad, not the project venv.
- `alembic upgrade head --sql` renders offline.
- Two baseline tests were changed on purpose:
  - The fresh-account snapshot now includes `mastery` and `recent_recommendations`.
  - The table-set test lists the new tables.

New test files:

- `test_catalog.py`
- `test_mastery.py`: the section 7 boundaries (two different scenarios, hint limit, latest unsupported, completion alone).
- `test_learning_loop.py`: routes, isolation, `DELETE /api/me`.
- `test_analytics_store.py`
- `test_sarita_store_sql.py`: the store and retention.
- `test_postgres_integration.py`: live suite, local hosts only; it refuses any other host.

Shared fixture: `backend/tests/learner_app.py`.

## Blockers

None on this branch. Verification on Supabase waits for Agent 0 to apply 0002.

## Decisions and notes for Agent 0 and the owner

1. **Webhook transaction boundary.** Contract 6 asks for the dedup insert and the linked writes in one transaction. With the agreed interface, `claim_webhook` and `save_conversation_summary` each commit on their own. If the summary write fails after the claim, the retried delivery counts as a duplicate and that summary is lost. That is acceptable for optional summaries. Fixing it would mean adding a `transaction()` method to the shared interface.
2. **Runtime role.** Create a least-privilege database role for the API (needs owner approval).
3. **Retention schedule.** `run_if_due()` exists but is not wired to startup; Agent 0 decides where it goes. A paid cron needs approval.
4. **`scenario_id` must identify the chart scenario** (for example `support-resistance:seed-42`). If Agent 1 sends the bare lesson ID, "demonstrated" can never be reached.
5. **`briefing_delivered`** arrives from Sarvam as the string `"true"` or `"false"`. No column stores it on this branch. If it later feeds analytics, parse it from the string.
6. The anonymous `POST /api/events` has no rate limit. Each batch is capped at 20 events and props are allowlisted.
7. `DELETE /api/me` does not delete the Supabase Auth user, because the backend holds no admin key. The response tells the learner how to request that.
8. **`recommend_usage`** is a table added at Agent 0's request; the justification is in `docs/DATABASE.md`.
