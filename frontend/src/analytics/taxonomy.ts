/**
 * The analytics taxonomy: every event ChartSense may record and the only props each may carry.
 * docs/ANALYTICS.md explains why each exists; its JSON allowlist block must equal `allowlist()` (a test checks).
 *
 * Privacy by construction: props are enums, bounded integers, booleans, random IDs or language codes.
 * There is no free-text prop type, so a question, transcript, name or URL cannot be sent.
 */

export const SCHEMA_VERSION = 1;

export const LESSON_IDS = ['first', 'support-resistance', 'role-reversal', 'failed-breakout', 'insufficient-evidence', 'waiting'] as const;
export const LANGUAGE_CODES = [
  'en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN',
  'as-IN', 'brx-IN', 'doi-IN', 'kok-IN', 'ks-IN', 'mai-IN', 'mni-IN', 'ne-IN', 'sa-IN', 'sat-IN', 'sd-IN', 'ur-IN',
] as const;
export const SESSION_SOURCES = ['home', 'sarita_voice', 'sarita_phone', 'lesson_list', 'market'] as const;
export const CALL_FROM = ['home', 'chat', 'first-visit', 'lesson', 'market'] as const;
export const AI_PROVIDERS = ['instructor', 'recommend', 'translate', 'voice_issue'] as const;

export type LessonId = (typeof LESSON_IDS)[number];
export type LanguageCode = (typeof LANGUAGE_CODES)[number];
export type SessionSource = (typeof SESSION_SOURCES)[number];
export type CallFrom = (typeof CALL_FROM)[number];
export type AiProvider = (typeof AI_PROVIDERS)[number];

export type PropSpec =
  | { type: 'enum'; values: readonly string[]; nullable?: boolean; optional?: boolean }
  | { type: 'int'; min: number; max: number; optional?: boolean }
  | { type: 'bool'; optional?: boolean }
  /** A random UUID made in the browser for one session. Never an account or provider ID. */
  | { type: 'id'; optional?: boolean };

// Helpers keep literal types, so the typed event union below knows each prop's exact values.
const e = <const V extends readonly string[], const N extends boolean = false, const O extends boolean = false>(values: V, nullable?: N, optional?: O) =>
  ({ type: 'enum', values, nullable: nullable ?? false, optional: optional ?? false }) as { type: 'enum'; values: V; nullable: N; optional: O };
const int = <const O extends boolean = false>(min: number, max: number, optional?: O) =>
  ({ type: 'int', min, max, optional: optional ?? false }) as { type: 'int'; min: number; max: number; optional: O };
const bool = <const O extends boolean = false>(optional?: O) => ({ type: 'bool', optional: optional ?? false }) as { type: 'bool'; optional: O };
const id = <const O extends boolean = false>(optional?: O) => ({ type: 'id', optional: optional ?? false }) as { type: 'id'; optional: O };

/**
 * Events sent to POST /api/events. The server allowlist (docs/ANALYTICS.md) must list exactly these.
 */
export const SENT = {
  // `returning` is filled in by the client from the install ID; callers may leave both out.
  app_opened: { returning: bool(true), ui_language: e(LANGUAGE_CODES, false, true) },
  onboarding_completed: { choice: e(['start', 'lessons', 'ask', 'market', 'home']) },
  lesson_started: { lesson_id: e(LESSON_IDS), session_id: id(), source: e(SESSION_SOURCES), recommended: bool() },
  lesson_completed: { lesson_id: e(LESSON_IDS), session_id: id(), duration_s: int(0, 7200), hints_used: int(0, 50) },
  practice_attempted: {
    lesson_id: e(LESSON_IDS), session_id: id(), attempt_number: int(1, 100),
    assessment: e(['sound', 'partial', 'unsupported']), hints_used: int(0, 50),
  },
  hint_requested: { lesson_id: e(LESSON_IDS), session_id: id(), phase: e(['mark', 'decide', 'other']) },
  sarita_voice_started: {
    voice_session_id: id(), from: e(['home', 'lesson', 'market']), language_mode: e(['auto', 'manual']),
    language: e(LANGUAGE_CODES, true),
  },
  sarita_voice_ended: {
    voice_session_id: id(), duration_s: int(0, 3600), ended_by: e(['learner', 'agent', 'time_limit', 'error', 'network']),
    interruptions: int(0, 200, true),
  },
  sarita_voice_failed: {
    voice_session_id: id(true), stage: e(['session', 'microphone', 'connect', 'mid_call']),
    code: e(['voice_limit_identity', 'voice_limit_global', 'mic_blocked', 'voice_provider_error', 'voice_not_configured', 'network', 'unknown']),
  },
  lesson_recommended: {
    recommendation_source: e(['sarita_voice', 'sarita_phone', 'text']), lesson_id: e(LESSON_IDS, true),
    confidence: e(['low', 'medium', 'high']), detected_language: e(LANGUAGE_CODES, true),
  },
  recommended_lesson_opened: { recommendation_source: e(['sarita_voice', 'sarita_phone', 'text']), lesson_id: e(LESSON_IDS) },
  progress_saved: { trigger: e(['sign_in', 'manual', 'auto']), lessons_done: int(0, LESSON_IDS.length) },
  sarita_call_options_opened: { from: e(CALL_FROM), how: e(['phone', 'code']) },
  sarita_phone_dialer_opened: { from: e(CALL_FROM) },
  ai_latency: {
    provider: e(AI_PROVIDERS), ms: int(0, 120_000), outcome: e(['ok', 'error', 'timeout']), fallback_used: bool(true),
  },
} as const satisfies Record<string, Record<string, PropSpec>>;

