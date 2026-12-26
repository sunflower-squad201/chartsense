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

/* ---- The false breakout: two stops near 80, a push above that fails, then a second push ---- */
const quiet = (seed: number, from: number, to: number) => fromAnchors([[0, from], [22, from + 5], [47, from - 2], [70, from + 7], [96, to - 6], [119, to]], seed, 1.1);
const lift = (days: Candle[], tops: [number, number][]) => { for (const [i, h] of tops) days[i].high = h; return days; };

const breakoutEarlier = quiet(51, 62, 72);
export const BREAKOUT_FROM = breakoutEarlier.length;
export const breakoutHistory: Candle[] = finish([...breakoutEarlier, ...lift(fromAnchors(
  [[0, 72.5], [5, 71], [13, 79.1], [20, 72], [28, 79.2], [35, 73.4], [42, 79], [43, 81.6], [44, 81.1], [46, 77.6], [52, 73.6], [60, 78.8], [61, 81.4]],
  52, 0.8, { until: 42, high: 79.7, low: 69 }), [[13, 80.2], [28, 79.9]])], 0);
const pushing: Row[] = [[81.3, 82.4, 80.6, 81.8], [81.7, 82.1, 79.8, 80.7], [80.8, 82.0, 80.3, 81.5]];
export const breakoutEndings: Record<'held' | 'gaveWay', Candle[]> = {
  gaveWay: toCandles([...pushing,
    [81.4, 81.7, 78.6, 78.9], [78.8, 79.6, 77.4, 77.8], [77.9, 78.3, 76.0, 76.4], [76.5, 77.7, 76.1, 77.2], [77.1, 77.4, 74.8, 75.1],
    [75.2, 75.9, 74.0, 74.4], [74.5, 75.6, 74.1, 75.3], [75.2, 75.4, 73.0, 73.3], [73.4, 74.2, 72.6, 73.0]], breakoutHistory.length),
  held: toCandles([...pushing,
    [81.6, 83.0, 81.1, 82.7], [82.6, 83.9, 82.0, 83.5], [83.4, 83.8, 82.3, 82.6], [82.7, 84.6, 82.5, 84.3], [84.4, 85.7, 83.9, 85.2],
    [85.1, 85.6, 84.0, 84.5], [84.6, 86.4, 84.3, 86.1], [86.0, 87.2, 85.6, 86.9], [86.8, 88.0, 86.2, 87.6]], breakoutHistory.length),
};

/* ---- Too messy to call: turns at different heights, no level to draw ---- */
const messyEarlier = quiet(61, 45, 51);
export const MESSY_FROM = messyEarlier.length;
export const messyHistory: Candle[] = finish([...messyEarlier, ...fromAnchors(
  [[0, 51], [4, 54.6], [7, 50.2], [11, 52.4], [14, 47.1], [19, 55.2], [23, 51.8], [27, 53.9], [31, 48.6], [36, 58.1], [40, 52.6], [44, 55.2], [49, 49.9], [53, 53.1]], 62, 1.7)], 0);
export const messyEndings: Record<'held' | 'gaveWay', Candle[]> = {
  held: toCandles([[53.0, 55.4, 52.1, 54.9], [54.8, 55.6, 51.3, 51.9], [52.0, 53.0, 49.7, 50.4], [50.5, 54.2, 50.1, 53.8], [53.7, 56.9, 53.2, 56.2],
    [56.1, 56.6, 52.4, 52.9], [53.0, 54.1, 51.0, 51.6], [51.7, 52.4, 48.9, 49.5], [49.6, 53.3, 49.2, 52.8], [52.9, 55.8, 52.3, 55.1], [55.0, 55.9, 53.1, 53.6], [53.7, 56.4, 53.0, 55.7]], messyHistory.length),
  gaveWay: toCandles([[53.0, 55.4, 52.1, 54.9], [54.8, 55.6, 51.3, 51.9], [52.0, 53.0, 49.7, 50.4], [50.5, 54.2, 50.1, 53.8], [53.7, 54.4, 50.2, 50.8],
    [50.9, 54.9, 50.5, 54.3], [54.2, 57.0, 53.6, 56.1], [56.0, 56.4, 52.0, 52.5], [52.6, 53.1, 48.8, 49.3], [49.4, 52.7, 49.0, 52.1], [52.0, 52.6, 48.1, 48.7], [48.8, 51.2, 48.3, 50.2]], messyHistory.length),
};

/* ---- Worth waiting for: price nears a height it has turned at twice ---- */
const waitingEarlier = quiet(71, 70, 80);
export const WAITING_FROM = waitingEarlier.length;
export const waitingHistory: Candle[] = finish([...waitingEarlier, ...lift(fromAnchors(
  [[0, 80.5], [5, 79], [13, 89.1], [20, 82.4], [29, 89.2], [36, 83], [44, 88.4]], 72, 0.8, { until: 45, high: 89.7, low: 77 }), [[13, 90.2], [29, 89.8]])], 0);
const nearly: Row[] = [[88.5, 89.6, 87.9, 89.2], [89.1, 91.5, 88.6, 89.3], [89.2, 89.8, 87.6, 88.1], [88.2, 89.9, 87.8, 89.5]];
export const waitingEndings: Record<'held' | 'gaveWay', Candle[]> = {
  gaveWay: toCandles([...nearly,
    [89.4, 91.4, 88.9, 89.7], [89.6, 91.9, 89.3, 91.5], [91.4, 92.6, 90.8, 92.2], [92.1, 92.5, 91.0, 91.6], [91.7, 93.8, 91.4, 93.4],
    [93.5, 94.6, 93.0, 94.1], [94.0, 94.4, 92.9, 93.3], [93.4, 95.6, 93.1, 95.2]], waitingHistory.length),
  held: toCandles([...nearly,
    [89.4, 91.4, 88.3, 88.7], [88.6, 89.1, 86.9, 87.3], [87.4, 88.4, 86.2, 86.6], [86.5, 87.0, 84.8, 85.3], [85.4, 86.6, 84.9, 86.1],
    [86.0, 86.3, 83.7, 84.2], [84.3, 84.9, 82.9, 83.4], [83.5, 84.6, 82.7, 84.0]], waitingHistory.length),
};
