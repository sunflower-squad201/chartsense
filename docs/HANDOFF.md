# ChartSense: first visit, handoff

For the coding agent (Claude Code or Codex) working in this repo. It explains the product rules, what exists, and what is left.

## 0. Where things stand

The `call-sarita` branch, based on `3212f51`, adds the pieces below. Frontend and backend tests pass. All six lessons were played to the end in a browser, and the main screens were checked at laptop, 390 and 320 px sizes. **Not tested:** a real call to Sarita, live Sarvam answers or Bulbul audio, real phones, and the backend's own request to Kraken (its answer format was checked separately, and tests use that format).

| Built | Where |
| --- | --- |
| Welcome guide: one screen showing Learn, Ask Sarita and Practise | `frontend/src/welcome/` |
| Gallery look: terracotta, blue and linen, now the default | `styles.css` (`data-look='gallery'`), `look.tsx` |
| First visit: candle, pull-apart, zone, stop loss, next day | `frontend/src/first/firstVisit.ts` (chart and script), `FirstVisitPage.tsx` (page) |
| Sarita speaks her lines in the first chart and the lessons, on by default | `voice/narrator.ts`, `first/script.ts`, `backend/sarvam_speech.py` |
| Call Sarita: dials on phones, scannable code elsewhere | `frontend/src/call/` |
| Simpler home: newcomers see one Start button; others see the next lesson and chat | `frontend/src/entry/Entry.tsx` |
| Lessons on their own page, in order, with progress | `frontend/src/entry/Lessons.tsx` |
| Three more lessons: the false breakout, too messy to call, worth waiting for | `frontend/src/mock/lessons.ts`, `mock/series.ts` |
| Instrument picker, with real Bitcoin, gold and euro history, off by default | `backend/kraken_market.py`, `docs/MARKET_DATA.md` |
| Trade plan: entry, stop loss, target and risk to target, with what happened next | `chart/plan.ts`, `workspace/PlanCard.tsx` |
| Test yourself: hides later candles in the workspace, then plays them | `workspace/MarketWorkspace.tsx` |
| Hidden days play by themselves and stop for a decision | `playOn` and `uncover` in `workspace/useSession.ts` |
| Each lesson teaches once, not once for all lessons | `lessonSeen` in `workspace/useSession.ts` |
| Drag to draw in lessons; move and resize in the workspace | `chart/MarketChart.tsx`, `chart/CandleChart.tsx` |
| Ask Sarita gets the screen, every drawn zone and the right timeframe | `api/chartForSarita.ts`, `backend/app.py` |
| One helper name (Sarita), one candle style, "Zone" everywhere | across the app |

`firstVisit.ts` draws its own SVG on purpose: Lightweight Charts cannot animate one candle splitting. Do not copy that approach for ordinary charts.

## 1. Who it is for

Someone who has never seen a price chart, or who has started learning, feels overwhelmed and is close to giving up. They may visit only once. They should leave having read a candle, marked a zone and set a stop loss.

The goal is understanding. Never give buy or sell advice or signals.

## 2. Rules for the experience

1. **One door.** A first-time visitor sees the welcome guide once, on one screen, with one main button that starts this flow. Do not turn the guide into a slideshow or a tour with pop-up tips. It stays available as "How it works" in the sidebar. Someone who knows candles can skip to the zone part.
2. **Sarita does everything; the learner acts to try something or give an opinion.** No "uncover next day" button. Days play by themselves and stop when there is something to decide.
3. **One thing on screen to do at a time.** A tool appears when Sarita needs it and leaves afterwards.
4. **The hand comes before the menu.** The learner pulls a candle apart first. The 1D / 4H / 2H buttons appear after that.
5. **Wrong is normal.** A miss gets a specific hint, then an offer to do it for them. No red failure state, score or streak.
6. **One character.** Use Sarita everywhere. "Sense" goes away.
7. **Save the strong line.** Only "Din theek dikh raha tha. Andar kahani kuch aur thi." gets the large type.
8. Candles stay black and white: hollow for up, solid for down. The accent colour belongs to what the learner touches or makes. It is never red, which reads as an error.
9. In the Gallery look each colour has one job. Do not swap them.

| Colour | Job |
| --- | --- |
| Gallery Blue `#0B369A` | What the learner draws or selects, and the home screen's background |
| Burnt Terracotta `#C34811` | The next thing to press |
| Stone Linen `#D9D1CA` | The background around charts and lessons |
| Deep yellow `#8A5A00` | Stop loss only, always striped and labelled |

Text on terracotta is white: linen on terracotta is only 3.3:1, too faint for small text. The drawings in `welcome/pictures.tsx` are original. Do not replace them with stock art without a licence.

## 3. The flow

