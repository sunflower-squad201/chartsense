# Google sign-in for ChartSense

Part 1 is for Bhavya. Part 2 is the prompt for Codex or Claude Code.

## Part 1. What is needed before any code

| Need | Why | Who |
| --- | --- | --- |
| A domain you own, such as `chartsense.example` | Google shows your app's name properly only after it checks that you own the domain | Bhavya |
| The backend online, on the same domain as the site (`/api` forwarded to FastAPI) | The sign-in cookie then works in Safari and other browsers that block third-party cookies | Bhavya, with the agent |
| A Postgres database | There is none today. Progress lives only in each browser | Bhavya creates it |
| A Google Cloud project and a **Web application** client ID | Identifies ChartSense to Google. This flow needs no client secret | Bhavya |
| A public home page, a privacy policy and terms, on that domain | Google asks for these links. The privacy policy must also be linked from the home page | Bhavya, with a legal check |
| A support email | Shown on Google's screen | Bhavya |
| A decision on age | See below | Bhavya |

### Setting up Google

1. In Google Cloud Console, create a project and open **Google Auth Platform**.
2. Fill in the app name, support email, home page, privacy policy, terms and authorised domain.
3. Ask only for `openid`, `email` and `profile`. These are basic permissions, so the longer review for sensitive data does not apply.
4. Create a client of type **Web application**. Under **Authorized JavaScript origins**, add the live address, `http://localhost` and `http://localhost:5173`.
5. Submit the branding for verification. Google says this usually takes 2 to 3 business days.

### Age and privacy in India

India's data protection rules treat anyone under 18 as a child and require verifiable consent from a parent. The main duties, including notices, deletion and parental consent, start in mid-May 2027. The simplest first version offers accounts only to adults and lets everyone use ChartSense without one. This is not legal advice: have a lawyer check it before launch.

### Decisions already made (change them here if you disagree)

- **Sign-in is optional.** Nobody meets a login wall. The welcome guide, lessons, workspace and asking Sarita all work without it.
- **It is offered once, after the first chart is finished:** "Keep your progress?" It is also in the sidebar. At that point there is something worth saving.
- **Google only** for now. No passwords.
- **Chats stay in the browser.** They are personal, and saving them needs its own consent.

---

## Part 2. The prompt

