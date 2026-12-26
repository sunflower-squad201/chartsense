# Where to find each Sarita value in the Sarvam dashboard

The Voice Agents dashboard is at `https://indus.sarvam.ai/samvaad`. Put every value in the repository's root `.env` for local use, and in Vercel → Project → Settings → Environment Variables for deployments. Never commit `.env`.

**"Documented"** means a Sarvam doc page states the location (linked). **"Unverified"** means the docs do not say where it is. Those locations are best guesses for the owner to confirm and report back.

| Variable | Where it is | Source | Notes |
|---|---|---|---|
| `SARITA_AGENT_ID` | Agents list → Sarita's **···** menu → **Copy agent ID**. Also shown in an inbound deployment's **Agent details** | Documented: [navigating the workspace](https://docs.sarvam.ai/voice-agents/build/navigating-workspace), [inbounds](https://docs.sarvam.ai/voice-agents/deploy/inbounds) | Owner gave `Trading-Bud-4013cd7f-1a6b`. Backend only. |
| `SARITA_ORG_ID` | **Unverified.** The docs never say where it is shown. Check in this order: (1) **Deploy with code** (`https://indus.sarvam.ai/samvaad/deploy/with-code`), whose API recipes and WebSocket details are generated for your agent; (2) the browser address bar while Sarita is open; (3) ask developer@sarvam.ai | [Web SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web) only says "Your organisation ID". [Deploy with code](https://docs.sarvam.ai/voice-agents/deploy/deploy-with-code) | Backend only. Letters, digits, `._:-`. |
| `SARITA_WORKSPACE_ID` | **Unverified.** Same places as the org ID | [Web SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web): "Your workspace ID" | Backend only. |
| `SARITA_APP_VERSION` | Sarita's canvas → version selector next to the agent name → the number of a **Committed** version (not the Draft). After changing the prompt or variables, **Commit** to create a new number | Documented in part: [versioning](https://docs.sarvam.ai/voice-agents/build/agent/versioning) defines Draft, Committed and Deployed. The selector's exact label is unverified | Integer ≥ 1. The SDK docs say a connection with no committed version fails. Bump this value whenever you commit the reviewed `AGENT_CONFIG.md` changes. |
| `SARITA_VOICE_AGENTS_API_KEY` | **Settings → API Key** → create a key and copy it | Documented: [API key](https://docs.sarvam.ai/voice-agents/settings/api-key) | Sent as `X-API-Key` and scoped to the workspace. It is **not** `SARVAM_API_KEY` (the model APIs' `api-subscription-key`). Backend only; never in a `VITE_` variable. |
| `SARITA_DEPLOYMENT_ID` | **Deploy → Inbounds** → open Sarita's inbound deployment → **Deployment details** → deployment ID | Documented: [inbounds](https://docs.sarvam.ai/voice-agents/deploy/inbounds) | Used to reject webhooks from other deployments. |
| `SARITA_WEBHOOK_SECRET` | **Settings → Webhooks → Add webhook**. Set the URL to `https://<your domain>/api/webhooks/sarvam/call-ended`, then **Create**. Copy the signing secret **before clicking Done**: it is shown only once. Then select this saved webhook in the inbound deployment's webhook setting | Documented: [saved webhooks](https://docs.sarvam.ai/voice-agents/settings/webhooks) | Full value including the `whsec_` prefix. Up to 5 webhooks per workspace; the URL must be HTTPS. An inline URL on the deployment sends **unsigned** deliveries, which ChartSense rejects. |
| `VITE_SARITA_PHONE` (frontend) and `SARITA_AGENT_PHONE` (backend, optional) | **Deploy → Phone Numbers**. Also listed under the inbound deployment's **Deployment details** → assigned phone numbers | Documented: [phone numbers](https://docs.sarvam.ai/voice-agents/deploy/telephony/manage-numbers), [inbounds](https://docs.sarvam.ai/voice-agents/deploy/inbounds) | Use E.164 format, e.g. `+918000000000`. The `VITE_` value is public by design (it is shown to learners). The backend sets `capabilities.phone` from either variable. |
| `CHARTSENSE_GUEST_SECRET` | Not in Sarvam. Generate it locally: `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` | — | Backend only, at least 32 characters. Rotating it invalidates guest tokens and resets that day's per-identity counts. |

## Other dashboard settings the owner should change

- **Max call length:** Sarita's canvas → **Settings** → **Max call length** = 8 minutes ([conversation settings](https://docs.sarvam.ai/voice-agents/build/conversation-settings); the docs say the maximum allowed is 60 minutes). This is the provider-side cap behind `SARITA_VOICE_MAX_SECONDS=480`.
- **Languages allowed:** Sarita's canvas → **Settings** → Languages. Voice supports 12 languages: English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu, Assamese ([voice and language](https://docs.sarvam.ai/voice-agents/build/voice-language)). The Web SDK's `initial_language_name` accepts the first 11 only. Enable the ones you want Sarita to speak.
- **Output variables:** Sarita's canvas → **Variables** tab → Output variables. Paste from `docs/sarita/AGENT_CONFIG.md` after review, then commit a new version.
- **Plan limits:** Pay-as-you-go allows 4 concurrent calls and 20 call starts per minute, org-wide ([pricing](https://docs.sarvam.ai/voice-agents/pricing)). Do not change the plan without the owner's approval.

## After setting the values

1. Run `GET /api/sarita/capabilities`. It should show `browser_voice: true`, but only once the durable store (Agent 3's SQL store) is deployed, `inbound_webhook: true` and `phone: true`.
2. Make one browser call and one phone call, then check **Call Logs**.
3. In the dashboard, check whether the browser call produced a webhook delivery. The List webhook deliveries API also shows this ([inbounds → Webhooks](https://docs.sarvam.ai/voice-agents/deploy/inbounds)).
4. Share a **redacted** copy of the delivery body with the developers. Remove the phone number, transcript and summary, and keep the field names and the shape of the IDs. Without it, browser-call summaries cannot be linked to accounts (`docs/SARITA_INTEGRATION.md`).
