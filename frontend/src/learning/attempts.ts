/**
 * Practice attempts. Every attempt is kept in this browser (structured facts only: no reasoning text,
 * no chat, no voice). When the learner is signed in it is also sent to POST /api/me/attempts with a
 * client_attempt_id, so a retry never creates a second row (docs/M2_CONTRACTS.md 4.5).
 *
 * A failed upload is queued here and retried once, on the next attempt, sign-in or reconnect. After
 * that it waits for the learner to press "Try again" in the progress panel.
 */
import type { Stance } from '../api/types';
import { isConceptId, isLessonId, type Assessment, type ConceptId, type LessonId } from '../catalog';
import { requestJson, statusOf, uuid, type Fetcher } from './account';
import type { AttemptRecord } from './mastery';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
export const LOG_KEY = 'chartsense.practice-attempts';
export const QUEUE_KEY = 'chartsense.attempt-queue';
const LOG_LIMIT = 60;
const QUEUE_LIMIT = 30;

export interface AttemptBody {
  client_attempt_id: string;
  scenario_id: string;
  stance: Stance;
  hints_used: number;
  concept_ids: ConceptId[];
  assessment: Assessment;
  session_id?: string;
}
export interface LocalAttempt extends AttemptRecord { lesson_id: LessonId; client_attempt_id: string; stance: Stance }
interface Queued { body: AttemptBody; tries: number }
export type SaveState = 'account' | 'browser' | 'queued';

const read = <T,>(store: Store, key: string): T[] => {
  try { const v = JSON.parse(store.getItem(key) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};
const write = (store: Store, key: string, value: unknown[]) => { try { store.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } };

/** Only well-formed rows: a hand-edited or old entry cannot inject unknown IDs into the estimate. */
export function readLocalAttempts(store: Store): LocalAttempt[] {
  return read<LocalAttempt>(store, LOG_KEY).filter((a) => a && isLessonId(a.lesson_id) && typeof a.scenario_id === 'string'
    && Array.isArray(a.concept_ids) && a.concept_ids.every(isConceptId) && ['sound', 'partial', 'unsupported'].includes(a.assessment)
    && typeof a.hints_used === 'number' && typeof a.at === 'string');
}
export const queuedCount = (store: Store) => read<Queued>(store, QUEUE_KEY).length;

/**
 * The chart the learner made their call on, `<lesson-id>:<scenario>` (Agent 3's 4.5 rule). Each lesson
 * has one decision chart this milestone: its two endings follow the same, already-made call, so they
 * are not separate scenarios (counting them would let one reading count twice).
 */
export const LESSON_SCENARIO: Record<LessonId, string> = {
  first: 'first:chart-1', 'support-resistance': 'support-resistance:chart-1', 'role-reversal': 'role-reversal:chart-1',
  'failed-breakout': 'failed-breakout:chart-1', 'insufficient-evidence': 'insufficient-evidence:chart-1', waiting: 'waiting:chart-1',
};

export function newAttempt(input: { lesson: LessonId; stance: Stance; hints: number; concepts: ConceptId[]; assessment: Assessment; sessionId?: string | null }): AttemptBody {
  return {
    client_attempt_id: uuid(), scenario_id: LESSON_SCENARIO[input.lesson], stance: input.stance,
    hints_used: Math.max(0, Math.min(100, Math.floor(input.hints))), concept_ids: [...new Set(input.concepts)], assessment: input.assessment,
    ...(input.sessionId ? { session_id: input.sessionId } : {}),
  };
}

const post = (body: AttemptBody, token: string, fetcher: Fetcher) => requestJson('/api/me/attempts', { method: 'POST', body, token }, fetcher);
/** 4xx other than 401/408/429 means the server will never accept it: do not keep retrying. */
const permanent = (e: unknown) => { const s = statusOf(e); return s !== undefined && s >= 400 && s < 500 && ![401, 408, 429].includes(s); };

export async function recordAttempt(body: AttemptBody, lesson: LessonId, deps: { store: Store; token: string | null; fetcher?: Fetcher; now?: () => Date }): Promise<SaveState> {
  const { store, token, fetcher = fetch } = deps;
  const at = (deps.now?.() ?? new Date()).toISOString();
  const log = readLocalAttempts(store);
  log.push({ lesson_id: lesson, client_attempt_id: body.client_attempt_id, scenario_id: body.scenario_id, stance: body.stance, concept_ids: body.concept_ids, assessment: body.assessment, hints_used: body.hints_used, at });
  write(store, LOG_KEY, log.slice(-LOG_LIMIT));
  if (!token) return 'browser';
  await flushQueue({ store, token, fetcher });
  try {
    await post(body, token, fetcher);
    return 'account';
  } catch (e) {
    if (permanent(e)) return 'browser';
    write(store, QUEUE_KEY, [...read<Queued>(store, QUEUE_KEY), { body, tries: 1 }].slice(-QUEUE_LIMIT));
    return 'queued';
  }
}

/**
 * Sends queued attempts. Automatic flushes retry each attempt once (`tries` < 2); `manual` retries
 * everything still waiting. Returns how many are still waiting.
 */
export async function flushQueue({ store, token, fetcher = fetch, manual = false }: { store: Store; token: string | null; fetcher?: Fetcher; manual?: boolean }): Promise<number> {
  const queue = read<Queued>(store, QUEUE_KEY);
  if (!token || !queue.length) return queue.length;
  const left: Queued[] = [];
  for (const item of queue) {
    if (!manual && item.tries >= 2) { left.push(item); continue; }
    try { await post(item.body, token, fetcher); } catch (e) { if (!permanent(e)) left.push({ body: item.body, tries: item.tries + 1 }); }
  }
  write(store, QUEUE_KEY, left);
  return left.length;
}
