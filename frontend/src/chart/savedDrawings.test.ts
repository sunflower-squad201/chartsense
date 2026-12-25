import { describe, expect, it } from 'vitest';
import type { Drawing } from './CandleChart';
import { loadDrawings, nextDrawingId, saveDrawings } from './savedDrawings';

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};
const drawings: Drawing[] = [
  { id: 1, type: 'horizontal_line', price: 107.98 },
  { id: 4, type: 'trend_line', a: { time: 1735689600, price: 98 }, b: { time: 1735772400, price: 110 } },
  { id: 7, type: 'area', a: { time: 1735721100, price: 105.08 }, b: { time: 1735749900, price: 101.74 } },
];

describe('saved drawings', () => {
  it('come back exactly as drawn, per instrument', () => {
    const store = memory();
    saveDrawings('DEMO/USD', drawings, store);
    expect(loadDrawings('DEMO/USD', store)).toEqual(drawings);
    expect(loadDrawings('OTHER/USD', store)).toEqual([]);
  });
  it('continue numbering after the saved ones', () => {
    expect(nextDrawingId(drawings)).toBe(8);
    expect(nextDrawingId([])).toBe(1);
  });
  it('removes the entry when every drawing is gone', () => {
    const store = memory();
    saveDrawings('DEMO/USD', drawings, store);
    saveDrawings('DEMO/USD', [], store);
    expect(store.data.size).toBe(0);
  });
  it('drops anything unreadable instead of breaking the chart', () => {
    const store = memory();
    store.setItem('chartsense.drawings.DEMO/USD', JSON.stringify([
      drawings[0], { id: 1, type: 'horizontal_line', price: 1 }, { id: 2, type: 'circle' }, { id: 3, type: 'area', a: { time: 1 } },
      { id: 5, type: 'horizontal_line', price: 'NaN' }, null, drawings[1],
    ]));
    expect(loadDrawings('DEMO/USD', store)).toEqual([drawings[0], drawings[1]]);
    store.setItem('chartsense.drawings.DEMO/USD', '{not json');
    expect(loadDrawings('DEMO/USD', store)).toEqual([]);
  });
});
