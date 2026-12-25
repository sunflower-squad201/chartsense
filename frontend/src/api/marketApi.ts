export interface MarketCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface MarketSeries {
  metadata: {
    instrument: string;
    timeframe: '15m';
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

function isCandle(row: unknown): row is MarketCandle {
  return record(row) && number(row.timestamp) && row.timestamp >= 0 && row.timestamp <= 253_402_300_799
    && row.timestamp % 900 === 0
    && number(row.open) && number(row.high) && number(row.low) && number(row.close)
    && row.low <= Math.min(row.open, row.close) && row.high >= Math.max(row.open, row.close)
    && (row.volume === null || (number(row.volume) && row.volume >= 0));
}

function isSeries(data: unknown): data is MarketSeries {
  if (!record(data) || !record(data.metadata) || !Array.isArray(data.candles)) return false;
  const { metadata, candles } = data;
  return typeof metadata.instrument === 'string' && metadata.timeframe === '15m'
    && typeof metadata.source === 'string' && optionalText(metadata.currency) && optionalText(metadata.volume_unit)
    && ['synthetic', 'historical', 'delayed', 'live'].some((kind) => kind === metadata.data_kind)
    && candles.every(isCandle)
    && candles.every((row, index) => index === 0 || candles[index - 1].timestamp < row.timestamp);
}

export function createMarketApi(baseUrl = '', fetcher: typeof fetch = fetch) {
  const root = baseUrl.replace(/\/+$/, '');
  return {
    async candles(signal?: AbortSignal): Promise<MarketSeries> {
      const query = new URLSearchParams({ instrument: 'DEMO/USD', timeframe: '15m', limit: '96' });
      const response = await fetcher(`${root}/api/market/candles?${query}`, {
        signal, cache: 'no-store', headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`Market data is unavailable (HTTP ${response.status}).`);
      const data: unknown = await response.json().catch(() => null);
      if (!isSeries(data)) throw new Error('Market data has an unexpected format.');
      return data;
    },
  };
}

export const marketApi = createMarketApi(import.meta.env.VITE_API_BASE_URL);
