type Event =
  | { name: 'app_opened' }
  | { name: 'market_selected'; instrument: 'DEMO/USD' }
  | { name: 'chart_loaded'; candle_count: number }
  | { name: 'chart_load_failed'; reason: 'request' }
  | { name: 'annotation_created' | 'annotation_deleted'; annotation_type: 'horizontal_line' | 'trend_line' | 'area' }
  | { name: 'market_timeframe_changed'; timeframe: string }
  | { name: 'market_ai_asked' };

export function track(event: Event) {
  if (import.meta.env.DEV) console.info('[ChartSense]', { ...event, schema_version: 1 });
}
