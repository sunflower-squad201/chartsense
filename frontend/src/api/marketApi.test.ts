import { describe, expect, it, vi } from 'vitest';
import { createMarketApi } from './marketApi';

const candle = { timestamp: 1_735_689_600, open: 100, high: 103, low: 99, close: 102, volume: null };
const metadata = {
  instrument: 'DEMO/USD', timeframe: '15m', currency: 'USD', source: 'test fixture',
  data_kind: 'synthetic', volume_unit: null,
};

describe('market API client', () => {
  it('requests canonical candles and preserves the source values', async () => {
    const fetcher = vi.fn(async () => Response.json({ metadata, candles: [candle] }));
    const signal = new AbortController().signal;
    const data = await createMarketApi('https://example.test/', fetcher).candles(signal);
    expect(fetcher).toHaveBeenCalledWith('https://example.test/api/market/candles?instrument=DEMO%2FUSD&timeframe=15m&limit=96', expect.objectContaining({ signal }));
    expect(data).toEqual({ metadata, candles: [candle] });
  });

  it('preserves a successful empty result', async () => {
    const fetcher = vi.fn(async () => Response.json({ metadata, candles: [] }));
    await expect(createMarketApi('', fetcher).candles()).resolves.toEqual({ metadata, candles: [] });
  });

  it('surfaces a provider failure without using a mock', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    await expect(createMarketApi('', fetcher).candles()).rejects.toThrow('HTTP 503');
  });

  it('rejects duplicated candle times and numeric strings at runtime', async () => {
    for (const candles of [[candle, candle], [{ ...candle, close: '102' }]]) {
      const fetcher = vi.fn(async () => Response.json({ metadata, candles }));
      await expect(createMarketApi('', fetcher).candles()).rejects.toThrow('unexpected format');
    }
  });
});