/** Older interface events, kept so existing callers compile. Logged in development only, never sent. */
export const LOCAL_ONLY = [
  'market_selected', 'chart_loaded', 'chart_load_failed', 'annotation_created', 'annotation_deleted',
  'market_timeframe_changed', 'market_ai_asked', 'welcome_shown', 'welcome_choice', 'first_visit_started', 'market_practice_started',
] as const;

type Spec = typeof SENT;
type ValueOf<P> =
  P extends { type: 'enum'; values: readonly (infer V)[]; nullable: true } ? V | null :
  P extends { type: 'enum'; values: readonly (infer V)[] } ? V :
  P extends { type: 'int' } ? number :
  P extends { type: 'bool' } ? boolean :
  P extends { type: 'id' } ? string : never;
type IsOptional<P> = P extends { optional: true } ? true : false;
type Props<S> = { [K in keyof S as IsOptional<S[K]> extends true ? never : K]: ValueOf<S[K]> } &
  { [K in keyof S as IsOptional<S[K]> extends true ? K : never]?: ValueOf<S[K]> };

export type SentEvent = { [N in keyof Spec]: { name: N } & Props<Spec[N]> }[keyof Spec];
export type SentEventName = keyof Spec;

export type LocalEvent =
  | { name: 'market_selected'; instrument: string }
  | { name: 'chart_loaded'; candle_count: number }
  | { name: 'chart_load_failed'; reason: 'request' }
  | { name: 'annotation_created' | 'annotation_deleted'; annotation_type: 'horizontal_line' | 'trend_line' | 'area' | 'plan' }
  | { name: 'market_timeframe_changed'; timeframe: string }
  | { name: 'market_ai_asked' }
  | { name: 'welcome_shown' }
  | { name: 'welcome_choice'; choice: 'start' | 'lessons' | 'ask' | 'market' | 'home' | 'account' }
  | { name: 'first_visit_started' }
  | { name: 'market_practice_started'; instrument: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The props an event may send, checked at runtime too (TypeScript types vanish in the bundle).
 * Returns null when the event is not sendable or a required prop is missing or invalid;
 * unknown props are dropped, never sent.
 */
export function sanitize(name: string, input: Record<string, unknown>): Record<string, unknown> | null {
  const spec = (SENT as Record<string, Record<string, PropSpec>>)[name];
  if (!spec) return null;
  const out: Record<string, unknown> = {};
  for (const [key, p] of Object.entries(spec)) {
    const v = input[key];
    if (v === undefined) {
      if (p.optional) continue;
      return null;
    }
    if (p.type === 'enum') {
      if (v === null && p.nullable) { out[key] = null; continue; }
      if (typeof v !== 'string' || !p.values.includes(v)) return null;
    } else if (p.type === 'int') {
      if (typeof v !== 'number' || !Number.isFinite(v)) return null;
      out[key] = Math.min(p.max, Math.max(p.min, Math.round(v)));
      continue;
    } else if (p.type === 'bool') {
      if (typeof v !== 'boolean') return null;
    } else if (p.type === 'id') {
      if (typeof v !== 'string' || !UUID.test(v)) return null;
    }
    out[key] = v;
  }
  return out;
}

/** The server allowlist, in the shape docs/ANALYTICS.md publishes for Agent 3's store. */
export function allowlist(): Record<string, Record<string, unknown>> {
  // `false` flags are left out so the published list stays short.
  return JSON.parse(JSON.stringify(SENT, (key, value) => ((key === 'nullable' || key === 'optional') && value === false ? undefined : value)));
}
