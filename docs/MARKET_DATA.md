# Market data

| Data | Status |
| --- | --- |
| Lessons and DEMO/USD | Made up. Always labelled. |
| Bitcoin, gold and euro/dollar from Kraken | Real, closed candles only. Off by default. |
| Indian shares | Not connected. Needs a licensed source. |

## Real instruments

Add `CHARTSENSE_REAL_DATA=kraken` to the root `.env` and restart FastAPI. No key is needed. Gold comes from PAXG, a token backed by one ounce of gold. It follows gold closely but can differ, and the app says so. Kraken sends the latest 720 closed candles for each timeframe: about two years of days, or about a week of 15-minute candles. The backend keeps each answer for 15 minutes.

**Before showing this publicly:** get Kraken's permission for display in another app. The [learning journal](learning-journal.md) has the terms and links.

`ccxt` is not used, because one exchange needs one small request. Bring it in when a second exchange is needed: replace `load` in `backend/kraken_market.py` and keep the same `CandleSeries` output.

## Indian shares

SEBI set one rule for education from 1 July 2026: share price data must be at least 30 days old, both when shared and when used. Any future Indian source must drop newer candles **in the backend**, and needs a data licence as well. Ask someone qualified before launch; this note is not legal advice.
