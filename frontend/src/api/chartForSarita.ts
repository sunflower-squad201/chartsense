import type { Drawing } from '../chart/CandleChart';
import type { MarketCandle } from './marketApi';

export interface View { from: number; to: number }
const LIMIT = 60;

/**
 * What Sarita is shown: the candles on screen, widened to cover every line and zone the learner drew,
 * so she can answer "is my zone in a sensible place?". The backend takes 60 rows, so a longer
 * stretch is grouped, keeping each group's true open, high, low and close.
 */
export function candlesForSarita(candles: MarketCandle[], step: number, view: View | null, drawings: Drawing[]) {
  if (!candles.length) return { rows: [], perRow: 1 };
  const last = candles.length - 1, t0 = candles[0].timestamp;
  const clamp = (i: number) => Math.max(0, Math.min(last, i));
  let from = clamp(Math.floor(view?.from ?? last - LIMIT + 1)), to = clamp(Math.ceil(view?.to ?? last));
  for (const d of drawings) if (d.type !== 'horizontal_line') {
    const at = [d.a.time, d.b.time].map((t) => clamp(Math.round((t - t0) / step)));
    from = Math.min(from, ...at); to = Math.max(to, ...at);
  }
  const seen = candles.slice(from, to + 1), perRow = Math.ceil(seen.length / LIMIT);
  const rows = Array.from({ length: Math.ceil(seen.length / perRow) }, (_, i) => {
    const g = seen.slice(i * perRow, (i + 1) * perRow);
    return { day: from + i * perRow + 1, open: g[0].open, high: Math.max(...g.map((c) => c.high)), low: Math.min(...g.map((c) => c.low)), close: g[g.length - 1].close };
  });
  return { rows, perRow };
}
