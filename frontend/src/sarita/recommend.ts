/**
 * Conversation → lesson handoff (docs/M2_CONTRACTS.md sections 2 and 4.3).
 * The turns live in memory only and are sent once, after the learner has seen the disclosure.
 * The response is validated again here, against the same catalogue: an unknown lesson becomes
 * "no recommendation", never a broken link.
 */
import { CONFIDENCE, PROFICIENCY, isConceptId, isLessonId, type Confidence, type ConceptId, type LessonId, type Proficiency } from '../catalog';
import { languages } from '../language/languages';
import { requestJson, type Fetcher } from '../learning/account';

export interface Turn { role: 'learner' | 'sarita'; text: string }
export interface Recommendation {
  schema_version: 1;
  detected_language: string | null;
  topics_discussed: ConceptId[];
  learner_proficiency: Proficiency;
  recommended_lesson: LessonId | null;
  practice_concepts: ConceptId[];
  confidence: Confidence;
  reason: string;
}

export const DISCLOSURE = 'To suggest a lesson, ChartSense sends the last part of this conversation to Sarvam. It is not saved.';
export const MAX_TURNS = 12;
export const MAX_TURN_CHARS = 600;

/** The last 12 non-empty turns, each cut to 600 characters (by code point, so no broken letters). */
export function trimTurns(turns: readonly Turn[]): Turn[] {
  return turns
    .filter((t) => (t.role === 'learner' || t.role === 'sarita') && typeof t.text === 'string' && t.text.trim())
    .slice(-MAX_TURNS)
    .map((t) => ({ role: t.role, text: [...t.text.trim()].slice(0, MAX_TURN_CHARS).join('') }));
}

const concepts = (x: unknown, max: number): ConceptId[] => (Array.isArray(x) ? [...new Set(x.filter(isConceptId))].slice(0, max) : []);
const oneOf = <T extends string>(list: readonly T[], x: unknown, fallback: T): T => (list.includes(x as T) ? (x as T) : fallback);

/** Mirrors the shared validator. Anything malformed degrades to a safe value instead of throwing. */
export function validateRecommendation(raw: unknown): Recommendation {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const reason = typeof r.reason === 'string' ? [...r.reason.replace(/\s+/g, ' ').trim()].slice(0, 160).join('') : '';
  const lesson = isLessonId(r.recommended_lesson) ? r.recommended_lesson : null;
  return {
    schema_version: 1,
    detected_language: typeof r.detected_language === 'string' && languages.some((l) => l.code === r.detected_language) ? r.detected_language : null,
    topics_discussed: concepts(r.topics_discussed, 7),
    learner_proficiency: oneOf(PROFICIENCY, r.learner_proficiency, 'unknown'),
    recommended_lesson: lesson,
    practice_concepts: concepts(r.practice_concepts, 3),
    confidence: lesson ? oneOf(CONFIDENCE, r.confidence, 'low') : 'low',
    reason: lesson ? reason : '',
  };
}

/** `headers`: X-ChartSense-Guest always, plus the Supabase bearer when signed in (same as voice issuance). */
export async function requestRecommendation(turns: readonly Turn[], language: string | null, lessonContext: LessonId | null, headers: Record<string, string>, fetcher: Fetcher = fetch): Promise<Recommendation> {
  const body = { turns: trimTurns(turns), language, lesson_context: lessonContext };
  return validateRecommendation(await requestJson('/api/sarita/recommend', { method: 'POST', body, headers }, fetcher, 30_000));
}

/**
 * PREVIEW ONLY (development builds without a voice configuration). Keyword rules standing in for
 * /api/sarita/recommend, so the handoff can be seen. Labelled in the UI; never used in production.
 */
export function previewRecommendation(turns: readonly Turn[]): Recommendation {
  const said = turns.filter((t) => t.role === 'learner').map((t) => t.text).join(' ').toLowerCase();
  const rules: [RegExp, LessonId, ConceptId[], string][] = [
    [/fake|false|trap|breakout/, 'failed-breakout', ['failed_breakout'], 'Asked about moves through a level that did not last.'],
    [/floor|ceiling|support|resist|level|stop/, 'support-resistance', ['support', 'resistance'], 'Asked what a floor or ceiling means on a chart.'],
    [/wait|early|rush|timing/, 'waiting', ['waiting'], 'Asked about when to act and what to wait for.'],
    [/confus|messy|random|sure/, 'insufficient-evidence', ['insufficient_evidence'], 'Found some charts too messy to read.'],
    [/candle|bar|start|new/, 'first', ['candle_reading'], 'Is new to charts and asked how to read one.'],
  ];
  const hit = rules.find(([re]) => re.test(said));
  return validateRecommendation(hit
    ? { recommended_lesson: hit[1], topics_discussed: hit[2], practice_concepts: hit[2], confidence: 'medium', learner_proficiency: 'beginner', reason: hit[3] }
    : { recommended_lesson: null });
}
