import type { Candle, Ohlc } from '../api/types';

/** SYNTHETIC OHLC. Drawn from hand-placed anchors plus seeded noise. No real instrument. */

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r2 = (n: number) => Math.round(n * 100) / 100;

type Anchor = [index: number, close: number];

export function fromAnchors(anchors: Anchor[], seed: number, noise = 1.1, cap?: { until: number; high: number; low: number }): Candle[] {
  const rnd = seeded(seed);
  const last = anchors[anchors.length - 1][0];
  const out: Candle[] = [];
  let prev = anchors[0][1];
  for (let i = 0; i <= last; i++) {
    const k = Math.max(1, anchors.findIndex(([x]) => x >= i));
    const [x0, y0] = anchors[k - 1], [x1, y1] = anchors[k];
    const onAnchor = anchors.some(([x]) => x === i);
    const base = y0 + ((y1 - y0) * (i - x0)) / (x1 - x0);
    let close = base + (onAnchor ? 0 : (rnd() - 0.5) * 2 * noise);
    const open = prev + (rnd() - 0.5) * noise * 0.4;
    let high = Math.max(open, close) + rnd() * noise * 0.9;
    let low = Math.min(open, close) - rnd() * noise * 0.9;
    if (cap && i < cap.until) {
      high = Math.min(high, cap.high); low = Math.max(low, cap.low);
      close = Math.min(Math.max(close, low), high);
    }
    out.push({ index: i, open: r2(Math.min(Math.max(open, low), high)), high: r2(high), low: r2(low), close: r2(close) });
    prev = close;
  }
  return out;
}

/** Role reversal: three stalls near 412, a break above, then a slide back towards it. */
const recent: Candle[] = (() => {
  const c = fromAnchors(
    [[0, 401], [5, 398.5], [13, 410.6], [21, 397.6], [29, 410.9], [37, 399.4], [45, 410.4], [49, 406.8], [53, 413.6], [58, 420.2], [61, 418.6], [66, 414.6]],
    41, 1.25, { until: 52, high: 411.2, low: 396.2 },
  );
  // The three stalls push up to slightly different highs: a level is an area, not an exact number.
  for (const [i, h] of [[13, 412.3], [29, 411.7], [45, 412.6]] as const) c[i].high = h;
  return c;
})();

/** 188 quieter days beforehand, so a weekly chart has something to show. */
const earlier = fromAnchors(
  [[0, 361], [25, 371], [48, 359.5], [80, 379], [105, 371.5], [135, 391], [160, 384], [177, 397], [187, 401]], 23, 1.5);
export const RECENT_FROM = earlier.length;

