import { describe, expect, it, vi } from 'vitest';
import { assess, statedReason } from './assess';
import { estimate, evidence, readServerMastery, type AttemptRecord } from './mastery';
import { flushQueue, newAttempt, queuedCount, readLocalAttempts, recordAttempt, LOG_KEY, QUEUE_KEY } from './attempts';
import { finishLearningSession, startLearningSession } from './sessions';

const memory = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

describe('assessment rules (section 7), independent of the ending', () => {
  it('does not mistake grounded lines and arbitrary text for independent assessment', () => {
    for (const lesson of ['support-resistance', 'role-reversal', 'failed-breakout'] as const) {
      expect(assess({ lesson, stance: 'holds', lineGrounded: true, reason: 'it bounced twice here' })).toBe('partial');
      expect(assess({ lesson, stance: 'breaks', lineGrounded: true, reason: '' })).toBe('partial');
      expect(assess({ lesson, stance: 'holds', lineGrounded: false, reason: 'it bounced twice here' })).toBe('partial');
      expect(assess({ lesson, stance: 'holds', lineGrounded: false, reason: '' })).toBe('unsupported');
      expect(assess({ lesson, stance: 'unsure', lineGrounded: true, reason: 'no idea really' })).toBe('partial');
    }
  });
  it('rewards "not enough to tell" on the messy chart', () => {
    expect(assess({ lesson: 'insufficient-evidence', stance: 'unsure', lineGrounded: null, reason: '' })).toBe('partial');
    expect(assess({ lesson: 'insufficient-evidence', stance: 'holds', lineGrounded: null, reason: '' })).toBe('unsupported');
    expect(assess({ lesson: 'insufficient-evidence', stance: 'breaks', lineGrounded: null, reason: 'it went down a lot' })).toBe('partial');
  });
  it('rewards choosing to wait, not acting now', () => {
    expect(assess({ lesson: 'waiting', stance: 'breaks', lineGrounded: true, reason: '' })).toBe('partial');
    expect(assess({ lesson: 'waiting', stance: 'holds', lineGrounded: true, reason: '' })).toBe('partial');
    expect(assess({ lesson: 'waiting', stance: 'breaks', lineGrounded: false, reason: '' })).toBe('partial');
    expect(assess({ lesson: 'waiting', stance: 'unsure', lineGrounded: true, reason: 'act now' })).toBe('unsupported');
  });
  it('never rewards unrelated text with a sound assessment', () => {
    expect(assess({ lesson: 'support-resistance', stance: 'holds', lineGrounded: true, reason: 'purple elephant' })).toBe('partial');
    expect(assess({ lesson: 'waiting', stance: 'holds', lineGrounded: true, reason: '' })).toBe('partial');
  });
  it('counts a reason by words or length, in any script', () => {
    expect(statedReason('ok')).toBe(false);
    expect(statedReason('bounced twice')).toBe(true);
    expect(statedReason('दो बार रुका')).toBe(true);
  });
});

const at = (n: number) => new Date(Date.UTC(2027, 0, 1, 0, n)).toISOString();
const a = (scenario: string, assessment: AttemptRecord['assessment'], hints: number, n: number): AttemptRecord => ({ scenario_id: scenario, concept_ids: ['support'], assessment, hints_used: hints, at: at(n) });

describe('mastery estimate (section 7)', () => {
  it('walks through the four statuses with evidence', () => {
    expect(estimate('support', []).status).toBe('not_started');
    expect(estimate('support', [a('s1', 'partial', 0, 1)]).status).toBe('practising');
    expect(estimate('support', [a('s1', 'sound', 0, 1)]).status).toBe('developing');
    const two = estimate('support', [a('s1', 'sound', 1, 1), a('s2', 'sound', 0, 2)]);
    expect(two).toMatchObject({ status: 'demonstrated', soundScenarios: 2, hints: 1 });
    expect(evidence(two)).toBe('2 different charts read soundly, 1 hint used (2 attempts).');
  });
  it('needs two different charts, not the same chart twice', () => {
    expect(estimate('support', [a('s1', 'sound', 0, 1), a('s1', 'sound', 0, 2)]).status).toBe('developing');
  });
  it('does not count sound readings that needed more than one hint', () => {
    const e = estimate('support', [a('s1', 'sound', 0, 1), a('s2', 'sound', 3, 2)]);
    expect(e.status).toBe('developing');
    expect(e.soundScenarios).toBe(1);
  });
  it('drops back when the most recent attempt is unsupported', () => {
    expect(estimate('support', [a('s1', 'sound', 0, 1), a('s2', 'sound', 0, 2), a('s3', 'unsupported', 0, 3)]).status).toBe('developing');
  });
  it('ignores attempts for other concepts', () => {
    expect(estimate('waiting', [a('s1', 'sound', 0, 1)]).status).toBe('not_started');
  });
  it('accepts only known concepts and statuses from the server', () => {
    expect(readServerMastery({ mastery: [{ concept_id: 'support', status: 'developing', attempts: 2, sound_scenarios: 1 }, { concept_id: 'x', status: 'developing' }, { concept_id: 'waiting', status: 'expert' }] }))
      .toEqual([{ concept: 'support', status: 'developing', attempts: 2, soundScenarios: 1, hints: 0 }]);
    expect(readServerMastery({ lesson_progress: [] })).toBeNull();
  });
});