| Part | What happens | The learner does | Moves on when |
| --- | --- | --- | --- |
| 1. One day | A dot traces one day's price (₹100 to ₹104), then the trail folds into one candle | Watches | It finishes |
| 2. Open the day | Handles sit on both sides of the candle. Pulling splits it 1 → 2 → 4. Pushing rejoins it | Drags | They reach 4 pieces and return to 1, then press one button |
| 3. Zone | More days play. Price falls to about ₹100 twice and turns up | Drags a box over the turns | The box covers both turns and is no more than ₹6.5 tall |
| 4. Stop loss | "Say you bought at ₹104." A line appears | Drags it to where the guess would be wrong | They keep it |
| 5. Next day | A calm-looking day with a long thin tail arrives | Pulls the day open | The 4-hour candle shows the fall to ₹96 |

All of Sarita's lines are in `first/script.ts`: Hinglish, English, and the Devanagari that is sent to the voice. Change them together.

### Details that must survive

- **Pull-apart:** the day's high and low stay as fixed dotted lines, the price trail stays faintly behind, and the label reads "1 din = 2 × 4 ghante". These show that nothing changed except the slicing. The drag is continuous and settles on the nearest step in about 260 ms. A tap on a handle and the arrow keys also work.
- **Zone:** drag works, and so do two taps. The shape follows the pointer. Esc cancels. After two misses, offer to draw it. An accepted box stretches across the chart.
- **Stop loss:** the label shows the loss per share, live. If the line is inside or above the zone, Sarita explains once, then allows it.
- **Both endings are honest.** A stop at ₹96 or higher is hit. A lower one is not hit, and Sarita says it would have cost more. She also says price came back this time and does not always.
- A sale at a stop can happen at a worse price, so always say "about".
- Lines advance by themselves, and tapping the text skips ahead. The progress bars replay a part.
- Reduced motion, visible focus and 44 px targets are kept.

The lines are hand-written in English, Hinglish and Devanagari. Hindi displays the Devanagari script; Hinglish is an explicit optional toggle in the Hindi first visit. Other languages translate from the English source. The first visit offers the global language menu (all 23 locales, with an automatic detection reset). Narration tries Bulbul only in its configured locales, then the device voice, and retains text if audio cannot play. Translation fluency and live voice support still need testing.

## 4. Rules for the code

**Charts.** `MarketChart.tsx` (lessons, days) and `CandleChart.tsx` (workspace, timestamps) still have separate drawing code. Move it into one shared layer that takes "time to x" and "price to y" functions. Do not add another chart. Keep drawings already saved in people's browsers.

**Timeframes.** Build bigger candles from the same small bars: first open, last close, highest high, lowest low. Lessons use an 8-hour day, so 1 day = 2 × 4H. The workspace uses 24 hours, so 1 day = 6 × 4H. NSE trades 6 h 15 min. Take the count from the session length. The workspace has no 2H button yet, and the first visit teaches 2H.

**Market data.** Follow `docs/MARKET_DATA.md`. Hidden candles must never reach the chart or Sarita. Indian share prices need a licence and must be at least 30 days old.

**Stop loss.** Check a hit against the smallest bars, not the day's close. The workspace's trade plan does this in `chart/plan.ts`. When one candle touched both the stop and the target, it says "unclear" and never guesses.

**Sarita works in two ways, and learners always get both.** She helps inside ChartSense, and they can call her when they would rather talk. Calling never replaces the help on screen. Anywhere a learner can ask her something, they can also call her.

**Inside ChartSense.**
- Learners type or speak a question, and she answers on screen. Questions go to `POST /instructor`, with the chart and drawings they are looking at.
- Never send hidden days. Lesson lines are scripted, never generated live.
- **She says her lines aloud** in the first chart and the lessons. In the first chart, the next step waits until she finishes, and a tap skips ahead. She goes quiet during a call or in a hidden tab, then repeats the line.
- The sound is Sarvam's Bulbul, through `POST /api/speak`. Set `SARITA_VOICE` to the voice the phone agent uses, so she sounds like one person. Without the backend, the device's own voice reads the lines. If there is none, the text still works.
- One setting, `chartsense.voice`, turns her voice on or off everywhere.
- Conversation happens on the call. Do not build a separate live conversation in the browser unless Bhavya asks.

**On a call.**
- The call button sits beside every box where people type to her: home, chat, lessons and the market workspace. The first visit has no such box, so its button is in the header. Do not add more call buttons on the same screen.
- On a phone the button dials. On a laptop it shows a code to scan.
- The voice agent lives on Sarvam's platform. Do not build a second one.
- The number comes from `VITE_SARITA_PHONE`. Set it wherever the app is deployed: without it, every call button disappears. This repo is public, so never commit the number.
- A plain phone call carries nothing from the app. That is why the dialog suggests a first sentence to say. Do not claim she knows the lesson.
- Greeting people by name needs their phone number, their consent and a Sarvam feature nobody has verified. Do not start it without Bhavya.
- Keep typing, speaking a question and calling visibly different.

