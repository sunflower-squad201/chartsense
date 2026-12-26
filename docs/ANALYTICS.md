# ChartSense analytics

Owner: Agent 4 (defines). Agent 3 stores (`POST /api/events`, `analytics_events`, contract section 4.6). Source of truth in code: `frontend/src/analytics/taxonomy.ts`. The JSON allowlist at the end of this file must equal `allowlist()` from that module (a frontend test checks), so the server can validate against it.

Status: the client is **contract-tested** (Vitest, fake transport). Nothing has been sent to a real `/api/events` yet; Agent 3's route is on another branch.

## Principles

- **Anonymous.** Each browser gets a random `install_id` (UUID v4) in `localStorage` key `chartsense.install-id`. It is not an account ID, not derived from anything about the person, and is never joined to `learner_profiles`. Signing in does not change it or link it.
- **No IP, no user agent, no free text.** The server must not store the request IP or headers with events. Prop types are limited to enums, bounded integers, booleans, browser-made random session UUIDs and language codes; there is no string type, so a question, transcript, name, phone number or URL cannot be sent. The client drops unknown props and rejects invalid values at runtime, and the server rejects them again.
- **Minimal.** Each event exists because a metric below needs it. Older interface events (`market_selected`, `chart_loaded`, `welcome_shown` and others in `LOCAL_ONLY`) are logged to the console in development and never sent.
- **Retention 180 days**, then deleted by `backend/retention.py` (contract section 5).
- **Kill switch.** `VITE_ANALYTICS=off` at build time sends nothing and creates no install ID. Analytics is also off in tests, outside a browser and in the single-file offline preview.

## Wire format

`POST /api/events`, `Content-Type: application/json`, at most 20 events:

```json
{
  "install_id": "3f1c1a2e-8f7a-4b1e-9d6a-2c9c0b1f5e77",
  "events": [
    {"name": "hint_requested", "schema_version": 1, "occurred_at": "2026-12-26T10:00:00.000Z",
     "props": {"lesson_id": "waiting", "session_id": "1b4e28ba-2fa1-4d2b-883f-0016d3cca427", "phase": "decide"}}
  ]
}
```

`install_id` is a top-level field of the batch (contract 4.6 names it but does not place it; this file places it). Expected server answers: `202`/`200` accepted; `400`/`422` for unknown event names or props (the client does not retry those batches beyond one requeue); `413` over 20 events. Delivery: in-memory queue, flushed every 15 s, at 20 queued events, and on `pagehide`/`visibilitychange: hidden` with `navigator.sendBeacon` (falling back to `fetch` with `keepalive`). A failed batch is requeued once. Lost events are acceptable; analytics never blocks the interface.

`session_id` and `voice_session_id` are UUIDs made in the browser for one lesson attempt or one voice session. They group events; they are not the server's `learning_sessions.id` or Sarvam's `reference_id`.

## Event taxonomy

| Event | Trigger | Props (type) | Why / metric |
|---|---|---|---|
| `app_opened` | App mounts | `returning` (bool, filled by the client from the install ID), `ui_language` (language code, optional) | Returning learners; language mix |
| `onboarding_completed` | Learner leaves the welcome screen with a choice | `choice` (`start`, `lessons`, `ask`, `market`, `home`) | Funnel entry |
| `lesson_started` | A lesson opens | `lesson_id` (catalogue ID), `session_id` (uuid), `source` (`home`, `sarita_voice`, `sarita_phone`, `lesson_list`, `market`), `recommended` (bool) | First-lesson completion, Sarita-to-lesson conversion |
| `lesson_completed` | The lesson's final takeaway is shown | `lesson_id`, `session_id`, `duration_s` (0–7200), `hints_used` (0–50) | First-lesson completion, completed learning session |
| `practice_attempted` | Learner commits a practice answer | `lesson_id`, `session_id`, `attempt_number` (1–100), `assessment` (`sound`, `partial`, `unsupported`, from `assess.ts`), `hints_used` (0–50) | Practice completion, improvement across attempts |
| `hint_requested` | Learner asks for a hint | `lesson_id`, `session_id`, `phase` (`mark`, `decide`, `other`) | Hint usage |
| `sarita_voice_started` | Browser voice session connects | `voice_session_id` (uuid), `from` (`home`, `lesson`, `market`), `language_mode` (`auto`, `manual`), `language` (code or null) | Voice reliability, Sarita-to-lesson conversion |
| `sarita_voice_ended` | Browser voice session ends normally | `voice_session_id`, `duration_s` (0–3600), `ended_by` (`learner`, `agent`, `time_limit`, `error`, `network`), `interruptions` (0–200, optional) | Voice reliability, session length |
| `sarita_voice_failed` | Voice could not start or dropped | `voice_session_id` (optional), `stage` (`session`, `microphone`, `connect`, `mid_call`), `code` (`voice_limit_identity`, `voice_limit_global`, `mic_blocked`, `voice_provider_error`, `voice_not_configured`, `network`, `unknown`) | Voice reliability |
| `lesson_recommended` | A recommendation card is shown | `recommendation_source` (`sarita_voice`, `sarita_phone`, `text`), `lesson_id` (catalogue ID or null), `confidence` (`low`, `medium`, `high`), `detected_language` (code or null) | Sarita-to-lesson conversion; null-rate |
| `recommended_lesson_opened` | Learner opens the recommended lesson | `recommendation_source`, `lesson_id` | Sarita-to-lesson conversion |
| `progress_saved` | Progress saved to an account | `trigger` (`sign_in`, `manual`, `auto`), `lessons_done` (0–6) | Sign-in value; no account ID is sent |
| `sarita_call_options_opened` | "Call Sarita" options open | `from` (`home`, `chat`, `first-visit`, `lesson`, `market`), `how` (`phone`, `code`) | Phone interest |
| `sarita_phone_dialer_opened` | Learner taps the phone number (`tel:` link) | `from` | Phone interest. **Not a call**: the dialer may be closed without calling |
| `ai_latency` | An AI request finishes or fails | `provider` (`instructor`, `recommend`, `translate`, `voice_issue`), `ms` (0–120000), `outcome` (`ok`, `error`, `timeout`), `fallback_used` (bool, optional) | AI latency, provider cost estimate, fallback rate |

