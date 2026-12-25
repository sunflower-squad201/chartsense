import type { TrainerApi } from './types';

/**
 * Talks to the real backend. Endpoint names are a proposal for the backend team.
 * No credentials live here: speech and model keys stay on the server, and the
 * learner's session travels in an httpOnly cookie.
 */
export function createHttpApi(baseUrl: string): TrainerApi {
  const root = baseUrl.replace(/\/$/, '');
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await fetch(root + path, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path} failed with ${res.status}`);
    return (await res.json()) as T;
  }
  const s = (id: string) => `/sessions/${encodeURIComponent(id)}`;
  return {
    listMissions: () => call('GET', '/missions'),
    matchDifficulty: (text, earlier) => call('POST', '/missions/match', { text, earlier }),
    startSession: (missionId) => call('POST', '/sessions', { missionId }),
    reviewLevel: (id, price) => call('POST', `${s(id)}/level`, { price }),
    commitView: (id, view) => call('POST', `${s(id)}/view`, view),
    uncoverNext: (id) => call('POST', `${s(id)}/uncover`, {}),
    answerCheckIn: (id, answer) => call('POST', `${s(id)}/check-in`, { answer }),
    hint: (id, phase, step) => call('POST', `${s(id)}/hint`, { phase, step }),
    ask: (id, question) => call('POST', `${s(id)}/ask`, { question }),
    replyLanguages: () => call('GET', '/languages'),
    translate: (texts, to) => call('POST', '/translate', { texts, to }),
    summarise: (id) => call('GET', `${s(id)}/summary`),
    startOtherEnding: (id) => call('POST', `${s(id)}/other-ending`, {}),
  };
}