## 5. What to take from the reference repos

Read at the commits below. Check each licence yourself before copying code.

### Use now

**OpenTick**, MIT, commit `5ca2a77fc4`
https://github.com/RitOnchain/opentick
All in `web/terminal.src.html`. Code can be reused if its MIT notice is kept.

| Take | Where |
| --- | --- |
| Finding which drawing or handle is under the pointer | `distSeg` line 686, `hitTest` line 688 |
| Snapping to open, high, low, close | `chartPoint` line 712 |
| Drag to draw, move, and pull a handle | `pointerdown` line 720 to `endPointer` line 766 |
| Long and short position boxes with stop and target (later lesson) | `paintDrawings` line 631 |
| Replay: pick a bar, play, pause, change speed | lines 835 to 862 |

Leave out: order ticket, depth view, paper trading account, `prompt()` for notes, and the terminal look.

**ChartDesk**, AGPL-3.0, commit `e8744de788`
https://github.com/0xh0ll0w/ChartDesk
**Ideas only. Do not copy its code:** AGPL can require the whole app to be released under the same licence.

- One undo step per user action, up to 50 (described in `js/drawing-model.js`)
- An object list that names each drawing
- Notes that record the price at the moment they were written, which suits "why did I think this?"

### Use later

**ccxt**, MIT, commit `9b67ad5c80`
https://github.com/ccxt/ccxt
`fetch_ohlcv` in the FastAPI backend, for practice on real past **crypto** charts. Example: `examples/py/async-fetch-ohlcv-multiple-symbols-continuously.py`. Save chosen scenarios on the server and do not call exchanges from the browser. Check each exchange's data terms. It does not cover Indian shares, which need a licensed source.

**TradingAgents**, Apache-2.0, commit `d25ed9596a`
https://github.com/TauricResearch/TradingAgents
Read `specs/skills/technical-analysis/SKILL.md` for tone: levels are evidence of past behaviour, not signals, and what comes next is an inference. Do not add its agents.

**claude-agent-sdk-python**, MIT, commit `6194733ee0`
https://github.com/anthropics/claude-agent-sdk-python
Possibly useful offline, to draft lessons for a person to check. Not for live tutoring: Sarvam already does that.

### Do not integrate

| Repo | Why |
| --- | --- |
| [hyperliquid-python-sdk](https://github.com/hyperliquid-dex/hyperliquid-python-sdk) | Places real orders and needs a private key |
| [nautilus_trader](https://github.com/nautechsystems/nautilus_trader) | Professional trading engine (LGPL-3.0) |
| [aggr](https://github.com/Tucsky/aggr) | Live trade flow, too advanced (GPL-3.0) |
| [py-liquidation-map](https://github.com/aoki-h-jp/py-liquidation-map) | Leverage liquidations, last updated in 2023 |

## 6. What is left, in order

Stop after each step so Bhavya can try it.

1. **Fix what testing shows** (section 7). Do this before adding anything.
2. **One shared drawing layer** for both charts. *Done when:* both charts draw, move, resize, delete and undo the same way, and old saved drawings still load.
3. **Add 2H to the workspace.** When someone first opens it, Sarita explains why one day is now six 4H candles.
4. **Sarita checks the drawing.** After a zone is drawn, use plain code to count how often price turned there and how tall the zone is, then have her say it in one sentence. *Done when:* the numbers come from code and have tests.
5. **Remember practice.** "Test yourself" picks a random spot and forgets the result. Ask for a prediction first, then show how the last ten went, without scores or streaks.
6. **Call results and better lesson matching.** Follow the separate Sarita calls prompt.
7. **Google sign-in.** Follow `docs/SIGN_IN_PROMPT.md`. It is optional for learners and needs a domain, a database and a privacy policy first.
8. **Learning events**, without storing what people say, type or draw.

Keep made-up prices labelled as made up.

## 7. Check that it teaches

Show it to 5 people who have never read a chart. Say nothing while they use it. Afterwards, ask:

1. "What does one candle show?"
2. "I switch from 1 day to 4 hours. Did the price change?"
3. "Why did you put your stop there?"

Then give them a chart they have not seen and ask them to mark a zone. That result matters more than whether they finished.

Log only: part started, part finished, attempts per task, help used, skipped, left at which part. Do not log what people say or type.

## 8. Still open

- The repo is public and has no licence file. Choose one before others build on it, and before copying OpenTick code.
- `docs/ARCHITECTURE.md` still says 96 candles and that drawings are discarded. Both are out of date.
- Is ₹6.5 the right limit for a zone that is too tall? It is a guess.
- A fluent speaker should check the Hinglish, and every other language before it ships.