Integers outside their range are clamped. `timed(provider, fn)` in `track.ts` wraps a request and records `ai_latency`.

### Changes proposed to the seeded allowlist

The seeded list (app_opened, onboarding_completed, lesson_started, lesson_completed, practice_attempted, hint_requested, sarita_voice_started, sarita_voice_ended, sarita_voice_failed, lesson_recommended, recommended_lesson_opened, progress_saved, sarita_call_options_opened, sarita_phone_dialer_opened, ai_latency) is kept exactly. Proposals:

1. **Server-emitted `sarita_call_completed`** (not in the client allowlist): written by the backend when a verified Sarvam call-ended webhook is processed, with `channel` (`phone`, `browser`), `duration_bucket` (`<1m`, `1-3m`, `3-8m`, `>8m`), `recommended_lesson` (ID or null), `detected_language`. No `install_id` (phone calls have none), no phone number, no reference ID. This is the only way to count completed calls: `sarita_phone_dialer_opened` counts intent only. Needs Agent 2 and 3 agreement.
2. No other additions. The older interface events stay local-only rather than being added.

## Metric definitions

All metrics count by `install_id` (a browser, not a person: one person on two devices counts twice; clearing storage makes a new one). Windows are UTC days.

| Metric | Definition |
|---|---|
| First-lesson completion | Of install IDs with a `lesson_started` for `first`, the share with a `lesson_completed` for `first` within 7 days |
| Sarita-to-lesson conversion | Of `lesson_recommended` with non-null `lesson_id`, the share followed by `recommended_lesson_opened` for the same lesson and install ID within 24 hours; reported per `recommendation_source`. Also report the null rate |
| Practice completion | Of `lesson_started` sessions, the share with at least one `practice_attempted` in the same `session_id` |
| Hint usage | Share of sessions with at least one `hint_requested`; median hints per completed session |
| Improvement across attempts | Per install ID and lesson, compare the `assessment` of the first and the latest `practice_attempted` (ordered `unsupported` < `partial` < `sound`); report the share improved, same, worse, for install IDs with two or more attempts. A behavioural signal in the learner's own record, not proof of learning |
| Returning learners | Share of install IDs active on a day whose `app_opened` has `returning: true`; and 7-day return: install IDs seen again 1–7 days after their first `app_opened` |
| Voice reliability | `sarita_voice_started` ÷ (`sarita_voice_started` + `sarita_voice_failed` at stages `session`/`microphone`/`connect`); mid-call drop rate = `sarita_voice_failed` at `mid_call` plus `sarita_voice_ended` with `ended_by` `error`/`network`, over starts. Report limit refusals (`voice_limit_*`) separately: they are policy, not failures |
| Phone | `sarita_phone_dialer_opened` counts intent. Completed calls only from `sarita_call_completed` (webhook); never report dialer opens as calls |
| AI latency | p50 and p95 of `ai_latency.ms` per `provider`, `outcome: ok` only; error and timeout rates separately |
| Estimated provider cost per completed learning session | (Σ over providers of request count × unit price) ÷ count of `lesson_completed`, per day. Unit prices are **owner-supplied configuration** from Sarvam's pricing page (per chat request or token estimate for `instructor`/`recommend`, per character for `translate`, per voice minute from `sarita_voice_ended.duration_s` for voice). No prices are assumed here. It is an estimate: the instructor's token use varies with context length |

