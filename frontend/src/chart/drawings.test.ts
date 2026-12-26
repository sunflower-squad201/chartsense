import { describe, expect, it } from 'vitest';
import { describeDrawing } from './CandleChart';

describe('drawing descriptions for the list and for Sarita', () => {
  const jan1 = 1735689600;
  it('describes each kind in market terms', () => {
    expect(describeDrawing({ id: 1, type: 'horizontal_line', price: 107.981 })).toBe('Horizontal line at 107.98');
    expect(describeDrawing({ id: 2, type: 'trend_line', a: { time: jan1, price: 98 }, b: { time: jan1 + 3600, price: 110 } }))
      .toBe('Trend line from 98.00 (Jan 1, 00:00 UTC) to 110.00 (Jan 1, 01:00 UTC)');
  });
  it('orders an area by price and time whichever corner came first', () => {
    expect(describeDrawing({ id: 3, type: 'area', a: { time: jan1 + 86400, price: 105 }, b: { time: jan1, price: 101 } }, true))
      .toBe('Zone from 101.00 to 105.00, Jan 1, 2025 to Jan 2, 2025');
  });
});