> You are working in the ChartSense repository: React, TypeScript and Vite in `frontend/`, FastAPI in `backend/`. Read `docs/HANDOFF.md` and `docs/ARCHITECTURE.md` first.
>
> **Goal.** Let a learner sign in with Google so their progress and drawings follow them to another device. Signing in is optional, and everything that works without an account today must keep working.
>
> **Before coding,** check that these exist: `GOOGLE_CLIENT_ID`, a Postgres `DATABASE_URL`, and a plan to serve the frontend and `/api` from one domain. If any is missing, tell Bhavya which one. Build and test against a local database and a fake Google verifier meanwhile. Never invent a client ID.
>
> ### How sign-in works
>
> 1. The frontend shows Google's own button from Google Identity Services (`https://accounts.google.com/gsi/client`), loaded only when the sign-in panel opens. Follow Google's branding rules. Do not draw a custom Google button.
> 2. `GET /api/auth/nonce` returns a random, single-use value that expires in 10 minutes and is tied to this browser with a short-lived cookie. Pass it to Google.
> 3. Google returns an ID token to the page. Send it to `POST /api/auth/google` as JSON.
> 4. The backend verifies it with the `google-auth` library: signature, `aud` equals `GOOGLE_CLIENT_ID`, issuer, expiry and nonce. Never trust a name, email or ID sent separately by the browser.
> 5. Find or create the user by the token's `sub`. **Do not use email as the key:** it can change.
> 6. Create our own session: a random 256-bit value, with only its hash stored. Send it as an `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` cookie, named with the `__Host-` prefix in production. It lasts 30 days. Do not keep Google's token anywhere, including localStorage and logs.
>
> ### Endpoints
>
> | Endpoint | Does |
> | --- | --- |
> | `GET /api/auth/nonce` | Starts a sign-in |
> | `POST /api/auth/google` | Verifies the token, starts a session, returns the user |
> | `GET /api/me` | Returns the user, or `null` with status 200 when signed out |
> | `POST /api/auth/logout` | Ends this session on the server and clears the cookie |
> | `GET /api/me/data`, `PUT /api/me/data` | Reads and saves progress, drawings and settings |
> | `GET /api/me/export` | Downloads everything stored about the learner |
> | `DELETE /api/me` | Deletes the account and all its data |
>
> Requests that change something must reject an unexpected `Origin`. Rate-limit the sign-in endpoints. Every data query must be limited to the signed-in user.
>
> ### Tables (use migrations)
>
> | Table | Columns |
> | --- | --- |
> | `users` | `id`, `google_sub` (unique), `email`, `name`, `adult_confirmed_at`, `created_at`, `last_seen_at` |
> | `sessions` | `token_hash` (primary key), `user_id`, `created_at`, `expires_at` |
> | `lesson_progress` | `user_id`, `lesson_id`, `seen_at`, `done_at` |
> | `drawings` | `user_id`, `instrument`, `data` (JSON), `updated_at` |
> | `settings` | `user_id`, `language`, `look` |
>
> Deleting a user deletes their rows everywhere. Do not store the Google photo, chats, questions, voice, phone number or call transcripts.
>
> ### Moving browser progress into the account
>
> Today it lives in localStorage: `chartsense.first-visit`, the per-lesson seen and done keys in `workspace/useSession.ts`, `chartsense.drawings.<instrument>`, `chartsense.language` and `chartsense.look-3`. Put reading and writing these behind one small storage module, then add the account behind it.
>
> - First sign-in: a lesson done in either place counts as done. Combine drawings by their ID, and keep both when unsure. Never silently delete a drawing.
> - Validate uploaded drawings with the same rules as `chart/savedDrawings.ts`, and cap their size.
> - Save locally first, then to the account. If the network fails, keep working and retry later.
> - Sign-out asks whether to remove this learner's data from this browser. Phones and laptops are often shared.
> - If a different person signs in on the same browser, do not merge the previous person's data into their account.
>
> ### What the learner sees
>
> - After the first chart: "Keep your progress?", "Sign in to pick this up on another phone or laptop.", Google's button, and "Not now". If they choose "Not now", do not ask again. Leave it in the sidebar.
> - The panel says plainly what is saved (name, email, finished lessons, drawings) and links to the privacy policy. Before the button works, the learner confirms they are 18 or older. If they do not, they carry on without an account.
> - Signed in: their first name in the sidebar opens **Sign out**, **Download my data** and **Delete my account**. Deleting asks for confirmation and says it cannot be undone.
> - **Google blocks sign-in inside many in-app browsers**, such as links opened within Instagram. Detect the common ones, and show "Open in your browser to sign in" with a copy-link button. Do not let people reach Google's error page.
> - Cancelling Google's window is not an error. If sign-in fails, say so in one plain sentence and let them continue learning.
> - Use the existing Gallery look, the `t()` translations, visible focus, and 44 px touch targets. Check 320, 390 and 1280 px.
>
> ### Settings
>
> Backend: `GOOGLE_CLIENT_ID`, `DATABASE_URL`, `APP_ORIGIN`. Frontend: `VITE_GOOGLE_CLIENT_ID`, which is public by design. Without them, hide sign-in completely. If you set a Content Security Policy, allow Google's sign-in addresses, and use `Cross-Origin-Opener-Policy: same-origin-allow-popups` so the window can report back. The repo is public: never commit `.env` files or database addresses.
>
> ### Tests that must pass
>
> - Reject a token that is expired, meant for another app, badly signed, or carries a reused or missing nonce.
> - The same `sub` with a new email is still the same user.
> - One learner cannot read or change another's data.
> - A signed-out or expired session stops working on the server, not only in the browser.
> - Deleting an account removes every row. Export contains everything stored.
> - Merge cases: only browser data, only account data, both, a repeat sign-in, and a different person.
> - With no settings present, no sign-in appears and all current tests still pass.
>
> **Work in this order, stopping after each for Bhavya to try it:** (1) database, verification and sessions with tests; (2) the sign-in panel and sidebar menu; (3) saving and merging; (4) export, deletion and the in-app browser message. At the end, list what you could not test with a real Google account.

---

Checked in December 2026 against Google's guides: [client ID setup](https://developers.google.com/identity/one-tap/web/guides/get-google-api-clientid), [verifying the token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), [best practices](https://developers.google.com/identity/siwg/best-practices), [brand verification](https://developers.google.com/identity/verification/authentication-verification) and [in-app browsers](https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html). Indian dates: [Delhi government summary](https://it.delhi.gov.in/sites/default/files/IT/generic_multiple_files/annexure-i.pdf).
