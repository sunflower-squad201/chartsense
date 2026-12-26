# Sarita voice integration

Sarita is the owner's existing Sarvam Voice Agent (app ID set in `SARITA_AGENT_ID`). ChartSense connects to it; it does not build a second agent. The text instructor and its speech APIs (`/instructor`, `/api/speak`, `/api/transcribe`) are separate and use `SARVAM_API_KEY`. Voice Agents use a different workspace key, `SARITA_VOICE_AGENTS_API_KEY`.

Binding contracts: `docs/M2_CONTRACTS.md` sections 2, 3, 4.1–4.4 and 6. Values to copy from the dashboard: `docs/sarita/DASHBOARD_VALUES.md`. Draft agent configuration for the owner to review: `docs/sarita/AGENT_CONFIG.md`.

Status labels follow contract section 0.

| Piece | Status |
|---|---|
| `POST /api/sarita/recommend` | **Live-verified** against Sarvam (`sarvam-105b-conversations`, JSON mode). Evidence: `docs/agents/agent-2-voice.md` |
| Shared recommendation validator | Deterministic unit tests |
| `GET /api/sarita/voice/.../url` (signed session for the Web SDK) | **Contract-tested** (httpx MockTransport following the SDK 0.0.42 source). **Configuration-dependent**: needs Voice Agents credentials and a durable store |
| `POST /api/sarita/guest` | Unit-tested. **Configuration-dependent**: needs `CHARTSENSE_GUEST_SECRET` |
| `GET /api/sarita/capabilities` | Unit-tested. Reports configuration, not provider health |
| Signed call-ended webhook | **Contract-tested** with signed fixtures. **Configuration-dependent**: needs a saved webhook and a public HTTPS URL. No real delivery captured yet |
| Browser-call summary linking | **Disabled** until a real web-session delivery shows the reference field (see below) |
| Outbound calling | Adapter only; no route, no UI, `outbound_call: false` |

## Browser voice (contract 4.1)

The frontend uses the official SDK `@sarvam/voice-agents-sdk` with `apiKey: ""` and `baseUrl: "/api/sarita/voice/"`. The SDK then requests `GET /api/sarita/voice/orgs/{org}/workspaces/{ws}/apps/{app}/url?...` (source: `dist/modules/socket-manager.js`, `constructUrl` and `getSignedUrl`). `backend/sarita_voice.py`:

1. Ignores the browser's path IDs, query values and `X-API-Key`.
2. Needs `SARITA_ORG_ID`, `SARITA_WORKSPACE_ID`, `SARITA_AGENT_ID`, `SARITA_APP_VERSION` (a committed version number), `SARITA_VOICE_AGENTS_API_KEY` and `CHARTSENSE_GUEST_SECRET`. If any is missing, or no durable store is available, it returns `503 {"code":"voice_not_configured"}`.
3. Resolves the identity:
   - With an `Authorization: Bearer` header, the token is verified with Supabase (`backend/auth.py`). An invalid bearer token gets a 401; the request is never downgraded to a guest.
   - Otherwise it reads the signed `X-ChartSense-Guest` token.
   - With neither, it returns `401 {"code":"identity_required"}`.
4. Atomically reserves a session in the store, with per-identity and global daily limits counted per UTC day. If the reservation is refused, it returns `429 {"code":"voice_limit_identity"|"voice_limit_global","retry_after_seconds":n}` with `x-retry-after`, and Sarvam is **not** called.
5. Calls `https://apps.sarvam.ai/api/app-runtime/orgs/{org}/workspaces/{ws}/apps/{app}/url`:
   - Query: `interaction_type=call`, `version`, `user_identifier` = 32 hex characters of a keyed identity hash, `user_identifier_type=custom`.
   - Header: `X-API-Key`.
   - Request settings: fixed origin, no redirects, 10 s timeout, 16 KiB response cap.
   - The reply must be `{url: wss://..., reference_id}`. Anything else becomes `502 {"code":"voice_provider_error"}`, and the provider body is never echoed.
6. Stores the keyed hash of `reference_id`. The learner ID is stored only when the learner is signed in **and** opted into history; the store enforces that. The route returns `{"url","reference_id"}` with `Cache-Control: no-store`.

**Failure after reservation:** the reservation stays counted. A timeout may already have opened a billable session, and counting it bounds retries against a failing provider. The store interface has no release method. If Agent 0 wants definite failures released, add `release_voice_session(row_id)` to the protocol in both stores.

