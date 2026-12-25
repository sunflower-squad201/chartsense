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

## Milestone 02 · Market data discovery

- The checkout started at Milestone 01 with a placeholder frontend. The first real-data experiment called the documented public Kraken Spot OHLC endpoint with `pair=XBTUSD` and `interval=15`. It returned HTTP 200, an empty API error list, 721 rows keyed by `XXBTZUSD`, and a `last` cursor matching the previous candle's opening time. The final row was the in-progress candle. No provider dataset was written to disk.
- Repeat the experiment from the repository root with `.venv/bin/python backend/kraken_experiment.py`. It uses the existing HTTPX dependency, takes no credential, and prints two rows. The endpoint caps recent history at 720 completed candles plus one in progress. Kraken also publishes a separate historical OHLCVT CSV archive whose records omit intervals with no trades. [OHLC endpoint](https://docs.kraken.com/api-reference/market-data/get-ohlc-data) · [Archive](https://support.kraken.com/articles/360047124832-downloadable-historical-ohlcvt-open-high-low-close-volume-trades-data)
- Technical access and usage rights are separate. Kraken's global terms call for prior permission for additional uses and third-party applications. Confirm the applicable terms and get written coverage for the ChartSense app, caching, public display, attribution and any future Sarvam transfer before relying on Kraken data for those uses. [Kraken global terms](https://www.kraken.com/legal/global-terms)
- Twelve Data documents XAU/USD and a `15min` time-series interval. Its commodity catalog lists individual access from Grow and business access from Venture. No gold request or account entitlement was verified. Confirm the exact symbol, date range, retention, display and third-party processing rights on the intended plan before integration. [Commodity catalog](https://twelvedata.com/exchanges/commodity?group=reference) · [Time series](https://twelvedata.com/docs/market-data/time-series) · [Terms](https://twelvedata.com/terms)

## Milestone 02 · Canonical candle model

- A candle's timestamp is the opening instant of its bucket, represented as a non-negative UTC Unix second. On the initial `15m` timeframe, timestamps must fall on multiples of 900 seconds from the Unix epoch. `00:00`, `00:15`, `00:45` is a valid sequence with an aligned gap. An off-grid timestamp is invalid. Gaps are preserved because validation cannot distinguish a legitimate session closure from a missing record without an instrument-specific calendar.
- OHLC and numeric volume use finite numbers. Adapters will explicitly translate their source representations before constructing canonical records. `volume` is a required key, with `null` for unavailable volume and `0` for reported zero. A numeric volume requires a volume unit in series metadata. Instrument, timeframe, quote currency, source and data kind are stored once per series.
- The candle validates required fields, numeric types and OHLC bounds. The series validates order, uniqueness and interval alignment, with no sorting, deduplication or gap filling. The frontend can map the canonical timestamp to Lightweight Charts' intraday `time` value in Unix seconds. [Lightweight Charts timestamp type](https://tradingview.github.io/lightweight-charts/docs/api/type-aliases/UTCTimestamp)
- Ran 12 synthetic model tests and the full 20-test backend suite, all passing without provider calls. Model validation errors provide a future instrumentation boundary. The model currently has no dependency on an analytics or market data provider.

## Milestone 02 · Frontend import and synthetic chart slice

- Imported the supplied React prototype with its existing lockfile, themes, scripted lesson, and mock and proposed HTTP adapters. Separated the canonical market client from the prototype's day-index lesson contract so the working lesson remains playable while the market view uses actual timestamps.
- Added a fixed 96-candle synthetic fixture, validated read-only FastAPI route, runtime-checked browser client, and chart workspace with horizontal annotations. Vite forwards the development request to FastAPI on the server side. Lightweight Charts attribution stays visible.
- Browser verification on a fresh backend showed the same last-candle OHLC values in the fixture, the proxied JSON, and the chart readout. Added and removed a line at `108`, inspected the previous candle, and reopened the scripted lesson. The first browser load logged a React effect-cleanup error. The page loaded after a refresh and the error did not recur during the verified interactions.
- In a fresh browser origin with the backend stopped, the chart displayed a 502 and a retry action. Restarted FastAPI and verified that the retry repopulated the chart. Market fetches bypass the browser cache, while FastAPI caches the validated fixture in memory. The frontend passed 17 tests and both build modes. The backend passed 24 tests.
- Market and annotation interactions use local development instrumentation. The API logs request duration and outcome. The public market fixture contains fictional prices only. Real market data and agent tools are pending provider permissions and later milestones.
