import { describe, expect, it } from 'vitest';
import { candlesForSarita } from './chartForSarita';
const candles = Array.from({ length: 600 }, (_, i) => ({ timestamp: i * 900, open: i, high: i + 2, low: i - 2, close: i + 1, volume: null }));

describe('the candles Sarita is shown', () => {
  it('sends what is on screen when it fits', () => {
    const { rows, perRow } = candlesForSarita(candles, 900, { from: 100, to: 140 }, []);
    expect([perRow, rows.length, rows[0].day, rows.at(-1)!.day]).toEqual([1, 41, 101, 141]);
  });
  it('reaches a zone drawn off screen and stays within the limit', () => {
    const zone = { id: 1, type: 'area' as const, a: { time: 50 * 900, price: 40 }, b: { time: 70 * 900, price: 60 } };
    const { rows, perRow } = candlesForSarita(candles, 900, { from: 400, to: 599 }, [zone]);
    expect(rows.length).toBeLessThanOrEqual(60);
    expect(rows[0].day).toBe(51);
    expect(rows[0]).toMatchObject({ open: 50, low: 48, high: 50 + perRow + 1, close: 50 + perRow });
    expect(rows.at(-1)!.close).toBe(600);
  });
});
