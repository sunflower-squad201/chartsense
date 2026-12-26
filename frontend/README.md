# ChartSense frontend

The React, TypeScript and Lightweight Charts prototype has two entry points. **Open market workspace** shows canonical synthetic candles from FastAPI on 15m, 30m, 1H, 4H or 1D, with drawing tools, full screen and an Ask Sarita panel. **Start here** opens a lesson with its own synthetic candles. Its guided steps are scripted; questions typed on the home screen or in **Ask** go to the Sarvam instructor through FastAPI.

The home screen is a chat: saved chats on the left (kept in this browser's `localStorage`, up to 30), the conversation in the middle, and the lessons on the right. Each answer suggests a lesson, and follow-ups send the last two exchanges to Sarvam so they make sense.

```
npm ci                # install the versions in package-lock.json
npm run dev            # local development
npm test               # data and mock instructor checks
npm run build          # production build in dist/
npm run build:single   # one self-contained HTML file in dist-single/
```

## How a lesson works

The model is an interactive screencast, not a video. A lesson is a list of beats (`LessonBeat` in `src/api/types.ts`):
uncover days up to `shown`, move the instructor's pointer to `pointAt`, say `text`. `useSession` replays them on the
live chart, so the learner can pause at any moment and draw, change timeframe or ask a question on the same chart.
A beat with `ask` stops and hands over. After the last beat the learner draws a line, predicts, and uncovers 15 days.
Then the same chart replays with a different ending.

Two lessons are playable: the invisible ceiling (support and resistance) and role reversal. Each is a `LessonScript` in `src/mock/lessons.ts`, with its chart data in `src/mock/series.ts`. To add one, write a script and mark its mission `playable` in `src/mock/missions.ts`. The other three are listed in the home screen's lessons panel. Questions go through
`ask(sessionId, question)`. The mock sends them to `POST /instructor` (`src/api/instructorApi.ts`) with the last 40 days
on screen, the learner's line and their call, and never the hidden days. If that fails, it falls back to a handful of
scripted beginner answers. Set `VITE_SARVAM_INSTRUCTOR=off` to use only those.

## Layout

Home: a chat in three columns. On the left, on the desk colour: New chat, Lessons, Market workspace and the saved chats
(`src/entry/chats.ts`, in `localStorage`, up to 30 chats of 60 messages; deleting one cannot be undone). In the middle,
on paper: the thread. An empty chat shows the headline, the composer and three starter questions; after that the
composer sits at the bottom. Each answer carries a lesson card, shown once per lesson per chat. On the right: the five
lessons, with the suggested one outlined. Below 1180px the lessons panel slides over the thread; below 900px the
sidebar does too. `matchDifficulty(text, earlier)` sends the last two exchanges so follow-ups make sense.

Market workspace (`src/workspace/MarketWorkspace.tsx`, `src/chart/CandleChart.tsx`): a timeframe switcher, a tool rail
(cursor V, horizontal line H, trend line T, area A, delete selected, remove all; Esc backs out, Delete removes the
selection) and a full-screen button. Lightweight Charts has no drawing tools, so trend lines and areas are an SVG layer
over the chart, stored as time and price and redrawn whenever the chart's mapping changes, so they stay in place across
pan, zoom and timeframe. Horizontal lines are the chart's own price lines, with their price on the axis. Trend lines
and areas draw with two clicks or one drag. **Ask Sarita** sends the latest 60 candles of the current timeframe and a
plain description of every drawing to `/instructor`. Drawings are saved in this browser's `localStorage` per instrument (`src/chart/savedDrawings.ts`, up to 200; unreadable entries are dropped) and come back on any timeframe. The Ask Sarita conversation is not saved. Moving a drawing
after placing it is not supported yet: delete it and draw again.

A lesson opens close, on about 30 large candles, and widens as days appear.

Desktop: drawing rail, chart with its timeframe, instructor panel, lesson timeline under the chart, and a status line.
The chart column takes about two thirds of the width. Below 940px the panel moves under the chart and drawing becomes
a menu. The panel shows the current message only. One text and microphone field takes the learner's reason while they
predict, and questions the rest of the time.

## Language

The learner speaks or types in any language and Sarita replies in the same one. There is no language step: the backend
reports the language it detected (`language` on `matchDifficulty` and `ask`), and the menu is only an override.

All text is written in English and passed through `t()` in `src/language/LanguageContext.tsx`, which batches a call to
`api.translate`. `src/language/languages.ts` lists the 23 languages in Sarvam's documentation, and which 11 have a voice.
With the backend running, all 23 work: `api.translate` calls `/api/translate`, and the language of anything the learner types is detected by `/api/detect-language`. Hand-written Hindi in `src/mock/hindi.ts` still wins over machine translation. Without the backend, only English and that Hindi are available.

For the backend: Sarvam documents Saaras for speech (it detects the language), Mayura for conversational translation in
11 languages, Sarvam Translate for all 23 in a formal tone, and Bulbul for voice. Beginner text wants the conversational
one where it exists. Cache lesson translations, and have a fluent speaker check them: trading words translate badly.

## Looks

Four directions share one layout: Slate, Sun, Sky and Clear. Each is a block of variables at the top of
`src/styles.css`, switched by `data-look`. `LookPicker` is for comparing them. Delete it once one is chosen.

## Timeframes

15m, 30m, 1h, 2h, 4h, 1D and 1W, from one menu. `src/chart/timeframes.ts` builds every timeframe from the same
uncovered days: each day carries 32 fifteen-minute bars, and weeks merge five days. Lines, notes and drawings are
stored by price and day, never by candle, so they stay in place when the timeframe changes. A step uncovers one day,
or the rest of the week on 1W. A month is left out because the sample has about a year of data (270 days).

## Connecting the backend

Start FastAPI as described in the [root README](../README.md). `src/api/marketApi.ts` requests canonical candles from `/api/market/candles`. `src/api/instructorApi.ts` posts lesson questions to `/instructor`. In development Vite forwards both paths to `http://127.0.0.1:8000` by default. To test against a different local backend, start Vite with `CHARTSENSE_MARKET_PROXY_TARGET=http://127.0.0.1:8011 npm run dev`. In a deployed setup, serve the API from the same origin or configure `VITE_API_BASE_URL` with an API origin that permits the frontend origin. Both are public routing configuration.

The lesson still defaults to `createMockApi()`, with live Sarvam answers for questions only. Its separate `TrainerApi` HTTP adapter remains available via `VITE_LESSON_API_BASE_URL` for a server that implements the proposed endpoints in `src/api/httpApi.ts`. The current FastAPI app does not implement that lesson contract. A standalone single-file build can play the mock lesson without a backend. The market workspace requires the candles endpoint.

Three rules the backend needs to keep:

1. **Covered days stay on the server.** `POST /sessions` returns only history and a count. Each value leaves
   through `POST /sessions/:id/uncover`. (The mock follows the same rule at the API boundary, but its data ships in
   the bundle, so a determined person could find it there.)
2. **Replies are one or two short sentences.** The player shows one caption at a time.
3. **Secrets never reach the browser.** Anything prefixed `VITE_` is public. Sarvam and model keys belong on the server.

## Voice

`src/voice/useVoice.ts`: with the backend connected, the microphone records with `MediaRecorder` (up to 28 seconds;
press Stop when done) and `/api/transcribe` sends it to Sarvam Saaras, which works in any browser and all 23 languages
and switches the interface to the language it hears. Without the backend it falls back to the browser's own speech
recognition, where one exists. Read-aloud still uses browser speech synthesis. Speech always lands as editable text and
is never submitted by itself.

## Map

| Folder | Holds |
| --- | --- |
| `src/api` | Contract, HTTP adapter, mock adapter, and the one switch between them |
| `src/mock` | Synthetic OHLC, mission copy, instructor rules, tests |
| `src/chart` | Lightweight Charts wrapper: cover, level, timeframes, drawings, pinned notes |
| `src/analytics` | Local development event types and console tracking |
| `src/workspace` | Session state, drawing rail, instructor panel, lesson timeline |
| `src/entry` | Home chat: saved chats (`chats.ts`), thread and lessons panel |
| `src/language` | Language list, translation context, override menu |
| `src/voice` | Dictation, read aloud, and the shared type-or-speak field |

## Third party

Charts by [TradingView Lightweight Charts](https://www.tradingview.com/), Apache 2.0. Its licence asks for a visible
credit and link, which is the small logo on the chart. Type is Gabarito and Figtree, SIL Open Font License.

## Optional account and progress sync

Learning does not require an account. To enable the home screen's **Save progress** control, enable the email provider in Supabase Auth and add the app's actual HTTP(S) URL as an allowed redirect URL. Native email/password sign-in, signup and password recovery do not require Google Cloud. Google is optional via `VITE_SUPABASE_GOOGLE_ENABLED=true` only after its provider is configured. For public email confirmation/recovery, configure custom SMTP; the default service is restricted to project team addresses. In `frontend/.env`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (the key begins with `sb_publishable_`). Those values are intentionally public; never provide a secret/service-role key. The build rejects other key formats. The official Supabase JS client uses PKCE and handles callback/session refresh. The backend separately verifies each bearer token with Supabase.

The learner explicitly chooses to upload **completed lesson flags only** through `PUT /api/me/data`. There is no automatic guest data upload. The account dialog warns that local progress may belong to someone else. The optional restore action adds account completions to browser-local progress without deleting other completions. Guest and restored progress remain on the device after sign-out; use care on shared devices. Chats, drawings, speech, call transcripts and raw answers remain outside this sync. No Supabase credentials are needed to use the guest experience, and a standalone file hides the account control.