/** Splits a day into 32 fifteen-minute bars that add back up to exactly that day's open, high, low and close. */
function intradayOf(d: Candle): Ohlc[] {
  const rnd = seeded(9000 + d.index), n = 32, size = d.high - d.low;
  const first = 4 + Math.floor(rnd() * 9), second = 17 + Math.floor(rnd() * 10);
  const lowFirst = d.close >= d.open;
  const pts: Anchor[] = [[0, d.open], [first, lowFirst ? d.low : d.high], [second, lowFirst ? d.high : d.low], [n, d.close]];
  const path = Array.from({ length: n + 1 }, (_, i) => {
    const exact = pts.find(([x]) => x === i);
    if (exact) return exact[1];
    const k = pts.findIndex(([x]) => x > i), [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
    return r2(Math.min(d.high, Math.max(d.low, y0 + ((y1 - y0) * (i - x0)) / (x1 - x0) + (rnd() - 0.5) * size * 0.22)));
  });
  return Array.from({ length: n }, (_, i) => {
    const open = path[i], close = path[i + 1], tail = size * 0.05;
    return {
      open, close,
      high: r2(Math.min(d.high, Math.max(open, close) + rnd() * tail)),
      low: r2(Math.max(d.low, Math.min(open, close) - rnd() * tail)),
    };
  });
}
const finish = (days: Candle[], from: number): Candle[] =>
  days.map((c, i) => { const day = { ...c, index: from + i }; return { ...day, intraday: intradayOf(day) }; });

export const reversalHistory: Candle[] = finish([...earlier, ...recent], 0);

type Row = [open: number, high: number, low: number, close: number];
const toCandles = (rows: Row[], from = reversalHistory.length): Candle[] =>
  finish(rows.map(([open, high, low, close], i) => ({ index: i, open, high, low, close })), from);

// Both endings share their first four candles, so nothing visible at that point tells them apart.
const shared: Row[] = [
  [414.5, 415.1, 412.9, 413.3],
  [413.4, 414.2, 412.2, 412.8],
  [412.7, 413.3, 409.9, 412.7],
  [412.8, 414.3, 411.9, 413.5],
];
export const reversalEndings: Record<'held' | 'gaveWay', Candle[]> = {
  held: toCandles([...shared,
    [413.6, 415.6, 413.1, 415.2], [415.1, 416.0, 414.0, 414.5], [414.6, 417.3, 414.3, 416.9], [417.0, 418.8, 416.2, 418.3],
    [418.2, 418.9, 416.6, 417.1], [417.2, 420.0, 416.9, 419.6], [419.7, 421.9, 419.2, 421.3], [421.2, 422.2, 420.1, 420.7],
    [420.8, 423.4, 420.4, 422.9], [423.0, 424.6, 422.3, 424.0], [423.9, 425.4, 423.1, 424.8]]),
  gaveWay: toCandles([...shared,
    [413.4, 413.9, 411.6, 412.3], [412.2, 412.8, 409.6, 410.1], [410.0, 411.7, 409.0, 411.2], [411.3, 412.1, 408.6, 409.0],
    [408.9, 409.7, 406.2, 406.8], [406.9, 408.8, 406.0, 408.2], [408.1, 408.5, 404.4, 404.9], [405.0, 406.2, 402.9, 403.4],
    [403.5, 405.0, 402.6, 404.3], [404.2, 404.6, 400.3, 401.0], [401.1, 402.3, 399.2, 400.1]]),
};

/** The invisible ceiling: price stops near 110 three times, then climbs towards it a fourth time. */
const ceilingRecent: Candle[] = (() => {
  const c = fromAnchors(
    [[0, 100], [6, 98.2], [13, 109.2], [20, 98.8], [27, 109.3], [33, 99.6], [41, 109.1], [46, 101.8], [53, 108.4]],
    61, 1, { until: 54, high: 110.3, low: 97.2 },
  );
  // A ceiling is an area too: the three stops reach slightly different highs.
  for (const [i, h] of [[13, 110.1], [27, 109.7], [41, 110.3]] as const) c[i].high = h;
  return c;
})();
const ceilingEarlier = fromAnchors(
  [[0, 82], [30, 88], [60, 84], [95, 93], [130, 89], [160, 96], [187, 99.5]], 57, 0.7);
export const CEILING_FROM = ceilingEarlier.length;
export const ceilingHistory: Candle[] = finish([...ceilingEarlier, ...ceilingRecent], 0);

// Price touches the ceiling for four days in both endings before they part.
const touching: Row[] = [
  [108.5, 109.4, 108.0, 109.1],
  [109.2, 110.2, 108.7, 109.6],
  [109.5, 110.4, 108.9, 109.2],
  [109.3, 110.0, 108.4, 108.8],
];
export const ceilingEndings: Record<'held' | 'gaveWay', Candle[]> = {
  held: toCandles([...touching,
    [108.7, 109.0, 107.2, 107.5], [107.6, 108.1, 106.4, 106.8], [106.9, 107.3, 105.2, 105.6], [105.5, 106.4, 104.9, 106.1],
    [106.0, 106.3, 104.3, 104.6], [104.7, 105.0, 103.1, 103.5], [103.6, 104.4, 102.9, 104.1], [104.0, 104.2, 102.4, 102.7],
    [102.8, 103.1, 101.6, 101.9], [102.0, 102.9, 101.5, 102.6], [102.5, 102.7, 100.9, 101.3]], ceilingHistory.length),
  gaveWay: toCandles([...touching,
    [108.9, 110.9, 108.6, 110.7], [110.8, 111.9, 110.2, 111.6], [111.5, 112.0, 110.4, 110.9], [111.0, 112.8, 110.7, 112.5],
    [112.6, 113.9, 112.1, 113.6], [113.5, 113.8, 112.4, 112.9], [113.0, 114.6, 112.8, 114.3], [114.4, 115.5, 113.9, 115.1],
    [115.0, 115.3, 113.8, 114.2], [114.3, 116.0, 114.0, 115.7], [115.8, 116.9, 115.2, 116.5]], ceilingHistory.length),
};

export const previews = {
  breakout: fromAnchors([[0, 60], [8, 71], [14, 64], [21, 71.4], [27, 66], [33, 74.8], [36, 72.6], [39, 70.7]], 19, 0.9),
  noise: fromAnchors([[0, 50], [5, 52.5], [9, 49.6], [14, 52], [18, 50.4], [24, 53], [29, 49.9], [33, 51.8], [39, 51]], 88, 2.3),
  waiting: fromAnchors([[0, 80], [9, 91], [15, 85], [22, 90.4], [28, 86.4], [33, 89.4], [36, 87.6], [39, 88.6]], 5, 0.8),
};
