import type { Candle, Stance } from '../api/types';

export const NEAR = 1.6;
export const fmt = (n: number) => n.toFixed(1);

/** Days where price came up (or down) to `price`, stopped and turned. Grouped so one visit counts once. */
export function turnsNear(candles: Candle[], price: number, near = NEAR): number[] {
  const hits: number[] = [];
  const span = 4;
  for (let i = span; i < candles.length - span; i++) {
    const around = candles.slice(i - span, i + span + 1);
    const top = candles[i].high === Math.max(...around.map((c) => c.high));
    const bottom = candles[i].low === Math.min(...around.map((c) => c.low));
    const hit = (top && Math.abs(candles[i].high - price) <= near) || (bottom && Math.abs(candles[i].low - price) <= near);
    if (hit && (hits.length === 0 || i - hits[hits.length - 1] > span)) hits.push(i);
  }
  return hits;
}

export const daysThrough = (candles: Candle[], price: number) =>
  candles.filter((c) => Math.min(c.open, c.close) < price && Math.max(c.open, c.close) > price).length;

/** Plain words for what happened, set against what the learner predicted. */
export function describeEnding(history: Candle[], future: Candle[], price: number, stance: Stance) {
  const last = future[future.length - 1].close;
  const above = history[history.length - 1].close >= price;
  if (!future.some((c) => c.low <= price && c.high >= price)) return `Price never reached your line. It ended ${fmt(Math.abs(last - price))} ${last >= price ? 'above' : 'below'} it.`;
  const turned = last >= price === above;
  const what = turned
    ? `price touched your line and ${above ? 'bounced up' : 'turned back down'}, ending ${fmt(Math.abs(last - price))} ${above ? 'above' : 'below'} it.`
    : `price ${above ? 'fell' : 'broke'} through your line, ending ${fmt(Math.abs(last - price))} ${above ? 'below' : 'above'} it.`;
  if (stance === 'unsure') return `You were not sure. This time ${what}`;
  return `${(stance === 'holds') === turned ? 'It did what you predicted' : 'It did the opposite of what you predicted'}: ${what}`;
}
