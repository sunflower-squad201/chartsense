import type { MissionId } from '../api/types';

export const LESSON_IDS = ['first', 'support-resistance', 'role-reversal', 'failed-breakout', 'insufficient-evidence', 'waiting'] as const satisfies readonly (MissionId | 'first')[];
export type LessonId = typeof LESSON_IDS[number];
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

function storageKey(id: LessonId) {
  return id === 'first' ? 'chartsense.first-visit' : `chartsense.lesson-done.${id}`;
}
const completedValue = (id: LessonId) => id === 'first' ? 'done' : '1';

/** Only completed lesson flags. Never read chats, transcripts, reasoning, or drawings. */
export function readCompletedLessons(storage: Pick<Storage, 'getItem'>): LessonId[] {
  return LESSON_IDS.filter((id) => {
    try { return storage.getItem(storageKey(id)) === completedValue(id); } catch { return false; }
  });
}

/** Restoring progress is additive, never erases this browser's completed work. */
export function restoreCompletedLessons(storage: Storage, ids: readonly LessonId[]): number {
  let added = 0;
  for (const id of ids) {
    try {
      const key = storageKey(id), value = completedValue(id);
      if (storage.getItem(key) !== value) { storage.setItem(key, value); added++; }
    } catch { /* Local storage may be unavailable. No cloud changes are made. */ }
  }
  return added;
}

export function readCloudCompleted(data: unknown): LessonId[] {
  if (!data || typeof data !== 'object' || !('lesson_progress' in data) || !Array.isArray(data.lesson_progress)) {
    throw new Error('Unexpected account response.');
  }
  const completed = new Set<LessonId>();
  for (const row of data.lesson_progress) {
    if (!row || typeof row !== 'object') continue;
    const { lesson_id, completed_at } = row as { lesson_id?: unknown; completed_at?: unknown };
    if (typeof completed_at === 'string' && Number.isFinite(Date.parse(completed_at)) && LESSON_IDS.includes(lesson_id as LessonId)) completed.add(lesson_id as LessonId);
  }
  return [...completed];
}

/** The only authenticated learning request: send completed lesson flags, with explicit learner action. */
export function progressBody(ids: readonly LessonId[]) {
  return { lesson_progress: [...new Set(ids)].filter((id) => LESSON_IDS.includes(id)).map((lesson_id) => ({ lesson_id, completed: true })) };
}

export async function getCloudProgress(
  accessToken: string, ids?: readonly LessonId[], fetcher: typeof fetch = fetch,
): Promise<LessonId[]> {
  if (!accessToken) throw new Error('Sign in to use saved progress.');
  const root = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetcher(`${root}/api/me/data`, {
      method: ids ? 'PUT' : 'GET', signal: controller.signal, redirect: 'error',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', ...(ids ? { 'Content-Type': 'application/json' } : {}) },
      ...(ids ? { body: JSON.stringify(progressBody(ids)) } : {}),
    });
    if (!response.ok) throw new Error(response.status === 401 ? 'Please sign in again.' : 'Saved progress is unavailable. Try again later.');
    return readCloudCompleted(await response.json());
  } finally { clearTimeout(timer); }
}
