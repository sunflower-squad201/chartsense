import catalog from '../../../docs/catalog.json';
import analyticsDoc from '../../../docs/ANALYTICS.md?raw';
import { describe, expect, it, vi } from 'vitest';
import { allowlist, LESSON_IDS, LOCAL_ONLY, sanitize, SENT } from './taxonomy';
import { createAnalytics, INSTALL_ID_KEY, MAX_BATCH, type AnalyticsDeps, type Batch, type Event } from './track';

const SESSION = '1b4e28ba-2fa1-4d2b-883f-0016d3cca427';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
}

function setup(over: Partial<AnalyticsDeps> = {}) {
  const sent: Batch[] = [];
  const beacons: Batch[] = [];
  let n = 0;
  const deps: AnalyticsDeps = {
    enabled: true, log: false, endpoint: '/api/events', storage: memoryStorage(),
    send: vi.fn(async (_url: string, batch: Batch) => { sent.push(batch); return true; }),
    beacon: vi.fn((_url: string, batch: Batch) => { beacons.push(batch); return true; }),
    now: () => new Date('2026-12-26T10:00:00Z'),
    randomId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    flushEveryMs: 1_000_000,
    ...over,
  };
  return { a: createAnalytics(deps), deps, sent, beacons };
}

const hint: Event = { name: 'hint_requested', lesson_id: 'waiting', session_id: SESSION, phase: 'decide' };

describe('taxonomy', () => {
  it('lists the allowlist events Agent 3 seeded', () => {
    expect(Object.keys(SENT).sort()).toEqual([
      'ai_latency', 'app_opened', 'hint_requested', 'lesson_completed', 'lesson_recommended', 'lesson_started', 'onboarding_completed',
      'practice_attempted', 'progress_saved', 'recommended_lesson_opened', 'sarita_call_options_opened', 'sarita_phone_dialer_opened',
      'sarita_voice_ended', 'sarita_voice_failed', 'sarita_voice_started',
    ]);
  });

  it('uses the catalogue lesson IDs', () => {
    expect([...LESSON_IDS]).toEqual(catalog.lessons);
  });

  it('has no free-text prop type', () => {
    for (const props of Object.values(SENT)) for (const p of Object.values(props)) expect(['enum', 'int', 'bool', 'id']).toContain(p.type);
  });

  it('matches the JSON allowlist published in docs/ANALYTICS.md', () => {
    const block = analyticsDoc.match(/<!-- allowlist:start -->\s*```json\n([\s\S]*?)```\s*<!-- allowlist:end -->/);
    expect(block, 'docs/ANALYTICS.md needs the allowlist block').toBeTruthy();
    expect(JSON.parse(block![1])).toEqual(allowlist());
  });

  it('sanitize drops unknown props and rejects free text or bad values', () => {
    expect(sanitize('hint_requested', { lesson_id: 'waiting', session_id: SESSION, phase: 'mark', question: 'what is a candle' }))
      .toEqual({ lesson_id: 'waiting', session_id: SESSION, phase: 'mark' });
    expect(sanitize('hint_requested', { lesson_id: 'my lesson', session_id: SESSION, phase: 'mark' })).toBeNull();
    expect(sanitize('hint_requested', { lesson_id: 'waiting', session_id: 'user@example.com', phase: 'mark' })).toBeNull();
    expect(sanitize('hint_requested', { lesson_id: 'waiting', phase: 'mark' })).toBeNull();
    expect(sanitize('market_selected', { instrument: 'DEMO/USD' })).toBeNull();
    expect(sanitize('ai_latency', { provider: 'instructor', ms: 999_999, outcome: 'ok' })).toEqual({ provider: 'instructor', ms: 120_000, outcome: 'ok' });
    expect(sanitize('lesson_recommended', { recommendation_source: 'text', lesson_id: null, confidence: 'low', detected_language: null }))
      .toEqual({ recommendation_source: 'text', lesson_id: null, confidence: 'low', detected_language: null });
  });
});

