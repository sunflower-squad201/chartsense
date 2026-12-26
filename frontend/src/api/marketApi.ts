export interface MarketCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

/** Intervals the backend builds from its 15-minute candles. */
export const MARKET_TIMEFRAMES = [
  { id: '15m', label: '15m', name: '15 minutes', seconds: 900, limit: 672 },
  { id: '30m', label: '30m', name: '30 minutes', seconds: 1800, limit: 672 },
  { id: '1h', label: '1H', name: '1 hour', seconds: 3600, limit: 720 },
  { id: '4h', label: '4H', name: '4 hours', seconds: 14_400, limit: 360 },
  { id: '1d', label: '1D', name: '1 day', seconds: 86_400, limit: 60 },
] as const;
export type MarketTimeframe = (typeof MARKET_TIMEFRAMES)[number]['id'];
const stepOf = (tf: unknown) => MARKET_TIMEFRAMES.find((t) => t.id === tf)?.seconds;

export interface MarketSeries {
  metadata: {
    instrument: string;
    timeframe: MarketTimeframe;
    currency: string | null;
    source: string;
    data_kind: 'synthetic' | 'historical' | 'delayed' | 'live';
    volume_unit: string | null;
  };
  candles: MarketCandle[];
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const optionalText = (value: unknown) => value === null || typeof value === 'string';

function isCandle(row: unknown, step: number): row is MarketCandle {
  return record(row) && number(row.timestamp) && row.timestamp >= 0 && row.timestamp <= 253_402_300_799
    && row.timestamp % step === 0
    && number(row.open) && number(row.high) && number(row.low) && number(row.close)
    && row.low <= Math.min(row.open, row.close) && row.high >= Math.max(row.open, row.close)
    && (row.volume === null || (number(row.volume) && row.volume >= 0));
}

function isSeries(data: unknown): data is MarketSeries {
  if (!record(data) || !record(data.metadata) || !Array.isArray(data.candles)) return false;
  const { metadata, candles } = data;
  const step = stepOf(metadata.timeframe);
  return step !== undefined && typeof metadata.instrument === 'string'
    && typeof metadata.source === 'string' && optionalText(metadata.currency) && optionalText(metadata.volume_unit)
    && ['synthetic', 'historical', 'delayed', 'live'].some((kind) => kind === metadata.data_kind)
    && candles.every((row) => isCandle(row, step))
    && candles.every((row, index) => index === 0 || candles[index - 1].timestamp < row.timestamp);
}

export interface Instrument { id: string; data_kind: 'synthetic' | 'historical'; available: boolean }
export const DEMO: Instrument = { id: 'DEMO/USD', data_kind: 'synthetic', available: true };
/** Shown even when real prices are off, so people can see what is coming. */
export const KNOWN: Instrument[] = [...['BTC/USD', 'PAXG/USD', 'EUR/USD'].map((id): Instrument => ({ id, data_kind: 'historical', available: false })), DEMO];

export function createMarketApi(baseUrl = '', fetcher: typeof fetch = fetch) {
  const root = baseUrl.replace(/\/+$/, '');
  return {
    /** The made-up market is always there; real ones only when the backend has them switched on. */
    async instruments(): Promise<Instrument[]> {
      try {
        const response = await fetcher(`${root}/api/market/instruments`, { headers: { Accept: 'application/json' } });
        const data: unknown = response.ok ? await response.json() : null;
        const list = Array.isArray(data) ? data.filter((x): x is Instrument => record(x) && typeof x.id === 'string' && typeof x.available === 'boolean' && (x.data_kind === 'synthetic' || x.data_kind === 'historical')) : [];
        return list.length ? list : KNOWN;
      } catch { return KNOWN; }
    },
    /** Without a timeframe: the latest 96 fifteen-minute candles (one day). */
    async candles(signal?: AbortSignal, timeframe?: MarketTimeframe, instrument = DEMO.id): Promise<MarketSeries> {
      const preview = async () => (await import('./previewMarket')).previewCandles(timeframe ?? '15m');
      if (import.meta.env.MODE === 'single') return preview();
      const limit = timeframe ? MARKET_TIMEFRAMES.find((t) => t.id === timeframe)!.limit : 96;
      const query = new URLSearchParams({ instrument, timeframe: timeframe ?? '15m', limit: String(limit) });
      let response: Response;
      try {
        response = await fetcher(`${root}/api/market/candles?${query}`, {
          signal, cache: 'no-store', headers: { Accept: 'application/json' },
        });
      } catch (error) {
        // No backend at all (a frontend-only deployment): the made-up market is bundled.
        if (instrument === DEMO.id && !signal?.aborted) return preview();
        throw error;
      }
      // No market API on this host (404) or a static host's HTML page: same bundled made-up market.
      if (instrument === DEMO.id && (response.status === 404 || (response.headers.get('content-type') ?? '').includes('text/html'))) return preview();
      if (!response.ok) throw new Error(`Market data is unavailable (HTTP ${response.status}).`);
      const data: unknown = await response.json().catch(() => null);
      if (!isSeries(data) || (timeframe && data.metadata.timeframe !== timeframe)) throw new Error('Market data has an unexpected format.');
      return data;
    },
  };
}

export const marketApi = createMarketApi(import.meta.env.VITE_API_BASE_URL);
