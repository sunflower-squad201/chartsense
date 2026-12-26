/**
 * Learning sessions and recommendation decisions, for signed-in learners only (docs/M2_CONTRACTS.md 4.5).
 * Guests send nothing. Every call is best-effort: a failure never interrupts the lesson.
 *
 * Request shapes the contract leaves open are pinned here, in one place, for Agent 3 to confirm:
 *   POST  /api/me/sessions            { lesson_id, source, recommendation_id? }  → { id }
 *   PATCH /api/me/sessions/{id}       { status: completed | abandoned }           → any
 *   POST  /api/me/recommendations     { ...section 2 object, accepted }           → { id }
 */
import type { LessonId } from '../catalog';
import { accessToken, requestJson, type Fetcher } from './account';
import type { Recommendation } from '../sarita/recommend';

export type SessionSource = 'home' | 'sarita_voice' | 'sarita_phone' | 'lesson_list' | 'market';
export const SESSION_SOURCES: readonly SessionSource[] = ['home', 'sarita_voice', 'sarita_phone', 'lesson_list', 'market'];

const idOf = (x: unknown) => (x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string' ? (x as { id: string }).id : null);

export async function startLearningSession(lesson: LessonId, source: SessionSource, recommendationId?: string | null, fetcher: Fetcher = fetch, token?: string | null): Promise<string | null> {
  const t = token === undefined ? await accessToken() : token;
  if (!t) return null;
  try {
    return idOf(await requestJson('/api/me/sessions', { method: 'POST', token: t, body: { lesson_id: lesson, source, ...(recommendationId ? { recommendation_id: recommendationId } : {}) } }, fetcher));
  } catch { return null; }
}

export async function finishLearningSession(id: string | null, completed: boolean, fetcher: Fetcher = fetch, token?: string | null): Promise<void> {
  if (!id) return;
  const t = token === undefined ? await accessToken() : token;
  if (!t) return;
  try { await requestJson(`/api/me/sessions/${encodeURIComponent(id)}`, { method: 'PATCH', token: t, body: { status: completed ? 'completed' : 'abandoned' } }, fetcher); } catch { /* best effort */ }
}

export async function saveRecommendationDecision(rec: Recommendation, accepted: boolean, fetcher: Fetcher = fetch, token?: string | null): Promise<string | null> {
  const t = token === undefined ? await accessToken() : token;
  if (!t) return null;
  try { return idOf(await requestJson('/api/me/recommendations', { method: 'POST', token: t, body: { ...rec, accepted } }, fetcher)); } catch { return null; }
}
