# Agent 1: frontend and learning experience

Branch `m2/frontend`, from `m2/integration` (c499a5e). Status labels follow contract section 0.

## Status

| Area | Label |
|---|---|
| Catalogue (`frontend/src/catalog.ts`), checked against `docs/catalog.json` | Contract-tested |
| Assessment (`learning/assess.ts`) and mastery estimate (`learning/mastery.ts`), contract 7 | Contract-tested |
| Practice attempts: local log, `POST /api/me/attempts`, one-retry queue | Contract-tested (fetch mocked). The backend route on this branch is the pre-M2 one |
| Learning sessions and recommendation decisions (`POST/PATCH /api/me/sessions`, `POST /api/me/recommendations`) | Contract-tested. Request shapes are assumed (below) until Agent 3 confirms them |
| Browser voice through `@sarvam/voice-agents-sdk` 0.0.42 | Contract-tested (SDK module mocked). Configuration-dependent: hidden in production until `browser_voice` is true |
| Voice preview (dev only, scripted, labelled "Voice preview (not connected)") | Checked by eye in Chrome. It is not Sarita and sends nothing |
| Lesson handoff (`/api/sarita/recommend`) | Contract-tested. In the preview, a keyword stand-in, labelled "Preview suggestion, not from Sarvam" |
| Phone calling | Configuration-dependent (`VITE_SARITA_PHONE`), unchanged behaviour |
| Nothing here is live-verified. |  |

## Audit findings (before changes)

- `call/CallSarita.tsx` returned `null` without a phone number, so with no number there was no voice entry point at all. It was already on home, onboarding, lessons and market.
- No browser voice, no attempt recording (the existing `/api/me/attempts` was never called), no mastery display, no learning sessions.
- Restore existed only as a disabled-or-enabled second button deep in the account dialog; nothing told a returning, signed-in learner that restorable progress existed.
- `analytics/track.ts` only logs in development; there is no transport yet (Agent 4).
- The frontend tests run in a Node environment without a DOM library, so components are kept thin and the logic is tested as plain modules.

## Changes

- **Talk to Sarita.** `CallSarita` now shows when phone or browser voice is available, and hides otherwise (the text instructor stays). The dialog has two clearly separate parts: "Talk here in the browser" and "Call on your phone" (the phone part folds into a disclosure when both exist, and hides during a voice conversation). Trigger label: "Talk to Sarita" when voice exists, "Call Sarita" when phone only.
- **`sarita/`**: `controller.ts` (state machine: idle, mic, connecting, reconnecting, listening, thinking, speaking, muted flag, ended, error), `driver.ts` (the only SDK import, dynamic), `previewDriver.ts`, `session.ts` (capabilities, guest token at `chartsense.guest-token`, identity headers), `recommend.ts` (validator, turn trimming, preview recommender), `voiceLanguages.ts`, `SaritaVoice.tsx`, `Handoff.tsx`, `useSaritaVoice.ts`, `events.ts`.
  - The microphone is checked with `getUserMedia` before a session is requested, so a blocked mic never spends one of the daily sessions, and the panel can give blocked-mic guidance.
  - A refused guest token (401) is refreshed once. A dropped socket reconnects once, then shows Retry. A 429 is never retried and says which limit was reached; every error offers "Type to Sarita instead", which closes the dialog and focuses the screen's text box.
  - The client ends the session at `limits.max_seconds`; a countdown shows in the last minute; screen readers hear one-minute and ten-second warnings. Esc during a conversation ends it (and keeps the dialog for the handoff) instead of closing.
  - Accessibility: `role=status` live state text, `aria-pressed` mute, focus moves to End when connected and to Try again after an error, the "Find me a lesson" button is focused after the call, reduced motion stops the state orb animation.
  - The transcript is held in the controller (memory, at most 40 turns), optionally shown, and cleared when the dialog closes. It is never written to storage.
