/**
 * The shared catalogue (docs/M2_CONTRACTS.md section 1). One list of lesson and concept IDs for the
 * whole frontend. `catalog.test.ts` checks it against docs/catalog.json, the fixture the backend's
 * own catalogue test reads too, so the two sides cannot drift apart.
 */
import { LESSON_IDS, type LessonId } from './auth/progress';

export { LESSON_IDS, type LessonId };

export const CONCEPTS = {
  candle_reading: 'first',
  support: 'support-resistance',
  resistance: 'support-resistance',
  role_reversal: 'role-reversal',
  failed_breakout: 'failed-breakout',
  insufficient_evidence: 'insufficient-evidence',
  waiting: 'waiting',
} as const satisfies Record<string, LessonId>;
export type ConceptId = keyof typeof CONCEPTS;
export const CONCEPT_IDS = Object.keys(CONCEPTS) as ConceptId[];

export const PROFICIENCY = ['new', 'beginner', 'developing', 'unknown'] as const;
export type Proficiency = typeof PROFICIENCY[number];
export const CONFIDENCE = ['low', 'medium', 'high'] as const;
export type Confidence = typeof CONFIDENCE[number];
export const ASSESSMENT = ['sound', 'partial', 'unsupported'] as const;
export type Assessment = typeof ASSESSMENT[number];

/** Plain names a beginner reads in the progress panel. */
export const CONCEPT_NAMES: Record<ConceptId, string> = {
  candle_reading: 'Reading a candle',
  support: 'Support (a floor)',
  resistance: 'Resistance (a ceiling)',
  role_reversal: 'A level changing sides',
  failed_breakout: 'False breakouts',
  insufficient_evidence: 'Saying “I can’t tell”',
  waiting: 'Waiting for confirmation',
};

/**
 * What a practice attempt in each lesson exercises. The lesson's own concepts come first; drawing a
 * level that held before is support or resistance practice in every line lesson.
 */
export const LESSON_CONCEPTS: Record<LessonId, ConceptId[]> = {
  first: ['candle_reading'],
  'support-resistance': ['support', 'resistance'],
  'role-reversal': ['role_reversal', 'support', 'resistance'],
  'failed-breakout': ['failed_breakout', 'resistance'],
  'insufficient-evidence': ['insufficient_evidence'],
  waiting: ['waiting', 'resistance'],
};

export const isLessonId = (x: unknown): x is LessonId => typeof x === 'string' && (LESSON_IDS as readonly string[]).includes(x);
export const isConceptId = (x: unknown): x is ConceptId => typeof x === 'string' && Object.hasOwn(CONCEPTS, x);
