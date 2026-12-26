import type { MarketCandle } from '../api/marketApi';
import type { ChartPoint } from './CandleChart';
import { roundPrice } from './price';

/**
 * A trade plan: where to get in, where to admit being wrong, and where to take the gain.
 * `a` is the moment and price of getting in. `b` only sets how wide it is drawn.
 */
export interface Plan { a: ChartPoint; b: ChartPoint; stop: number; target: number }

/** A stop below the entry means the plan is for a rise. Above it, for a fall. */
export const forRise = (p: Plan) => p.stop < p.a.price;

export function measure(p: Plan) {
  const risk = Math.abs(p.a.price - p.stop), gain = Math.abs(p.target - p.a.price);
  return { risk, gain, riskPct: (risk / p.a.price) * 100, gainPct: (gain / p.a.price) * 100, ratio: gain / risk };
}
/** "1 : 2", or "1 : 1.5". */
export const showRatio = (ratio: number) => `1 : ${Number(ratio.toFixed(ratio < 10 ? 1 : 0))}`;

/** Why a plan makes no sense, or nothing if it does. */
export function problem(p: Plan): string | undefined {
  if (![p.a.price, p.stop, p.target].every((x) => Number.isFinite(x) && x > 0)) return 'Each price has to be a number above zero.';
  if (p.stop === p.a.price) return 'The stop loss has to be away from your entry.';
  if (forRise(p) && p.target <= p.a.price) return 'With the stop loss below, the target has to be above your entry.';
  if (!forRise(p) && p.target >= p.a.price) return 'With the stop loss above, the target has to be below your entry.';
}

/** From an entry and a stop: aim for twice the risk, which the learner can then change. */
export function draftPlan(a: ChartPoint, stop: number, width: number): Plan {
  return { a, b: { time: a.time + width, price: a.price }, stop: roundPrice(stop), target: roundPrice(a.price + 2 * (a.price - stop)) };
}

/** The same distances, looking the other way. */
export const flip = (p: Plan): Plan => ({ ...p, stop: roundPrice(2 * p.a.price - p.stop), target: roundPrice(2 * p.a.price - p.target) });

/** Drag one part. A part stops just short of the entry instead of crossing it, so the plan never turns inside out. */
export function pull(was: Plan, part: 'body' | 'a' | 'b' | 'stop' | 'target', time: number, price: number, least: number): Plan {
  const by = (x: number) => roundPrice(x + price), sign = forRise(was) ? 1 : -1;
  const under = (x: number) => (sign > 0 ? Math.min(x, was.a.price - least) : Math.max(x, was.a.price + least));
  const over = (x: number) => (sign > 0 ? Math.max(x, was.a.price + least) : Math.min(x, was.a.price - least));
  if (part === 'body') return { a: { time: was.a.time + time, price: by(was.a.price) }, b: { time: was.b.time + time, price: by(was.b.price) }, stop: by(was.stop), target: by(was.target) };
  if (part === 'b') return { ...was, b: { ...was.b, time: Math.max(was.a.time + 1, was.b.time + time) } };
  if (part === 'stop') return { ...was, stop: roundPrice(under(by(was.stop))) };
  if (part === 'target') return { ...was, target: roundPrice(over(by(was.target))) };
  const [lo, hi] = [Math.min(was.stop, was.target) + least, Math.max(was.stop, was.target) - least];
  const entry = roundPrice(Math.max(lo, Math.min(hi, by(was.a.price))));
  return { ...was, a: { ...was.a, price: entry }, b: { ...was.b, price: entry } };
}

export type Outcome = 'waiting' | 'open' | 'stop' | 'target' | 'unclear';
/**
 * What the candles on screen did to the plan. It is made at the end of its own candle, so only later
 * candles count. One candle says how far price went, not in what order, so if it touched both sides
 * the honest answer is "unclear": smaller candles may tell.
 */
export function outcome(p: Plan, candles: MarketCandle[], step: number): Outcome {
  const has = (c: MarketCandle, price: number) => c.low <= price && price <= c.high;
  const past = (c: MarketCandle, price: number, up: boolean) => (up ? c.high >= price : c.low <= price);
  const rise = forRise(p), start = candles.findIndex((c) => c.timestamp + step > p.a.time);
  if (start < 0) return 'waiting';
  let inside = has(candles[start], p.a.price);
  for (const c of candles.slice(start + 1)) {
    const entering = !inside;
    if (entering && !has(c, p.a.price)) continue;
    inside = true;
    const stopped = past(c, p.stop, !rise), reached = past(c, p.target, rise);
    if ((stopped && reached) || (entering && (stopped || reached))) return 'unclear';
    if (stopped) return 'stop';
    if (reached) return 'target';
  }
  return inside ? 'open' : 'waiting';
}
export const OUTCOMES: Record<Outcome, string> = {
  waiting: 'Price has not come to your entry yet.',
  open: 'Still open. Price has reached neither side yet.',
  stop: 'Price came to your entry, then reached your stop loss. The loss stayed close to what you chose.',
  target: 'Price came to your entry, then reached your target.',
  unclear: 'One candle touched more than one of your prices, so it cannot say which came first. Try a smaller timeframe.',
};
