import { expect, it } from 'vitest';
import { previewCandles } from './previewMarket';
it('builds longer candles the way the backend does', () => {
  const small = previewCandles('15m').candles.slice(-96), day = previewCandles('1d').candles.at(-1)!;
  expect([day.open, day.high, day.low, day.close]).toEqual([small[0].open, Math.max(...small.map((c) => c.high)), Math.min(...small.map((c) => c.low)), small.at(-1)!.close]);
  expect(previewCandles('1d').candles).toHaveLength(60);
});