describe('analytics client', () => {
  it('batches at most 20 events per request', async () => {
    const { a, sent } = setup();
    for (let i = 0; i < 45; i++) a.track(hint);
    await a.flush();
    expect(sent.map((b) => b.events.length)).toEqual([20, 20, 5]);
    expect(sent.every((b) => b.events.length <= MAX_BATCH)).toBe(true);
    expect(sent[0].events[0]).toEqual({ name: 'hint_requested', schema_version: 1, occurred_at: '2026-12-26T10:00:00.000Z', props: { lesson_id: 'waiting', session_id: SESSION, phase: 'decide' } });
  });

  it('keeps one random install ID in localStorage and sends no account data', async () => {
    const storage = memoryStorage();
    const { a, sent } = setup({ storage });
    a.track(hint);
    await a.flush();
    expect(storage.data[INSTALL_ID_KEY]).toBe('00000000-0000-4000-8000-000000000001');
    expect(Object.keys(sent[0])).toEqual(['install_id', 'events']);
    expect(sent[0].install_id).toBe(storage.data[INSTALL_ID_KEY]);
    expect(a.isReturning()).toBe(false);
    const again = setup({ storage });
    expect(again.a.installId()).toBe(storage.data[INSTALL_ID_KEY]);
    expect(again.a.isReturning()).toBe(true);
  });

  it('fills app_opened.returning from the install ID', async () => {
    const { a, sent } = setup({ storage: memoryStorage({ [INSTALL_ID_KEY]: SESSION }) });
    a.track({ name: 'app_opened' });
    await a.flush();
    expect(sent[0].events[0].props).toEqual({ returning: true });
  });

  it('does not send local-only interface events', async () => {
    const { a, sent } = setup();
    a.track({ name: 'market_selected', instrument: 'DEMO/USD' });
    a.track({ name: 'welcome_shown' });
    await a.flush();
    expect(sent).toEqual([]);
    expect(LOCAL_ONLY).toContain('market_selected');
  });

  it('kill switch: nothing is queued, sent or stored', async () => {
    const storage = memoryStorage();
    const { a, deps } = setup({ enabled: false, storage });
    a.track(hint);
    await a.flush();
    a.flushOnHide();
    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.beacon).not.toHaveBeenCalled();
    expect(storage.data).toEqual({});
    expect(a.installId()).toBeNull();
  });

  it('uses sendBeacon when the page hides, falling back to fetch', () => {
    const { a, beacons, sent } = setup({ beacon: vi.fn(() => false) });
    a.track(hint);
    a.flushOnHide();
    expect(beacons).toEqual([]);
    expect(sent).toHaveLength(1);
    const ok = setup();
    ok.a.track(hint);
    ok.a.flushOnHide();
    expect(ok.beacons).toHaveLength(1);
    expect(ok.a.pending()).toBe(0);
  });

  it('puts a failed batch back once and retries on the next flush', async () => {
    let fail = true;
    const sent: Batch[] = [];
    const { a } = setup({ send: vi.fn(async (_u: string, b: Batch) => { if (fail) return false; sent.push(b); return true; }) });
    a.track(hint);
    await a.flush();
    expect(a.pending()).toBe(1);
    fail = false;
    await a.flush();
    expect(sent).toHaveLength(1);
    expect(a.pending()).toBe(0);
  });

  it('drops an event whose props are invalid at runtime', async () => {
    const { a, sent } = setup();
    a.track({ name: 'hint_requested', lesson_id: 'waiting', session_id: 'not-a-uuid', phase: 'mark' });
    await a.flush();
    expect(sent).toEqual([]);
  });

  it('logs to the console in development', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { a } = setup({ log: true, enabled: false });
    a.track({ name: 'welcome_shown' });
    expect(info).toHaveBeenCalledWith('[ChartSense]', { name: 'welcome_shown', schema_version: 1 });
    info.mockRestore();
  });

  it('types reject unknown events and free-text props', () => {
    const { a } = setup({ enabled: false });
    // @ts-expect-error not in the taxonomy
    a.track({ name: 'question_asked', text: 'hello' });
    // @ts-expect-error lesson_id must be a catalogue ID
    a.track({ name: 'hint_requested', lesson_id: 'candles', session_id: SESSION, phase: 'mark' });
    expect(true).toBe(true);
  });
});
