import type { ChartPoint, Drawing } from './CandleChart';
import { problem, type Plan } from './plan';

/**
 * Drawings live in this browser's localStorage, one list per instrument. They are stored in time and
 * price, so they come back in place on any timeframe. Anything unreadable is dropped, never shown broken.
 */
const KEY = (instrument: string) => `chartsense.drawings.${instrument}`;
const MAX = 200;

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const point = (p: unknown): p is ChartPoint => !!p && typeof p === 'object' && finite((p as ChartPoint).time) && finite((p as ChartPoint).price);

export function isDrawing(d: unknown): d is Drawing {
  if (!d || typeof d !== 'object') return false;
  const x = d as Record<string, unknown>;
  if (!Number.isInteger(x.id) || (x.id as number) < 1) return false;
  if (x.type === 'horizontal_line') return finite(x.price);
  if (x.type === 'trend_line' || x.type === 'area') return point(x.a) && point(x.b);
  if (x.type === 'plan') return point(x.a) && point(x.b) && finite(x.stop) && finite(x.target) && !problem(x as unknown as Plan);
  return false;
}

export function loadDrawings(instrument: string, storage: Pick<Storage, 'getItem'> = localStorage): Drawing[] {
  try {
    const data: unknown = JSON.parse(storage.getItem(KEY(instrument)) ?? '[]');
    if (!Array.isArray(data)) return [];
    const seen = new Set<number>();
    return data.filter((d): d is Drawing => isDrawing(d) && !seen.has(d.id) && !!seen.add(d.id)).slice(-MAX);
  } catch { return []; }
}

export function saveDrawings(instrument: string, drawings: Drawing[], storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try {
    if (drawings.length) storage.setItem(KEY(instrument), JSON.stringify(drawings.slice(-MAX)));
    else storage.removeItem(KEY(instrument));
  } catch { /* storage full or blocked: drawings still work for this visit */ }
}

/** The next id after the saved ones, so new drawings never collide with them. */
export const nextDrawingId = (drawings: Drawing[]) => drawings.reduce((m, d) => Math.max(m, d.id), 0) + 1;
