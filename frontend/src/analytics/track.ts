type Event =
  | { name: 'app_opened' }
  | { name: 'market_selected'; instrument: string }
  | { name: 'chart_loaded'; candle_count: number }
  | { name: 'chart_load_failed'; reason: 'request' }
  | { name: 'annotation_created' | 'annotation_deleted'; annotation_type: 'horizontal_line' | 'trend_line' | 'area' | 'plan' }
  | { name: 'market_timeframe_changed'; timeframe: string }
  | { name: 'market_ai_asked' }
  | { name: 'welcome_shown' }
  | { name: 'welcome_choice'; choice: 'start' | 'lessons' | 'ask' | 'market' | 'home' }
  | { name: 'first_visit_started' }
  | { name: 'market_practice_started'; instrument: string }
  | { name: 'sarita_call_options_opened'; from: string; how: 'phone' | 'code' }
  | { name: 'sarita_phone_dialer_opened'; from: string };

export function track(event: Event) {
  if (import.meta.env.DEV) console.info('[ChartSense]', { ...event, schema_version: 1 });
}