describe('practice attempts', () => {
  const body = () => newAttempt({ lesson: 'support-resistance', stance: 'holds', hints: 1, concepts: ['support', 'resistance', 'support'], assessment: 'sound', sessionId: 's-1' });

  it('builds the 4.5 body with a UUID and no free text', () => {
    const b = body();
    expect(b.client_attempt_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(b.scenario_id).toMatch(/^[A-Za-z0-9][A-Za-z0-9_:/.-]*$/);
    expect(b).toMatchObject({ scenario_id: 'support-resistance:chart-1', stance: 'holds', hints_used: 1, concept_ids: ['support', 'resistance'], assessment: 'sound', session_id: 's-1' });
    expect(Object.keys(b).sort()).toEqual(['assessment', 'client_attempt_id', 'concept_ids', 'hints_used', 'scenario_id', 'session_id', 'stance']);
  });
  it('keeps a guest attempt in this browser only', async () => {
    const store = memory();
    const fetcher = vi.fn();
    expect(await recordAttempt(body(), 'support-resistance', { store, token: null, fetcher })).toBe('browser');
    expect(fetcher).not.toHaveBeenCalled();
    expect(readLocalAttempts(store)).toHaveLength(1);
  });
  it('saves to the account when signed in', async () => {
    const store = memory();
    const fetcher = vi.fn(async () => res(201, { id: 'x' }));
    const b = body();
    expect(await recordAttempt(b, 'support-resistance', { store, token: 'jwt', fetcher })).toBe('account');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/me/attempts');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    expect(JSON.parse(init.body as string)).toEqual(b);
  });
  it('queues a failed save, retries it once automatically, then waits for the learner', async () => {
    const store = memory();
    const down = vi.fn(async () => res(503));
    expect(await recordAttempt(body(), 'support-resistance', { store, token: 'jwt', fetcher: down })).toBe('queued');
    expect(queuedCount(store)).toBe(1);
    expect(await flushQueue({ store, token: 'jwt', fetcher: down })).toBe(1);
    expect(down).toHaveBeenCalledTimes(2);
    expect(await flushQueue({ store, token: 'jwt', fetcher: down })).toBe(1);
    expect(down).toHaveBeenCalledTimes(2);
    const up = vi.fn(async () => res(201));
    expect(await flushQueue({ store, token: 'jwt', fetcher: up, manual: true })).toBe(0);
    expect(up).toHaveBeenCalledOnce();
    expect(JSON.parse(store.m.get(QUEUE_KEY)!)).toEqual([]);
  });
  it('resends the same client_attempt_id, so a retry cannot double count', async () => {
    const store = memory();
    const b = body();
    await recordAttempt(b, 'support-resistance', { store, token: 'jwt', fetcher: vi.fn(async () => res(500)) });
    const up = vi.fn(async () => res(201));
    await flushQueue({ store, token: 'jwt', fetcher: up });
    expect(JSON.parse((up.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).client_attempt_id).toBe(b.client_attempt_id);
  });
  it('does not queue an attempt the server rejected as invalid', async () => {
    const store = memory();
    expect(await recordAttempt(body(), 'support-resistance', { store, token: 'jwt', fetcher: vi.fn(async () => res(422)) })).toBe('browser');
    expect(queuedCount(store)).toBe(0);
  });
  it('ignores malformed local rows', () => {
    const store = memory();
    store.setItem(LOG_KEY, JSON.stringify([{ lesson_id: 'hack', concept_ids: ['support'] }, { lesson_id: 'waiting', scenario_id: 'waiting', concept_ids: ['nope'], assessment: 'sound', hints_used: 0, at: at(1) }]));
    expect(readLocalAttempts(store)).toEqual([]);
  });
});

describe('learning sessions (4.5)', () => {
  it('starts and finishes a session for a signed-in learner', async () => {
    const fetcher = vi.fn(async () => res(201, { id: 'sess-1' }));
    expect(await startLearningSession('waiting', 'sarita_voice', 'rec-1', fetcher, 'jwt')).toBe('sess-1');
    expect(JSON.parse((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ lesson_id: 'waiting', source: 'sarita_voice', recommendation_id: 'rec-1' });
    await finishLearningSession('sess-1', true, fetcher, 'jwt');
    const [url, init] = fetcher.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('/api/me/sessions/sess-1');
    expect(init.method).toBe('PATCH');
    // Matches backend SessionFinish (extra fields forbidden).
    expect(JSON.parse(init.body as string)).toEqual({ status: 'completed' });
    await finishLearningSession('sess-1', false, fetcher, 'jwt');
    expect(JSON.parse((fetcher.mock.calls[2] as unknown as [string, RequestInit])[1].body as string)).toEqual({ status: 'abandoned' });
  });
  it('sends nothing for a guest and never throws', async () => {
    const fetcher = vi.fn(async () => res(500));
    expect(await startLearningSession('waiting', 'home', null, fetcher, null)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(await startLearningSession('waiting', 'home', null, fetcher, 'jwt')).toBeNull();
  });
});
