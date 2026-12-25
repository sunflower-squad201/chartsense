# Milestone 01 setup

Run the commands in this guide from the `chartsense` repository root. `git rev-parse --show-toplevel` prints that path.

## Public repository and credentials

| Location | Purpose |
| --- | --- |
| Public repository | Share source code, documentation, and placeholder configuration with reviewers. Anyone can read and clone published commits. |
| Local `.env` | Optional machine-local file for development settings. `.env.example` lists the variable name with an empty value. |
| Deployment secrets | A hosting platform's secret store injects `SARVAM_API_KEY` into the backend process at runtime. Keep the key server-side. |
| Git history | Earlier commits retain their contents after later edits or deletions. If a key is ever committed, revoke or rotate it promptly and coordinate history cleanup. |

Store credentials, restricted datasets, private research, and learner information outside the checkout. The ignore rules provide an extra guard for conventional local paths. A Git ignore rule only affects untracked files. Review `git status --short` and `git diff --cached` before committing.

`git check-ignore` reports matching rules without creating files. The first command should print a rule for each path. The second should exit `1` because the placeholder is intentionally shareable. `git ls-files -ci --exclude-standard` should print nothing.

```sh
git check-ignore -v -- .env .env.local backend/.env .venv/pyvenv.cfg secrets/key.txt datasets/private.csv research/notes.md learner-data/profile.json frontend/node_modules/example
git check-ignore -q -- .env.example
git ls-files -ci --exclude-standard
```

## Isolated Python environment

`venv` creates an isolated interpreter and package directory. Use that interpreter's pip so you install into the project environment. The requirements file pins the package versions observed on Python 3.9.6 on macOS arm64. `pip check` detects incompatible or missing dependencies.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --index-url https://pypi.org/simple -r backend/requirements.txt
.venv/bin/python -m pip check
.venv/bin/python -m pip show sarvamai
```

Sarvam's Agent Skills give coding assistants guidance on SDK conventions and common response pitfalls. Codex has the `chat` skill available in this session. The Python SDK is the runtime dependency that builds authenticated requests and parses replies. The current quickstart and installed SDK confirm the V2 method. Sarvam's `llms.txt` is the documentation index. `sarvam-prism` serves typed decision probabilities and is outside this text-generation experiment.

- [Quickstart](https://docs.sarvam.ai/api/getting-started/quickstart)
- [Agent Skills](https://docs.sarvam.ai/api/developer-tools/agent-skills)
- [Sarvam-105B](https://docs.sarvam.ai/api/token-factory/models/sarvam-105b)
- [Sarvam Prism](https://docs.sarvam.ai/api/token-factory/models/sarvam-prism)
- [Documentation index](https://docs.sarvam.ai/llms.txt)

## Live experiment

If you use a local file, run `umask 077` in a subshell to restrict permissions for new files, then copy the placeholder with `cp -n` to preserve any existing `.env`.

```sh
(umask 077 && cp -n .env.example .env)
```

Open `.env` locally and add your Sarvam key after `SARVAM_API_KEY=`. Leave the value empty in `.env.example`, which is tracked. An existing process environment variable takes precedence. Run the experiment from the repository root. It makes one request if a key is available, sets a timeout, and caps the completion at 2,000 tokens to leave room for reasoning if the provider enables it.

```sh
.venv/bin/python backend/experiment.py
```

The official SDK sends the key as the `api-subscription-key` header to `POST https://api.sarvam.ai/v2/chat/completions`. The JSON body specifies `model: "sarvam-105b"` and the ordered `messages` list. The `system` message defines the instructor's role and educational scope. The `user` message supplies a fictional chart question. `reasoning_effort=None` sends JSON `null`. The model docs describe this as disabling reasoning, but the verified live response still reported reasoning tokens. `stream=False` requests one completed JSON response.

The SDK's `with_raw_response.completions_v2()` variant uses the same V2 operation as `client.chat.completions_v2()` and also exposes HTTP status. The script prints selected metadata from the wrapper and parsed data, covering the returned model, choice count, finish reason, total token usage, and reasoning-token count when available. It extracts the answer from `choices[0].message.content`. Diagnostics omit headers, provider error bodies, and reasoning traces.

| Outcome | What to look for |
| --- | --- |
| Success | HTTP success metadata, a nonempty answer, exit `0`. `finish_reason` of `length` indicates that the answer may be truncated. |
| Empty response | HTTP success metadata, zero choices or missing or blank answer text, exit `1`. |
| Missing credentials | Local error, exit `2`, before any request. |
| Authentication or access failure | HTTP `401` or `403`, exit `1`. |
| Rate limit or missing credits | HTTP `429` or `402`, exit `1`. |
| Timeout or network failure | Transport error, exit `1`. |

## Run the local backend

The live experiment returned a nonempty answer. The application now exposes its own HTTP API. ChartSense accepts a learner message and returns `{"reply":"…"}`. Sarvam's external API receives the model name, messages, and server credential and returns a completion object. The server-side adapter translates between these contracts. Send only fictional examples during this milestone.

Uvicorn imports `app` from `backend/app.py` and listens on loopback. Start it from the repository root.

```sh
.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

In another terminal, `curl -i` shows HTTP headers and the response body. The health check works without a key and makes no provider call. Open `http://127.0.0.1:8000/docs` to inspect both routes in the generated interactive API docs.

```sh
curl -i http://127.0.0.1:8000/health
```

The instructor accepts one JSON field called `message`, trims surrounding whitespace, and requires 1–2,000 characters. The following command makes one live Sarvam call through the backend.

```sh
curl -i http://127.0.0.1:8000/instructor \
  -H 'Content-Type: application/json' \
  -d '{"message":"Explain what a candlestick body represents using fictional prices."}'
```

| Application status | Meaning |
| --- | --- |
| `200` | Healthy process or usable instructor reply. |
| `422` | Invalid request body. The provider is never called for invalid input. |
| `502` | Upstream connection, credential rejection, provider failure, unreadable response, or empty answer. |
| `503` | Missing backend credential, provider credit issue, or provider rate limit. |
| `504` | The provider request timed out. |

Provider failures include a stable `detail.code` and a short message. Upstream headers and error bodies stay server-side.

Run tests with Python's built-in test runner. FastAPI's `TestClient` exercises the HTTP routes in-process. The real SDK talks to an in-memory HTTPX transport with a fake key, so no account or credits are required.

```sh
.venv/bin/python -m unittest discover -s backend/tests -v
```
