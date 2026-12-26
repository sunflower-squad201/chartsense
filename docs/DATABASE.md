# ChartSense database

The browser remains fully usable without an account. A hosted Supabase PostgreSQL database supports future optional signed-in learning progress; the current guest path continues to save locally.

## Local setup

Run these commands at the repository root. Keep the actual `DATABASE_URL` only in the ignored root `.env`, never in a browser bundle, Git, issue or screenshot. Use a Supabase session pooler URI when the direct connection is not reachable. The backend requires TLS; set `sslmode=verify-full` and configure the root certificate for certificate-verified connections in production.

```sh
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m backend.db
.venv/bin/python -m alembic upgrade head --sql
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m alembic current
```

The third command previews migration SQL without connecting. The fourth changes the configured database. The final command should show `0001_learner_state (head)` after the initial migration. Do not run downgrades on a database containing learner data without a backup and an explicit decision.

## Initial schema

| Table | Contents |
|---|---|
| `chartsense.learner_profiles` | Supabase Auth user ID, experience level |
| `chartsense.learner_settings` | Language, theme, narration preference and explicit cloud-history opt-in (off by default) |
| `chartsense.lesson_progress` | One record per learner and lesson |
| `chartsense.practice_attempts` | Structured prediction, outcome and hint count; no raw chat or voice |

The schema is intentionally private, with browser-role access revoked and RLS enabled. Supabase owns `auth.users`; cascading foreign keys delete owned learning rows when that account is deleted. The application must verify identity and scope every query to that account. The migration credential is privileged; use a separate least-privilege runtime role with appropriate policies before public deployment.

The first migration does not store transcripts, recordings, phone numbers or call summaries. Voice sessions and optional conversation history will follow with verified webhook correlation and explicit consent. No personal data is written until authenticated APIs are connected.

## Verify without the database

```sh
.venv/bin/python -m unittest backend.tests.test_database
.venv/bin/python -m alembic upgrade head --sql
```

These verify URI validation, model constraints and migration SQL, not live execution. The Supabase project owner has verified a read-only `SELECT 1` locally; the agent environment could not resolve the pooler hostname. Run the migration locally after reviewing the SQL.
