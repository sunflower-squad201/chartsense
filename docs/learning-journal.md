# Learning journal

## Phase A · Environment

- The parent directory is a workspace. `chartsense/` is the Git checkout. Inspection found a clean `main` tracking `origin/main`, with one initial commit and two tracked files, `README.md` and `.gitignore`.
- Apple Python 3.9.6 and pip 21.2.4 were available for an isolated backend experiment. The global interpreter did not have `sarvamai` installed. Node.js 22.16.0 and npm 10.9.2 were available for future frontend work. Git 2.39.5 manages source history, and `gh` can inspect GitHub repository metadata. `uv` was absent. This milestone can use Python's built-in `venv` and pip.

## Phase B · Repository safeguards

- Extended the existing Git ignore rules and added a shareable environment template. Separated frontend, backend, and documentation responsibilities.
- `git check-ignore` matched root and nested environment files, the virtual environment, samples for credentials and restricted data, and frontend dependencies. The template check exited `1`, meaning `.env.example` is shareable. `git ls-files -ci --exclude-standard` returned no tracked ignored paths.
- `gh repo view` could not connect to GitHub from the shell. The GitHub connector verified that `sunflower-squad201/chartsense` is public.
- License choice is pending verification of the hackathon requirements.

## Phase C · SDK and dependency setup

- The initial pip install found no candidates through its configured package index. Installation from official PyPI into `.venv` succeeded. `pip check` reported no broken requirements, and the dependency set is pinned in `backend/requirements.txt`.
- Reviewed Sarvam's current quickstart, Agent Skills, 105B and Prism model pages, and `llms.txt`, plus the installed `chat` skill. The skill includes a legacy method in some examples. Current docs and SDK introspection confirmed `sarvamai` 0.1.52 supports `chat.completions_v2` and its raw-response variant. Chose V2 and the `sarvam-105b` model for generated teaching text. Prism provides typed decision probabilities.

## Phase D · Standalone experiment

- Ran offline checks using the installed SDK and an in-memory HTTP transport. Verified the V2 URL, authentication header with a test value, ordered message roles, output limit, and explicit JSON `null` for `reasoning_effort`. The script handled a fixture answer, empty choices, blank content, an HTTP 403, an HTTP 429, a network failure, and missing local credentials. These checks used zero live requests.
- Running the script directly exited `2` because `SARVAM_API_KEY` was unavailable. No live response was received. Next checkpoint is one live call with a locally provisioned key and a nonempty answer.
- Retried the direct command after local setup was reported. It again exited `2` before contacting Sarvam. A path-only diagnostic found no `.env` at the repository root, workspace root, or in `backend/`, and no credential in the process environment. The experiment reads `.env` from the repository root regardless of the shell's working directory.
- An authenticated call returned HTTP 200, one choice, `finish_reason=length`, 568 total tokens, and empty visible content at the 500-token completion limit. Increased the limit to 2,000 and added the optional reasoning-token count to the diagnostic output. An HTTP 200 alone does not satisfy the experiment gate.
- The retry returned HTTP 200 from `sarvam-105b`, one choice, `finish_reason=stop`, 1,086 total tokens, and 953 reasoning tokens. The visible answer explained the open and close of a fictional bullish candlestick. The command exited `0`, satisfying the live gate. Reasoning tokens were reported even though the script passed `reasoning_effort=None`.
- A working copy of `.env.example` briefly contained a key. Checked the index and reachable local template history for nonempty values, then moved the value to the ignored `.env` and restored the tracked placeholder. The checks found no key in those template revisions.

## Phase E · Local application API

- After the successful standalone call, added FastAPI 0.128.8 and Uvicorn 0.39.0 using the existing environment as constraints. The resulting requirements match the installed versions and `pip check` passed.
- `GET /health` reports process health independently of Sarvam. `POST /instructor` trims and validates a typed message, calls the server-side adapter, and returns a typed reply. The 2,000-character request limit and 2,000-token completion cap bound a single call. The adapter uses a timeout and zero automatic retries and translates provider failures into stable application errors.
- The first offline test run found that the SDK wraps malformed JSON from a successful HTTP response in `ApiError` with the original 2xx status. Classified that case as an unreadable provider payload. The final suite passed all eight tests using an in-memory transport and no paid calls.
- The restricted shell blocked the initial loopback bind. Retried with loopback access and started Uvicorn on a temporary port. Confirmed `/health` returned 200 with `{"status":"ok"}`, `/openapi.json` listed the instructor route, and a blank instructor request returned 422. Verified the successful instructor path through the offline route and SDK test. Stopped the temporary process after checking it.
