# Market workspace architecture

The market slice connects the checked-in [`DEMO/USD` fixture](../backend/fixtures/synthetic_15m.json), the FastAPI candles route, the TypeScript market client, and a timestamp-based Lightweight Charts view. The fixture contains 96 fictional candles generated from a fixed anchor path and seeded noise. It has no provider, real instrument history, or volume measurements. Its source label identifies fixture version 1.

The backend checks the fixture with Pydantic and caches the validated immutable series for the process lifetime. The endpoint takes a bounded slice rather than reading arbitrary paths. The browser checks the returned JSON shape and passes each candle's Unix-seconds timestamp as the chart's time. React owns price annotations as `{id, type, price}` and draws them through the library's price-line API. The chart instance owns its viewport and crosshair. The workspace discards local annotations when it closes.

Vite's development proxy keeps browser requests on the frontend origin while forwarding the market path to local FastAPI. The default setup therefore does not need cross-origin browser access. CORS controls which browser origins can read responses. It does not grant authentication or data rights.

The imported lesson uses a separate day-index mock and browser speech features. Its deterministic lesson responses are visibly labeled as scripted. No lesson state or bundled lesson outcomes are suitable for a server-authoritative real-market replay. A future replay API must send only revealed candles, and any higher-timeframe view must be built from that visible subset. Provider permissions, historical datasets, actual session-backed voice, and validated instructor actions remain separate work.

Development tracking logs app entry, market selection, chart load or failure, and annotation creation or deletion. The backend separately logs market request outcome and duration. These records omit raw candle values, annotation prices, voice, and learner text. There is no analytics vendor dependency.

## Trace one candle

1. Open [`synthetic_15m.json`](../backend/fixtures/synthetic_15m.json) and find timestamp `1735775100`.
2. Request `limit=1` in the [market API docs](API_CONTRACTS.md). Compare its OHLC fields to the fixture.
3. Open the frontend and its browser DevTools **Network** panel, then click **Open market workspace**. Filter for `candles` and inspect the response. The initial chart readout selects the last candle.
4. Check that `Jan 1, 23:45 UTC` shows open `111.49`, high `112.87`, low `111.08`, and close `112.40`. Add a line at `108`, then remove it from **Price levels**.