**Durable store required in deployment.** Voice issuance runs only when `get_store()` returns a store with `durable = True` (Agent 3's `backend/sarita_store_sql.py`). For local development it can also run with `SARITA_ALLOW_MEMORY_STORE=1`, which is ignored when `VERCEL` is set. In-memory counts on serverless would be per instance, so the limits would not hold.

### What the SDK sends that the server cannot control

These points were verified in the SDK 0.0.42 source.

- After receiving the signed URL, the SDK **appends its own `user_identifier` and `user_identifier_type`** to the WebSocket URL (`addUserIdentifierParamsToString`). It sends `agent_variables`, `initial_language_name`, `initial_bot_message` and `initial_state_name` in the WebSocket start message (`dist/utils/message.js`). All of these are browser-controlled.
  - They are never trusted for identity or linking.
  - The frontend should set `user_identifier: "chartsense-web"` and `user_identifier_type: "custom"`, never an email address.
  - The frontend should not set `initial_bot_message` or `initial_state_name`.
  - Whether Sarvam prefers the server-side or the WebSocket-side identifier in its logs is **unverified**.
- `initial_language_name` accepts only the SDK enum: `English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu` (`dist/types/language.d.ts`). The Voice Agents docs list 12 call languages (the same 11 plus Assamese) ([voice and language](https://docs.sarvam.ai/voice-agents/build/voice-language)). **Browser and phone voice cannot cover all 23 ChartSense languages.** The other 11 are text-only, through the instructor and translation.
- Each signed WebSocket URL is single-use, and reconnecting is not supported ([Web SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web)). The URL's expiry time is not stated.

### Session length

- **Client-side:** `SARITA_VOICE_MAX_SECONDS` (default 480) is published in `/api/sarita/capabilities`. The frontend ends the session at that limit.
- **Provider-side:** a provider-side setting exists. "**Max call length** ends the call after a set number of minutes (up to **60**)", found under agent Canvas → **Settings** ([conversation settings](https://docs.sarvam.ai/voice-agents/build/conversation-settings)). **Owner action:** set it to 8 minutes. Until then, only the client-side limit is enforced. The setting applies to the agent, so phone calls are capped too.
- **Plan limits:** these are org-wide. Pay-as-you-go allows 4 concurrent calls and 20 call starts per minute ([pricing](https://docs.sarvam.ai/voice-agents/pricing)).

## Guest token (contract 4.2)

`POST /api/sarita/guest` → `{"guest_token","expires_at"}`.

- Token format: `g1.<random 128-bit id>.<expiry>.<HMAC-SHA256>`, keyed by `CHARTSENSE_GUEST_SECRET` (at least 32 characters). Valid for 30 days.
- Issuance is limited to `CHARTSENSE_GUEST_PER_IP_PER_HOUR` (default 10) per keyed IP hash.
- The client IP is the first `X-Forwarded-For` entry only on Vercel, which overwrites that header. Elsewhere it is the socket address.
- The issuance limiter is process-local. The global daily voice limit is the real cost bound, because anyone can mint new guest tokens.

## Recommendations (contract 4.3)

`backend/recommend.py`:

- **Validator:** `validate_recommendation` is the only validator. The webhook parser uses it too.
  - Unknown lesson IDs and `none` become null.
  - Unknown concepts are dropped; topics are capped at 7 and practice concepts at 3.
  - Enums fall back to `unknown` or `low`.
  - Reason text has quoted passages, emails, links and runs of three or more digits removed, then is cut to 160 characters. Call summaries get the same treatment, cut to 300 characters.
- **Model call:** `sarvam-105b-conversations` with `reasoning_effort=None`, as in `sarvam_provider.py`, so the reasoning model does not spend the budget and return `content=None`. It requests `response_format={"type":"json_object"}`, gets one retry on invalid JSON, then falls back to a null, low-confidence recommendation.
- **Weak conversations:** when no chart concept was discussed, confidence is capped at `low`.
- **Privacy:** turns are never logged, stored or echoed in errors.
- **Identity and limit** (accepted by Agent 0):
  - The route requires a valid `X-ChartSense-Guest` token or a verified `Authorization: Bearer` token; otherwise `401 {"code":"identity_required"}`. An invalid bearer token is never downgraded to a guest.
  - Calls are counted per identity per UTC day through `store.consume_recommendation`, before Sarvam is called. The limit is `SARITA_RECOMMEND_PER_IDENTITY_PER_DAY` (default 30). Over the limit: `429 {"code":"recommend_limit","retry_after_seconds":n}` with a `Retry-After` header.
  - Without `CHARTSENSE_GUEST_SECRET` the route returns `503 {"code":"recommend_not_configured"}`.

## Signed call-ended webhook

Route: `POST /api/webhooks/sarvam/call-ended`.

1. Verifies `Sarvam-Signature` (`sha256=` + HMAC-SHA256 of `"<timestamp>.<raw body>"`, using the full `whsec_` secret) with a 5-minute window ([payload](https://docs.sarvam.ai/api-reference/deployments/webhooks/webhook-payload)). Only **saved** webhooks are signed; a deployment that uses an inline URL sends unsigned deliveries, which are rejected.
2. Checks `app_id` and `deployment_id`.
3. Calls `store.claim_webhook(sha256(app, deployment, interaction_id))` **before any side effect**. A duplicate gets `200 {"accepted":true,"duplicate":true,"linked":false}`.
4. Projects the output variables through the shared validator. Old free-text topic aliases are still accepted (for example "role reversal" or "support and resistance"). `briefing_delivered` accepts a boolean or the strings `"true"`/`"false"`, because output variables are String or Enum only ([variables](https://docs.sarvam.ai/voice-agents/build/variables-personalization)).
5. Linking:
   - **Phone calls** (`user_phone_number` present) are never linked.
   - **Browser calls** link only if the payload field named in `sarita_calls.ENABLED_WEB_REFERENCE_FIELDS` hashes to a reference recorded at issuance, and only for an opted-in learner. Then `save_conversation_summary` runs, and the store re-checks opt-in.
   - `ENABLED_WEB_REFERENCE_FIELDS` is **empty by default**. The candidates are `reference_id` and `interaction_id` (`CANDIDATE_WEB_REFERENCE_FIELDS`).

Nothing raw is kept: no transcript, recording URL, phone number or raw interaction ID.

### Why browser linking stays off (documentation findings)

- The webhook is documented only for inbound calls and campaigns. It is attached through the deployment's `webhook_config`, and saved webhooks are chosen "in campaigns and inbound lines" ([saved webhooks](https://docs.sarvam.ai/voice-agents/settings/webhooks), [inbounds](https://docs.sarvam.ai/voice-agents/deploy/inbounds)). **Whether it fires for Web SDK sessions is not stated.** The SDK sends no deployment ID.
- The documented payload fields are: `app_id`, `app_version`, `deployment_id`, `interaction_id`, `user_phone_number`, `agent_phone_number`, `duration`, `final_agent_variables`, `output_agent_variables`, `start_datetime`, `end_datetime`, `interaction_transcript` and `metadata` (static per webhook configuration).
  - **`reference_id` and `user_identifier` are not in the payload.**
  - The SDK learns `interaction_id` only from the WebSocket start acknowledgement (`handleInteractionStartAcknowledgement`), so the browser has it but the server does not. Whether it equals the signed-URL `reference_id` is unconfirmed.
- To confirm, the owner makes one browser call with the saved webhook attached, then shares a **redacted** delivery or the Call Logs entry. If `interaction_id` equals the issued `reference_id`, set `ENABLED_WEB_REFERENCE_FIELDS = ("interaction_id",)` and add a test using that captured shape.
- If no webhook arrives for web sessions, the alternatives are the agent's on-end hook or the Analytics interactions API. Both need a separate review.

## Outbound calling (adapter only)

`initiate_verified_outbound` in `backend/sarita_calls.py` is unchanged and not exposed. Before any public use it needs:

- verified ownership of the number
- explicit consent for each call
- durable idempotency
- abuse and cost limits

Its result webhook is unsigned ([instant outbound](https://docs.sarvam.ai/api-reference/instant-outbound/create)).

## Provider documentation consulted

- [Web SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web)
- [Webhook payload](https://docs.sarvam.ai/api-reference/deployments/webhooks/webhook-payload)
- [Saved webhooks](https://docs.sarvam.ai/voice-agents/settings/webhooks)
- [Inbounds](https://docs.sarvam.ai/voice-agents/deploy/inbounds)
- [Conversation settings (max call length)](https://docs.sarvam.ai/voice-agents/build/conversation-settings)
- [Variables](https://docs.sarvam.ai/voice-agents/build/variables-personalization)
- [Voice and language](https://docs.sarvam.ai/voice-agents/build/voice-language)
- [Versioning](https://docs.sarvam.ai/voice-agents/build/agent/versioning)
- [API key](https://docs.sarvam.ai/voice-agents/settings/api-key)
- [Phone numbers](https://docs.sarvam.ai/voice-agents/deploy/telephony/manage-numbers)
- [Pricing and limits](https://docs.sarvam.ai/voice-agents/pricing)
- [llms.txt index](https://docs.sarvam.ai/llms.txt)
