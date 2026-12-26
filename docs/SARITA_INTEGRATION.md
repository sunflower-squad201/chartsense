# Sarita voice integration

Sarita is the existing Sarvam Voice Agent, not a second assistant. The ChartSense
instructor still handles text/chart context and its existing speech APIs. The
telephone agent has a separate workspace API key from the conversational models.

## Inbound call + signed webhook (implemented and fixture-tested)

Configure the dedicated public HTTPS FastAPI deployment route
`/api/webhooks/sarvam/call-ended` as a **saved webhook** in the Sarvam dashboard.
Select that saved webhook in Sarita's inbound deployment settings. A one-off URL
does not provide the documented authentication. The localhost backend cannot
receive Sarvam deliveries.

Set these backend-only environment values locally or on the deployment (never
commit actual keys):

- `SARITA_AGENT_ID` — the existing agent ID from the Sarvam dashboard.
- `SARITA_DEPLOYMENT_ID` — copy the inbound deployment ID.
- `SARITA_WEBHOOK_SECRET` — the full signing secret shown once on creating the
  saved webhook (including its prefix). Do not reuse an instructor API key.

The route checks Sarvam's signature against the original request bytes and the
timestamp, with a five-minute freshness window. It checks the expected agent
and inbound deployment IDs and limits body size. It acknowledges a valid event
without exposing provider details. Invalid, stale, oversized or unrelated
deliveries fail closed. Recent hashed interaction IDs deduplicate retried
events in this process only; no raw provider interaction ID, phone number,
transcript, recording URL, free-text call summary or call history is written.
There is no durable processing or learner linkage in this milestone.

The parser can project Boolean `briefing_delivered` and known lesson IDs from
`topics_discussed` in the output/final variables if they use the exact names and
controlled values. Confirm the actual output variable keys with a redacted
example before relying on this projection. No account is ever matched by phone
number. Guest calls are not attached to learner profiles. A future ownership-
verified correlation flow and consented cloud storage need separate migrations,
authorization and retention controls.

`GET /api/sarita/capabilities` returns `inbound_webhook` (true only with a
deployment ID and signing secret), `outbound_call` (false), and
`browser_voice` (false). This describes local configuration and enabled
interfaces, not a live provider health probe.

## Instant outbound call (adapter only; no public UI or dispatch route)

Official API: POST to the workspace-scoped instant outbound route at
`apps.sarvam.ai` with the workspace X-API-Key. The adapter uses a fixed
provider origin, one attempt, and never retries automatically after a failure
that might already have dialed. It does not expose the workspace key or provider
response body. Configuration:

- `SARITA_ORG_ID`, `SARITA_WORKSPACE_ID`
- `SARITA_AGENT_ID`, `SARITA_APP_VERSION` (committed version)
- `SARITA_CONNECTION_ID`, `SARITA_AGENT_PHONE` (E.164)
- `SARITA_VOICE_AGENTS_API_KEY` (backend only)

Before wiring a public button, verify the recipient owns the number, require
explicit per-call consent, and enforce durable request idempotency, abuse/cost
limits, and authorization. The instant-outbound API schema documents a webhook
URL and metadata; it does not document a signed saved webhook ID as an option.
Do not trust an unsigned callback to change learner records. Confirm supported
signed dispatch results with Sarvam, or use authenticated analytics polling
scoped to a confirmed attempt. No live calls were placed in tests.

## In-app conversation (pending official embed or SDK configuration)

The current official Web SDK is `@sarvam/voice-agents-sdk/browser` (typed
ConversationAgent and BrowserAudioInterface). Alternatively, Sarvam offers a
developer-dashboard Embed widget under Deploy with Code. Obtain the generated
embed snippet for Sarita and verify it contains no private workspace credential
before adding it. If the SDK is used instead, obtain the agent/org/workspace
configuration and documented signed-session URL endpoint, verify entitlement,
and set up a backend proxy with authentication, cost/rate controls and fixed
agent config. A private workspace API key must never go to the browser. A plain
outbound call API is not an in-app audio stream.

## Provider documentation consulted

- [Saved webhooks](https://docs.sarvam.ai/voice-agents/settings/webhooks)
- [Inbound call webhook payload and verification](https://docs.sarvam.ai/api-reference/deployments/webhooks/webhook-payload)
- [Instant outbound request](https://docs.sarvam.ai/api-reference/instant-outbound/create)
- [Instant outbound result](https://docs.sarvam.ai/api-reference/instant-outbound/webhook-payload)
- [Web SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web)
- [Deploy with code / embed](https://docs.sarvam.ai/voice-agents/deploy/deploy-with-code)
