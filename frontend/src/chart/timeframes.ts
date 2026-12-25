import type { Candle, Ohlc } from '../api/types';

/**
 * Everything the learner makes (line, notes, drawings) is stored in days and prices, never in
 * candles, so changing timeframe redraws it in the right place and loses nothing.
 */
export interface Timeframe {
  id: string; short: string; name: string; group: 'Minutes' | 'Hours' | 'Days';
  /** Bars per trading day. Below 1 means a bar spans several days. */
  perDay: number;
}
export const SLOTS = 32; // fifteen-minute bars in the eight-hour synthetic session

export const timeframes: Timeframe[] = [
  { id: '15m', short: '15m', name: '15 minutes', group: 'Minutes', perDay: 32 },
  { id: '30m', short: '30m', name: '30 minutes', group: 'Minutes', perDay: 16 },
  { id: '1h', short: '1h', name: '1 hour', group: 'Hours', perDay: 8 },
  { id: '2h', short: '2h', name: '2 hours', group: 'Hours', perDay: 4 },
  { id: '4h', short: '4h', name: '4 hours', group: 'Hours', perDay: 2 },
  { id: '1D', short: '1D', name: '1 day', group: 'Days', perDay: 1 },
  { id: '1W', short: '1W', name: '1 week', group: 'Days', perDay: 1 / 5 },
];
export const daily = timeframes.find((t) => t.id === '1D')!;
export const isWeekly = (t: Timeframe) => t.perDay < 1;

const merge = (rows: Ohlc[]): Ohlc => ({
  open: rows[0].open, close: rows[rows.length - 1].close,
  high: Math.max(...rows.map((x) => x.high)), low: Math.min(...rows.map((x) => x.low)),
});

/** Builds bars from uncovered days only. A week in progress is a real, unfinished bar, as on any live chart. */
export function toBars(days: Candle[], tf: Timeframe): Ohlc[] {
  if (tf.perDay === 1) return days;
  if (tf.perDay < 1) {
    const span = Math.round(1 / tf.perDay);
    return Array.from({ length: Math.ceil(days.length / span) }, (_, i) => merge(days.slice(i * span, (i + 1) * span)));
  }
  const size = SLOTS / tf.perDay;
  return days.flatMap((d) => {
    const slots = d.intraday ?? [d];
    return Array.from({ length: Math.ceil(slots.length / size) }, (_, i) => merge(slots.slice(i * size, (i + 1) * size)));
  });
}

/** Day position (0 = start of the first day) to chart position, and back. */
export const dayToBar = (day: number, tf: Timeframe) => day * tf.perDay - 0.5;
export const barToDay = (bar: number, tf: Timeframe) => (bar + 0.5) / tf.perDay;

export function barLabel(bar: number, tf: Timeframe): string {
  if (isWeekly(tf)) return `Week ${bar + 1}`;
  const day = Math.floor(bar / tf.perDay) + 1;
  if (tf.perDay === 1) return `Day ${day}`;
  const minutes = 9 * 60 + (bar % tf.perDay) * (480 / tf.perDay);
  return `Day ${day}, ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Axis labels: the day where it starts, the time in between. */
export function tickLabel(bar: number, tf: Timeframe): string {
  const [day, time] = barLabel(bar, tf).split(', ');
  return time && bar % tf.perDay !== 0 ? time : day;
}
