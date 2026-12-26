# Optional account and cloud progress API

Guest learning is unchanged and does not use the database or Supabase Auth.
The account API is a server-side foundation, not proof of a configured or tested
Google sign-in. Live account access requires a Supabase project with Google sign-in
enabled, an allowed redirect URL, a valid publishable key and the first database
migration applied. A learner must choose to sign in before their progress can be
associated with their account.

## Configuration

Set these values in the ignored root `.env` (never commit secrets):

```env
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
DATABASE_URL=postgresql://...
```

The server intentionally accepts the new project publishable key only; do not use
a legacy service-role JWT or a secret/admin key. The backend uses the existing
HTTPS connection to the specified Supabase project, and verifies each account
request by asking Supabase Auth for the current authenticated user with the
access token. It never accepts a browser-supplied user ID, decoded unverified
claims, a refresh token, or a phone number as proof of identity. Requests with
no token may check guest identity without making a provider call. Provider
errors are sanitized. No user email, name, or profile metadata is persisted by
ChartSense's private learner tables.

Official reference: [verifying Supabase JWTs](https://supabase.com/docs/guides/auth/jwts)
and [Supabase get_user](https://supabase.com/docs/reference/python/auth-getuser).
For provider and redirect setup see [Supabase Google Auth](https://supabase.com/docs/guides/auth/social-login/auth-google).

## Request contract

For protected routes add the header `Authorization: Bearer <Supabase access token>`.
All successful account responses are `Cache-Control: no-store`.

| Endpoint | Contract |
|---|---|
| GET /api/me | `null` without credentials, or `{"id":"<verified UUID>"}` with a verified non-anonymous account. |
| GET /api/me/data | Read-only snapshot. Fresh accounts return defaults without writing database rows. |
| PUT /api/me/data | Merge partial settings and lesson completion. Creates the learner profile only for a nonempty write. |
| POST /api/me/attempts | Record a structured practice attempt (201); returns a server-created attempt ID. |

`PUT /api/me/data` example:

```json
{
  "settings": {
    "language": "hi-IN",
    "look": "gallery",
    "voice_enabled": true,
    "cloud_history_opt_in": false
  },
  "lesson_progress": [
    {"lesson_id": "first", "completed": true},
    {"lesson_id": "support-resistance", "completed": false}
  ]
}
```

Every field of settings is optional when present. Explicit nulls, unsupported
language/look values, duplicate lessons, unexpected fields, and client-provided
user IDs are rejected. The six accepted lesson IDs are `first`,
`support-resistance`, `role-reversal`, `failed-breakout`, `insufficient-evidence`,
and `waiting`. Completion is monotonic: a stale device's incomplete state
cannot undo a completed lesson. Server timestamps are not client editable.

GET and PUT return this snapshot (fresh-account example):

```json
{
  "settings": {
    "language": "en-IN",
    "look": "gallery",
    "voice_enabled": true,
    "cloud_history_opt_in": false
  },
  "lesson_progress": [],
  "practice_attempts": []
}
```

Lesson rows contain `lesson_id`, `started_at` (ISO timestamp) and
`completed_at` (ISO timestamp or null). Attempts are newest first, capped to the
latest ten. A practice attempt request contains:

```json
{
  "scenario_id": "support-resistance",
  "stance": "holds",
  "outcome": "breaks",
  "hints_used": 2
}
```

Stance is holds/breaks/unsure. Outcome is optional and limited to structured
values (holds, breaks, unclear, waiting, open, stop, target); no reasoning text,
conversation content or raw voice is accepted. This records user-submitted
practice state, not verified assessment or a trading signal. Scenario IDs are
bounded identifiers; callers should use the actual scenario identifier, not
personal information. Attempt responses add the server ID and created timestamp.
Submission retries may create multiple attempts; a future UI should avoid
automatic retries or add an idempotency key contract before auto-retrying.

Cloud conversation history remains a separate, explicit opt-in: the preference
is present, defaults false, and can be revoked, but this milestone does not
store conversations, transcripts, or recordings even if the flag is true.
Sarita call history requires a separate authenticated and consented design.

Unauthorized/missing tokens receive 401, provider or database/credential
unavailability receives 503, and invalid input receives 422. All queries are
scoped to the verified account. The test suite uses mocked Supabase Auth and
an attached in-memory SQLite database to assert isolation, consent defaults,
guest behavior, validation and monotonic progress. It does not certify live
Google sign-in, PostgreSQL migrations/RLS grants, or an end-to-end deployed
account sync.
