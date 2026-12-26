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

  it('uses the bundled made-up market when there is no backend, never for a real instrument', async () => {
    for (const fetcher of [vi.fn(async () => new Response('nope', { status: 404 })), vi.fn(async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })), vi.fn(async () => { throw new TypeError('Failed to fetch'); })]) {
      const series = await createMarketApi('', fetcher as unknown as typeof fetch).candles(undefined, '1h');
      expect(series.metadata.data_kind).toBe('synthetic');
      expect(series.candles.length).toBeGreaterThan(10);
    }
    const missing = vi.fn(async () => new Response('nope', { status: 404 }));
    await expect(createMarketApi('', missing as unknown as typeof fetch).candles(undefined, '1h', 'BTC/USD')).rejects.toThrow('HTTP 404');
  });

  it('rejects duplicated candle times and numeric strings at runtime', async () => {
    for (const candles of [[candle, candle], [{ ...candle, close: '102' }]]) {
      const fetcher = vi.fn(async () => Response.json({ metadata, candles }));
      await expect(createMarketApi('', fetcher).candles()).rejects.toThrow('unexpected format');
    }
  });
});

describe('market timeframes', () => {
  const series = (timeframe: string, timestamps: number[]) => ({
    metadata: { instrument: 'DEMO/USD', timeframe, currency: 'USD', source: 'test', data_kind: 'synthetic', volume_unit: null },
    candles: timestamps.map((timestamp) => ({ timestamp, open: 1, high: 2, low: 0.5, close: 1.5, volume: null })),
  });
  it('asks for the timeframe with enough candles to scroll back', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(series('1h', [3600, 7200]))));
    const data = await createMarketApi('', fetcher as unknown as typeof fetch).candles(undefined, '1h');
    expect(data.metadata.timeframe).toBe('1h');
    expect((fetcher.mock.calls[0] as unknown as [string])[0]).toBe('/api/market/candles?instrument=DEMO%2FUSD&timeframe=1h&limit=720');
  });
  it('rejects candles off the timeframe boundary, or a different timeframe than asked', async () => {
    const off = vi.fn(async () => new Response(JSON.stringify(series('1h', [900]))));
    await expect(createMarketApi('', off as unknown as typeof fetch).candles(undefined, '1h')).rejects.toThrow('unexpected format');
    const other = vi.fn(async () => new Response(JSON.stringify(series('4h', [14_400]))));
    await expect(createMarketApi('', other as unknown as typeof fetch).candles(undefined, '1h')).rejects.toThrow('unexpected format');
  });
});
