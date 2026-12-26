import fixture from '../../../backend/fixtures/synthetic_15m.json';
import { MARKET_TIMEFRAMES, type MarketCandle, type MarketSeries, type MarketTimeframe } from './marketApi';

/** The single-file preview has no backend, so it carries the made-up prices and builds longer candles itself. */
export function previewCandles(timeframe: MarketTimeframe): MarketSeries {
  const { seconds, limit } = MARKET_TIMEFRAMES.find((t) => t.id === timeframe)!;
  const out: MarketCandle[] = [];
  for (const c of fixture.candles as MarketCandle[]) {
    const timestamp = c.timestamp - (c.timestamp % seconds), last = out[out.length - 1];
    if (last?.timestamp === timestamp) { last.high = Math.max(last.high, c.high); last.low = Math.min(last.low, c.low); last.close = c.close; } else out.push({ ...c, timestamp });
  }
  return { metadata: { ...(fixture.metadata as MarketSeries['metadata']), timeframe }, candles: out.slice(-limit) };
}