## Server alignment (`backend/analytics_events.py`, Agent 3, PR #3)

This file is the source of truth. Agent 3's provisional `EVENTS` dict (read from `origin/m2/learner-state`) has the same 15 event names but different props. Edits for Agent 0 to apply at integration:

**New spec types**

- `Uuid()`: accepts a string matching `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$` (case-insensitive). Used for `session_id` and `voice_session_id`.
- `Enum(..., nullable=True)`: also accepts JSON `null`. Use `null`, not the string `"none"` (drop `LESSON_OR_NONE`).
- Validate `install_id` at the top level with `Uuid()`; reject the batch otherwise.
- Optional, recommended: enforce required props (all props except those marked `optional` in the allowlist below). The client never sends an event without them.

**Entries to replace** (left: current server props, right: taxonomy)

| Event | Server now | Change to |
|---|---|---|
| `app_opened` | `screen`, `language`, `signed_in` | `returning` Bool, `ui_language` LANGUAGE (both optional). Drop `screen` (always home) and `signed_in` (no metric needs account state) |
| `onboarding_completed` | `language`, `experience` | `choice` Enum(`start`,`lessons`,`ask`,`market`,`home`). The interface collects no experience level |
| `lesson_started` | `lesson_id`, `source` | `lesson_id` LESSON, `session_id` Uuid, `source` SOURCE, `recommended` Bool |
| `lesson_completed` | `lesson_id`, `source` | `lesson_id`, `session_id` Uuid, `duration_s` Int(0,7200), `hints_used` Int(0,50) |
| `practice_attempted` | `lesson_id`, `assessment`, `hints_used` Int(0,20) | add `session_id` Uuid, `attempt_number` Int(1,100); `hints_used` Int(0,50) |
| `hint_requested` | `lesson_id`, `hint_number` | `lesson_id`, `session_id` Uuid, `phase` Enum(`mark`,`decide`,`other`) |
| `sarita_voice_started` | `language`, `screen`, `language_chosen_by_hand` | `voice_session_id` Uuid, `from` Enum(`home`,`lesson`,`market`), `language_mode` Enum(`auto`,`manual`), `language` LANGUAGE nullable |
| `sarita_voice_ended` | `duration_seconds`, `ended_by` (…`provider`) | `voice_session_id` Uuid, `duration_s` Int(0,3600), `ended_by` Enum(`learner`,`agent`,`time_limit`,`error`,`network`), `interruptions` Int(0,200) optional |
| `sarita_voice_failed` | `reason` | `voice_session_id` Uuid optional, `stage` Enum(`session`,`microphone`,`connect`,`mid_call`), `code` Enum(the six server codes + `unknown`) |
| `lesson_recommended` | `lesson_id` (or `"none"`), `confidence`, `source` (…`instructor`) | `recommendation_source` Enum(`sarita_voice`,`sarita_phone`,`text`), `lesson_id` LESSON nullable, `confidence`, `detected_language` LANGUAGE nullable |
| `recommended_lesson_opened` | `lesson_id` | add `recommendation_source` |
| `progress_saved` | `lessons_count` | `trigger` Enum(`sign_in`,`manual`,`auto`), `lessons_done` Int(0,6) |
| `sarita_call_options_opened` | `screen` | `from` Enum(`home`,`chat`,`first-visit`,`lesson`,`market`), `how` Enum(`phone`,`code`): the existing `CallSarita` component already sends these |
| `sarita_phone_dialer_opened` | `screen` | `from` (same enum) |
| `ai_latency` | `kind` (6 values), `ms`, `ok` | `provider` Enum(`instructor`,`recommend`,`translate`,`voice_issue`), `ms` Int(0,120000), `outcome` Enum(`ok`,`error`,`timeout`), `fallback_used` Bool optional |

## Allowlist (machine-readable)

Each prop: `type` (`enum` with `values`, optional `nullable`; `int` with `min`/`max`; `bool`; `id` = UUID), `optional` when it may be left out.