- **Handoff**: the disclosure text from 4.3 sits under "Find me a lesson"; on press, the last ≤12 turns (≤600 chars) go to `/api/sarita/recommend` with `X-ChartSense-Guest` and, when signed in, the bearer. The reply is validated again against the catalogue. The card has "Start lesson", "Practise on my own" (opens at the learner's turn), "Not now". Null → "Tell Sarita a bit more, or pick a lesson." with the lesson list. Accepted or dismissed decisions are saved with `POST /api/me/recommendations` when signed in; the returned ID goes to the learning session.
- **App shell**: a `LearningNavProvider` (`learning/navigation.tsx`) lets any screen open a lesson with its source (`home`, `lesson_list`, `sarita_voice`). Small change to `App.tsx`, needed for routing.
- **Lessons** (`useSession.ts`, `Workspace.tsx`, `Coach.tsx`): the learner's call becomes an attempt (assessed by `assess.ts`, concepts from `LESSON_CONCEPTS`, hints counted across the run, `client_attempt_id` UUID, `session_id`), kept locally and saved to the account when signed in. The coach shows "saved to your account" / "saved in this browser" / "will be tried again". `hint_requested` is tracked. Signed-in learners get a learning session started on open and finished on leave or completion.
- **Account panel**: a "Welcome back" restore block at the top when the account has lessons this browser lacks, and the header button reads "Restore your progress" in that case (restore stays explicit). Practice estimate with evidence, labelled an estimate (server `mastery` when the snapshot has it, otherwise this browser's attempts). Queued answers show a count and a "Try again" button. Queued answers are also retried once on a signed-in visit.
- **Lessons page**: the same practice estimate for guests.
- `frontend/.env.example`: appended an Agent 1 note (no new variables).

## Owner decisions and contract points applied

- Agent 0 update 1: voice language map in `sarita/voiceLanguages.ts`. `initial_language_name` is sent only when the learner chose a language by hand and it is one of the SDK's names; otherwise it is omitted and the notice "Voice conversations are available in 12 languages; Sarita may answer in English or Hindi. Text lessons stay in your language." is shown. **Assamese is not in the SDK 0.0.42 type `SarvamToolLanguageName` (11 names), so it is not sent.** The UI never claims 23 voice languages.
- Update 2: `user_identifier: "chartsense-web"`, `user_identifier_type: "custom"`; no `initial_bot_message` or `initial_state_name` (tested).
- Update 3: `/recommend` sends `X-ChartSense-Guest` and the bearer when signed in (tested).
- Update 4: browser calls are not linked to accounts; the in-app card is the handoff.
- Agent 3's scenario rule: `scenario_id` is `<lesson-id>:chart-1`. **Every lesson has a single decision chart this milestone.** Its two endings follow the same, already-made call, so they are not counted as separate scenarios. Consequence: "Shown on two charts" is reachable only for `support` and `resistance` (practised in several line lessons). `role_reversal`, `failed_breakout`, `insufficient_evidence`, `waiting` and `candle_reading` are capped at "developing". `first` records no attempts (its flow has no prediction step).

## Assumed request shapes (for Agent 3 to confirm)

- `POST /api/me/sessions` `{lesson_id, source, recommendation_id?}` → `{id}`; `PATCH /api/me/sessions/{id}` `{completed}`.
- `POST /api/me/recommendations` `{...section 2 object, accepted}` → `{id}`.
- `GET /api/me/data` `mastery`: rows `{concept_id, status, attempts?, sound_scenarios?, hints_used?}`; unknown concepts or statuses are dropped.
- All in `learning/sessions.ts` and `learning/mastery.ts`.

## SDK findings (`@sarvam/voice-agents-sdk` 0.0.42), compared with contracts 4.1 and 8

- Confirmed: with `baseUrl: "/api/sarita/voice/"` the SDK requests `/api/sarita/voice/orgs/{org}/workspaces/{ws}/apps/{app}/url`; org, workspace and app are interpolated without validation, and the socket's `interaction_start` message carries only agent variables and language, so placeholders are safe. `customHeaders` are sent; `X-API-Key` is sent empty.
- Mismatch: the signed-URL request carries only `interaction_type` and `version` (if set), **not** `user_identifier`/`user_identifier_type`, despite a comment in the SDK. Harmless because the server ignores the query.
- 429 is read through the `x-retry-after` header (`RateLimitError.retryAfter`); the response body is included in the error message, which is how the frontend tells `voice_limit_identity` from `voice_limit_global`.
- The SDK logs the signed WebSocket URL to the browser console (`[SDK] Got signed URL:`). Short-lived, but visible to anyone at the screen; worth noting for Agent 2.
- The SDK has no "thinking" state; the panel derives it from `server.event.user_speech_end`. A dropped socket does not change SDK state; the driver watches `waitForDisconnect()`. Socket errors before connection reject an un-awaited promise inside the SDK (unhandled rejection in the console); the driver races `waitForConnect(15)` against the ERROR state.
- The SDK requests the microphone only after the socket opens (after a session is issued); ChartSense checks the mic first.
- The SDK starts a `setInterval` per connection that it never clears (minor leak per conversation).
- The package depends on `ts-node` and has optional `speaker`/`node-record-lpcm16`; they are not in the browser bundle. The browser entry is a separate 35.8 kB (9.7 kB gzip) chunk, loaded on first "Start talking".

## Tests (actual results)

Run in `frontend/` on 2026-12-26:

- `npm test`: 18 files, **132 passed** (baseline 78; 54 new: catalogue parity 5, voice state machine 14, SDK driver with mocked module 6, recommendation/session 10, assessment/mastery/attempts/sessions 19).
- `npm run typecheck`: pass.
- `npm run build`: pass. Main chunk 621 kB (Vite's 500 kB warning); SDK chunk 35.8 kB separate.
- `npm run build:single`: pass (1,285 kB single file).

Checked by eye in Chrome (Vite dev on port 5190, no backend, so preview mode): home "Talk" button; dialog idle state with preview badge; connecting → speaking → listening; transcript toggle; mute (shows "Muted. Sarita cannot hear you."); countdown in the last minute; end → focus on "Find me a lesson"; preview card → "Start lesson" opened "The invisible ceiling"; "Or talk to Sarita" in the lesson; an insufficient-evidence call saved locally as `sound` with "Your answer is saved in this browser."; Lessons page estimate with evidence; 320 px wide (iframe): no horizontal overflow, focus ring on End. Not checked by eye: the account panel (Supabase not configured locally), real microphone permission prompts, any live Sarvam session.

## Blockers

- Live voice needs Agent 2's `/api/sarita/voice/...`, `/api/sarita/guest`, `/api/sarita/recommend`, `/api/sarita/capabilities` and the owner's Sarvam configuration.
- Account features need Agent 3's extended routes and a configured Supabase project.
- Agent 4: please add the union in `frontend/src/sarita/events.ts` (`sarita_voice_started`, `sarita_voice_ended`, `sarita_voice_failed`, `lesson_recommended`, `recommended_lesson_opened`, `practice_attempted`, `hint_requested`, `progress_saved`) to `analytics/track.ts`; `trackLearning` already routes through `track()`.
