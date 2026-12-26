# Configuration checklist (owner)

Everything ChartSense needs from you, in order. Secrets go only into the root `.env` (local) and Vercel's environment variables (production). Never paste a secret into chat, an issue, a commit or a screenshot.

Legend: **[now]** can be done today · **[after deploy]** needs the public URL · **[agent]** we do it once you finish the step before.

Dashboard locations were checked against Sarvam's documentation on 2026-12-26 (sources in `docs/sarita/DASHBOARD_VALUES.md`). "Unverified" means the documentation does not say.

## 1. Sarvam (Voice Agents dashboard) [now]

Open the Sarvam dashboard (<https://dashboard.sarvam.ai>) and go to **Voice Agents**, then open the agent `Trading-Bud-4013cd7f-1a6b` (Sarita).

| Value | Where to get it | Where to put it |
|---|---|---|
| `SARITA_AGENT_ID` | Already set: `Trading-Bud-4013cd7f-1a6b` | root `.env` (done) |
| `SARITA_ORG_ID` | Unverified: the docs do not say. Try the address bar while the agent is open (`.../orgs/<org id>/workspaces/<workspace id>/...`) or the agent's **Deploy with Code** snippet; otherwise ask Sarvam support | root `.env`, Vercel |
| `SARITA_WORKSPACE_ID` | Unverified, same places as the org ID (after `workspaces/`) | root `.env`, Vercel |
| `SARITA_APP_VERSION` | The agent's **version selector**: the number of a **committed** version, not a draft | root `.env`, Vercel |
| `SARITA_VOICE_AGENTS_API_KEY` | Voice Agents **Settings → API Key**. This is **not** the same key as `SARVAM_API_KEY` used for chat and translation. Create a dedicated key named "ChartSense website" so it can be revoked on its own | root `.env`, Vercel. **Never** in any `VITE_` variable |
| `VITE_SARITA_PHONE` | **Deploy → Phone Numbers**: the number assigned to Sarita's inbound deployment, with country code, for example `+91 80 1234 5678` | `frontend/.env`, Vercel. It is public by design |
| `SARITA_DEPLOYMENT_ID` | **Deploy → Inbounds →** Sarita's deployment **→ Deployment details** | root `.env`, Vercel |
| `SARITA_WEBHOOK_SECRET` | [after deploy] Settings → **Webhooks** → create a saved webhook with URL `https://<your domain>/api/webhooks/sarvam/call-ended`. Copy the signing secret when it is shown (it starts with `whsec_` and is shown once). Then open the inbound deployment and select that saved webhook | root `.env`, Vercel |

Also in Sarvam:

1. **Spending and usage limits**: set a monthly spending cap and per-day call or minute limits for the workspace (Billing / Usage). The app's own limits (3 voice sessions per browser or account per day, 8 minutes each, 100 per day overall) are not a substitute.
2. **Maximum call duration**: in the agent's **Settings**, set the maximum call duration (up to 60 minutes allowed) to **8 minutes**. This makes Sarvam enforce the limit, not only the app.
3. **Languages**: Sarvam voice supports 12 languages (English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu, Assamese). Enable all 12 on the agent. Text lessons keep all 23.
4. **Web interaction**: confirm the agent may be used from the web SDK (not only telephony).
5. **Output variables and prompt** [agent, then you]: review `docs/sarita/AGENT_CONFIG.md` when the voice agent delivers it, then paste the variables and prompt into the agent and commit a new version. Send us the new version number (`SARITA_APP_VERSION`).
6. Send us Sarita's current system prompt, voice settings and knowledge base sources (titles or links are enough; no private documents in the repository).
7. [after deploy] Place one test call to Sarita and one browser voice session, then tell us. We capture the real webhook payload (with the signature verified and personal fields redacted) to confirm the field names.

## 2. Backend secrets you generate [now]

| Value | How | Where |
|---|---|---|
| `CHARTSENSE_GUEST_SECRET` | In a terminal: `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` | root `.env`, Vercel (a different value in each) |

## 3. Supabase [now and after deploy]

Project: `https://jagnqhdniwbsxtsfbtdc.supabase.co`.

1. [after deploy] **Authentication → URL Configuration**:
   - Site URL: `https://learnchartsense.vercel.app` (or the domain we settle on).
   - Redirect URLs: add `https://learnchartsense.vercel.app/**` and keep `http://localhost:5181/**` (the local single-origin preview) and any local ports you use.
2. **Authentication → Providers → Google**: already enabled. Leave the client ID and secret as they are.
3. **Production database URL** [now]: **Connect** (top bar) → **Transaction pooler** → copy the URI (host ends in `pooler.supabase.com`, port **6543**). Put it in Vercel as `DATABASE_URL` only. The transaction pooler suits short-lived serverless functions; we disable prepared statements in the driver for it.
4. **Least-privilege runtime role** [agent, then you]: we will give you a short SQL script to create a role that can read and write only the `chartsense` schema. You run it in the SQL editor and put that role's pooler URI in Vercel instead of the owner credential. Migrations still run locally with the owner credential.
5. **Migration `0002`** [agent]: we show you the SQL first, then apply it after you approve.
6. Two accounts you can sign in with, for the isolation test. You sign in yourself; agents never type passwords.

## 4. Google Cloud (OAuth client used by Supabase) [after deploy]

Google Cloud Console → **APIs & Services**:

1. **Credentials** → the OAuth 2.0 client used by Supabase:
   - **Authorized redirect URIs** must contain `https://jagnqhdniwbsxtsfbtdc.supabase.co/auth/v1/callback` (it should already; Supabase handles the redirect back to our site).
   - **Authorized JavaScript origins**: add `https://learnchartsense.vercel.app`.
2. **OAuth consent screen**: if the publishing status is **Testing**, only listed test users can sign in. Either add both test accounts as test users, or publish the app (Google may ask for verification if you request sensitive scopes; ChartSense only needs email and profile).
3. Set the app name, support email and the privacy policy link we will add at `/privacy`.

## 5. Vercel [now]

1. Install the CLI and sign in. In this Claude Code session type:
   `! npm install -g vercel` then `! vercel login` (choose GitHub, approve in the browser).
2. Tell us which account or team the project belongs to (`! vercel teams ls` lists them). Stay on the free **Hobby** plan unless you approve otherwise. Note that Hobby is for non-commercial use.
3. Give Vercel access to the GitHub repository: on <https://vercel.com/new>, under **Import Git Repository**, choose **Adjust GitHub App Permissions** and allow the `sunflower-squad201/chartsense` repository. **Do not click Deploy yet**: we add the `vercel.json` routing and function configuration first, then link the project named **`learnchartsense`** from the CLI. The name was free on 2026-12-26 (no deployment at `learnchartsense.vercel.app`); Vercel confirms it when the project is created.
4. [agent] We list the environment variables to add under **Settings → Environment Variables** (Production): `SARVAM_API_KEY`, `DATABASE_URL` (pooler), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, every `SARITA_*` value above, `CHARTSENSE_GUEST_SECRET`, and the public `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_GOOGLE_ENABLED=true`, `VITE_SARITA_PHONE`. You paste the secret values yourself in the dashboard.
5. Each production deployment is published only after you approve it.

## 6. What happens without each item

| Missing | Effect |
|---|---|
| Phone number | Call Sarita stays hidden; text instructor still works |
| Org, workspace, version or Voice Agents key | Browser voice stays off in production (dev shows a labelled mock); the journey cannot be verified live |
| Deployment ID or webhook secret | Phone results are not received; the webhook returns 503 |
| Vercel access | No public deployment |
| Supabase redirect URL or Google origin | Google sign-in fails on the public site; guest learning still works |
| Pooler `DATABASE_URL` | Saved progress unavailable on the public site (503 with a friendly message); guest learning still works |