<!-- allowlist:start -->
```json
{
  "app_opened": {
    "returning": {"type":"bool","optional":true},
    "ui_language": {"type":"enum","values":["en-IN","hi-IN","bn-IN","gu-IN","kn-IN","ml-IN","mr-IN","od-IN","pa-IN","ta-IN","te-IN","as-IN","brx-IN","doi-IN","kok-IN","ks-IN","mai-IN","mni-IN","ne-IN","sa-IN","sat-IN","sd-IN","ur-IN"],"optional":true}
  },
  "onboarding_completed": {
    "choice": {"type":"enum","values":["start","lessons","ask","market","home"]}
  },
  "lesson_started": {
    "lesson_id": {"type":"enum","values":["first","support-resistance","role-reversal","failed-breakout","insufficient-evidence","waiting"]},
    "session_id": {"type":"id"},
    "source": {"type":"enum","values":["home","sarita_voice","sarita_phone","lesson_list","market"]},
    "recommended": {"type":"bool"}
  },
  "lesson_completed": {
    "lesson_id": {"type":"enum","values":["first","support-resistance","role-reversal","failed-breakout","insufficient-evidence","waiting"]},
    "session_id": {"type":"id"},
    "duration_s": {"type":"int","min":0,"max":7200},
    "hints_used": {"type":"int","min":0,"max":50}
  },
  "practice_attempted": {
    "lesson_id": {"type":"enum","values":["first","support-resistance","role-reversal","failed-breakout","insufficient-evidence","waiting"]},
    "session_id": {"type":"id"},
    "attempt_number": {"type":"int","min":1,"max":100},
    "assessment": {"type":"enum","values":["sound","partial","unsupported"]},
    "hints_used": {"type":"int","min":0,"max":50}
  },
  "hint_requested": {
    "lesson_id": {"type":"enum","values":["first","support-resistance","role-reversal","failed-breakout","insufficient-evidence","waiting"]},
    "session_id": {"type":"id"},
    "phase": {"type":"enum","values":["mark","decide","other"]}
  },
  "sarita_voice_started": {
    "voice_session_id": {"type":"id"},
    "from": {"type":"enum","values":["home","lesson","market"]},
    "language_mode": {"type":"enum","values":["auto","manual"]},
    "language": {"type":"enum","values":["en-IN","hi-IN","bn-IN","gu-IN","kn-IN","ml-IN","mr-IN","od-IN","pa-IN","ta-IN","te-IN","as-IN","brx-IN","doi-IN","kok-IN","ks-IN","mai-IN","mni-IN","ne-IN","sa-IN","sat-IN","sd-IN","ur-IN"],"nullable":true}
  },
  "sarita_voice_ended": {
    "voice_session_id": {"type":"id"},
    "duration_s": {"type":"int","min":0,"max":3600},
    "ended_by": {"type":"enum","values":["learner","agent","time_limit","error","network"]},
    "interruptions": {"type":"int","min":0,"max":200,"optional":true}
  },
  "sarita_voice_failed": {
    "voice_session_id": {"type":"id","optional":true},
    "stage": {"type":"enum","values":["session","microphone","connect","mid_call"]},
    "code": {"type":"enum","values":["voice_limit_identity","voice_limit_global","mic_blocked","voice_provider_error","voice_not_configured","network","unknown"]}
  },
  "lesson_recommended": {
    "recommendation_source": {"type":"enum","values":["sarita_voice","sarita_phone","text"]},
    "lesson_id": {"type":"enum","values":["first","support-resistance","role-reversal","failed-breakout","insufficient-evidence","waiting"],"nullable":true},
    "confidence": {"type":"enum","values":["low","medium","high"]},
    "detected_language": {"type":"enum","values":["en-IN","hi-IN","bn-IN","gu-IN","kn-IN","ml-IN","mr-IN","od-IN","pa-IN","ta-IN","te-IN","as-IN","brx-IN","doi-IN","kok-IN","ks-IN","mai-IN","mni-IN","ne-IN","sa-IN","sat-IN","sd-IN","ur-IN"],"nullable":true}
  },
  "recommended_lesson_opened": {
    "recommendation_source": {"type":"enum","values":["sarita_voice","sarita_phone","text"]},
    "lesson_id": {"type":"enum","values":["first","support-resistance","role-reversal","failed-breakout","insufficient-evidence","waiting"]}
  },
  "progress_saved": {
    "trigger": {"type":"enum","values":["sign_in","manual","auto"]},
    "lessons_done": {"type":"int","min":0,"max":6}
  },
  "sarita_call_options_opened": {
    "from": {"type":"enum","values":["home","chat","first-visit","lesson","market"]},
    "how": {"type":"enum","values":["phone","code"]}
  },
  "sarita_phone_dialer_opened": {
    "from": {"type":"enum","values":["home","chat","first-visit","lesson","market"]}
  },
  "ai_latency": {
    "provider": {"type":"enum","values":["instructor","recommend","translate","voice_issue"]},
    "ms": {"type":"int","min":0,"max":120000},
    "outcome": {"type":"enum","values":["ok","error","timeout"]},
    "fallback_used": {"type":"bool","optional":true}
  }
}
```
<!-- allowlist:end -->
