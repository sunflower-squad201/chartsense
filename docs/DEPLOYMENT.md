# Deploy ChartSense as one HTTPS origin

The repository-root Dockerfile builds the React application in a Node stage, then
copies only its production build into the FastAPI/Python runtime image. The
production process is `uvicorn backend.static_frontend:app`. Existing API routes
are registered before the root static-files mount, so the browser and API have
the **same origin**. The development Vite proxy is not required in production.
The Dockerfile deliberately does not run database migrations automatically.

The build uses Node 22.16 (matching local development and the installed
Vite/Supabase package engine declarations) and Python 3.12 (within the declared
supported versions of our Python dependencies). The development environment's
Python version was 3.9.6; the Docker/Linux build must still be verified on the
chosen host.

## Configuration

Enter values only in the host's private environment configuration, not a public
GitHub commit or a screenshot. For a Docker build use the public build arguments:

| Build argument | Value |
|---|---|
| `VITE_SUPABASE_URL` | Public Supabase project URL, e.g. `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase **publishable** key starting with `sb_publishable_`; never a service-role or secret key |
| `VITE_SARITA_PHONE` | Optional dialable public dedicated agent number, including country code |

The build-time public Auth values are embedded in the frontend. Rebuild the
frontend if they change. An empty Auth configuration hides account controls
and leaves guest learning available. Leave the API base URL empty; the Dockerfile
does this for same-origin requests.

Set the following **runtime-only** environment values in the hosting dashboard
(or an ignored local env file for container testing):

| Runtime variable | Purpose |
|---|---|
| `DATABASE_URL` | Private PostgreSQL credential; TLS required. Apply the checked-in migration first. Use a restricted application role before public account access. |
| `SUPABASE_URL` | Same project as the frontend |
| `SUPABASE_PUBLISHABLE_KEY` | Same public project key as the frontend; backend verifies access tokens with Supabase Auth |
| `SARVAM_API_KEY` | Private server-side speech/translation/chat credential |
| `SARITA_VOICE` | Optional instructor narration voice identifier |
| `SARITA_AGENT_ID` | Existing Sarita agent ID (required for signed webhook verification) |
| `SARITA_DEPLOYMENT_ID` | Optional inbound deployment ID; required for signed webhook handling |
| `SARITA_WEBHOOK_SECRET` | Optional saved webhook signing secret, including the full prefix |
| `PORT` | Provided by host if applicable; defaults to 8000 |

Do not pass DB passwords or provider secrets as Docker build ARGs. The Docker
build context excludes local env files, secret files, caches, installed
dependencies and repository metadata. No outbound call API or browser voice
session is advertised/enabled yet; see [Sarita integration](SARITA_INTEGRATION.md).
Keep `CHARTSENSE_REAL_DATA` unset for the default licensed-data-independent
synthetic demo.

## Verify locally first

For a single-origin test without Docker, build the frontend in the frontend
directory using the ignored frontend env file if desired, then launch the static
entry point from the repository root:

```sh
(cd frontend && npm ci && npm run build)
.venv/bin/python -m uvicorn backend.static_frontend:app --host 127.0.0.1 --port 8000
```

Visit `http://127.0.0.1:8000/`. In another terminal:

```sh
curl -f http://127.0.0.1:8000/health
curl -f http://127.0.0.1:8000/api/languages
curl -f http://127.0.0.1:8000/api/me
curl -f http://127.0.0.1:8000/api/sarita/capabilities
```

The health response demonstrates that the server is reachable, not that live
Supabase/Sarvam credentials work. The unauthenticated identity response should
be `null`. Account data endpoints must reject unauthenticated requests.

For a local Docker installation, build with public values only and pass private
values at runtime:

```sh
docker build -t chartsense:demo \
  --build-arg VITE_SUPABASE_URL="$SUPABASE_URL" \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY="$SUPABASE_PUBLISHABLE_KEY" \
  --build-arg VITE_SARITA_PHONE="$VITE_SARITA_PHONE" .
docker run --rm --env-file .env -p 8000:8000 chartsense:demo
```

Shell variables for the build command must first be set to the actual public
values; an ignored frontend .env is intentionally not copied into the build.
Do not export or print private configuration for the build command.

## Public host

