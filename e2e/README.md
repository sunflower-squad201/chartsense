# ChartSense browser acceptance tests

Covers the milestone goal (docs/M2_CONTRACTS.md): guest onboarding → real conversation with Sarita → relevant lesson → interactive practice → feedback → optional Google sign-in → saved progress → restored progress on a later visit.

## Run the automated part

```sh
cd e2e
npm install            # isolated from frontend/; Playwright 1.58.2
npx playwright install chromium   # skip if already cached
npm test               # starts the frontend dev server on :5190 with scripted instructor answers
E2E_BASE_URL=https://<deployment> npm test   # against a running deployment instead
```

The automated tests need no credentials and never sign in. Results: `playwright-report/` (git-ignored).

| Step | Test | How |
|---|---|---|
| 1 Guest onboarding | `1. guest onboarding` | Automated |
| 2 Conversation with Sarita | `2.` (fixme) | Manual below; configuration-dependent |
| 3 Relevant lesson | `3. relevant lesson` (scripted text matcher) | Automated; `3b` (Sarita recommendation card) manual |
| 4 Interactive practice | `4. interactive practice` (lesson opens, controls present) | Automated; full drawing is manual (step 5) |
| 5 Feedback | `5.` (fixme) | Manual below |
| 6 Google sign-in | `6.` (fixme) | **Owner only** |
| 7 Saved progress | `7.` (fixme) | **Owner only** |
| 8 Restored progress | `8a` guest reload automated; `8b` signed-in later visit | `8b` **owner only** |
| Analytics | `analytics: events batch…` | Automated (route intercepted; nothing reaches a server) |

## Manual script (record evidence in docs/RELEASE_READINESS.md)

Agents must not type passwords or use the owner's Google account. Steps 6, 7 and 8b are done by the owner.

**Step 2. Conversation with Sarita (browser voice).** Preconditions: all `SARITA_*` settings present, `GET /api/sarita/capabilities` returns `browser_voice: true`. On home, choose "Talk here in the browser", allow the microphone, ask "What is a candle?" in Hindi, interrupt Sarita mid-answer, then switch to English. Expect: states connecting → listening → speaking; interruption stops her speech; reply follows the language switch; Mute and End work by keyboard (Tab, Enter/Space). Evidence: screen recording, `reference_id` from the network tab (not the signed URL), timestamp. Phone: dial `VITE_SARITA_PHONE`, ask the same; evidence = call time and the webhook log line (no number recorded).

**Step 3b. Recommendation card.** End the call after describing a difficulty ("I keep getting fooled by fake breakouts"). Expect the disclosure text before sending, then a card recommending "The false breakout" or no recommendation; "Start" opens that lesson. Repeat with only "Hello": expect no recommendation.

**Step 5. Feedback.** In "The invisible ceiling", play to "Your turn", click along the tops of 1, 2 and 3 to draw a line near 110, choose a stance, uncover the days. Expect: line accepted, outcome explained, takeaway shown, hints available and not giving the answer.

**Step 6. Google sign-in (owner).** In a fresh browser profile, finish a lesson as a guest, then "Sign in with Google". Expect a return to the same screen, account control showing the account, guest progress offered for saving (explicit action).

**Step 7. Saved progress (owner).** Accept saving. Expect `PUT /api/me/data` 200, and in Supabase a `learner_profiles` row with the lesson completed. Evidence: response status and row count (no email in the evidence).

**Step 8b. Restored progress (owner).** Open the deployment in a different browser profile, sign in with the same Google account. Expect the completed lesson to show as done and the next lesson offered.