Use a Docker-capable HTTPS web-service host with the repository root and the
development/submission branch. For example, on [Render](https://render.com/docs/docker):

1. Create a Web Service from the GitHub repository and select the branch that
   contains this Dockerfile. Choose Docker as the runtime and leave the
   Dockerfile path as `./Dockerfile`.
2. Review the available instance plans and pricing, limits and cold starts
   before creating a service. Do not assume a particular plan is free or suitable.
3. Add public build arguments and private runtime configuration as above.
   Render translates service environment values to build arguments and runtime
   variables; our Dockerfile references only the three public build arguments.
   For another host, confirm its build-arg mechanism separately.
4. Do not override the Docker start command. The process listens on
   `0.0.0.0:$PORT`, and the host must terminate public TLS. Set health check
   path to `/health`.
5. Deploy and keep the generated HTTPS origin, such as
   `https://<service-name>.onrender.com`. Use the actual generated origin rather
   than this placeholder in the next steps.

Deploying can incur provider/hosting charges. Before public traffic, configure
server/proxy rate and spending limits for live AI chat, translation and speech
services, and provider call limits for the published inbound phone number.
Disable optional capabilities whose credentials or abuse controls are not ready.
Publish the sign-in/privacy terms appropriate for the demo: account progress is
optional and guest learning does not upload local history. Use a least-privilege
runtime database credential rather than exposing the migration-owner role.

## Native email sign-in (default)

Enable the Supabase email provider, keep the app URL in the Auth redirect allowlist, and configure custom SMTP for verification and password-reset emails to public users. Default Supabase test mail is restricted to project team addresses. No Google Cloud project is required for this flow.

## Google sign-in (optional)

Only set the public build argument `VITE_SUPABASE_GOOGLE_ENABLED=true` when the Google provider is configured.

The browser uses Supabase Auth's PKCE flow and returns to the application's
current origin and path. Configure **both** sets of redirects:

- Google Cloud OAuth client (Web application): add the actual public app origin
  to Authorized JavaScript origins. Under Authorized redirect URIs enter the
  Supabase project's callback URL shown in its Google provider configuration
  (usually `https://<project-ref>.supabase.co/auth/v1/callback`), not the
  ChartSense root. Enter the Google client ID/secret only in Supabase's Google
  provider settings.
- Supabase Auth URL Configuration: set Site URL to the actual HTTPS app origin
  and allow its exact root redirect URL (including the trailing slash). Use the
  exact local development URL only while developing. Do not use an unrestricted
  wildcard in production. Enable the Google provider and configure its required
  consent/testing settings.

See the official [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
and [redirect URL instructions](https://supabase.com/docs/guides/auth/redirect-urls).

## Sarita webhook destination

Once the host is online and the inbound deployment is configured, the callback
URL is:

```text
https://<actual-app-host>/api/webhooks/sarvam/call-ended
```

Create a **saved webhook** in the Sarvam dashboard, copy its signing secret
privately into the host environment, and select the saved webhook for Sarita's
inbound deployment. Set that deployment's actual ID. Do not use the unsigned
one-off URL option. Verify a consented test call delivers a signed event with a
successful acknowledgment, while unsigned requests fail. Never publish a secret
or raw payload. This milestone deliberately does not persist/link guest call
results or transcripts to accounts.

## Submission verification checklist

- [ ] Container builds on chosen host and boots; `/health` returns 200.
- [ ] Public HTTPS root and frontend JavaScript/assets load.
- [ ] New guest can complete the beginner experience without an account.
- [ ] There are no placeholder prices represented as live or real data.
- [ ] One permitted live instructor request, translation and narration work.
- [ ] Native email sign-in works (and Google returns to the same root if enabled) and the learner can
  explicitly save and restore completed lesson flags; test with two accounts
  to ensure progress is isolated.
- [ ] Phone entry works only when the dedicated Sarita number is configured.
      If configuring callbacks, verify signed inbound test delivery.
- [ ] No keys, bearer tokens, credentials or call transcripts appear in the
  frontend build, URL, public repository, logs or error messages.
- [ ] Rate limits, privacy disclosure, provider budget and database permissions
  are appropriate before sharing a public URL.

This setup packages the demo; it is not evidence of a deployed service.
The public host URL, publishable project key, email Auth and SMTP configuration (Google OAuth only if enabled), restricted runtime credential, and Sarvam call/webhook
deployment details are still needed to fully verify the public experience.
