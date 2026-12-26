import { describe, expect, it, vi } from 'vitest';
import { previewRecommendation, requestRecommendation, trimTurns, validateRecommendation } from './recommend';
import { getCapabilities, guestToken, readCapabilities, resetCapabilitiesForTests, voiceHeaders, GUEST_KEY } from './session';

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const memory = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('recommendation validation (section 2), in the browser too', () => {
  it('keeps a valid recommendation', () => {
    const r = { schema_version: 1, detected_language: 'hi-IN', topics_discussed: ['support', 'resistance'], learner_proficiency: 'beginner', recommended_lesson: 'support-resistance', practice_concepts: ['support'], confidence: 'medium', reason: 'Asked what a floor means on a chart.' };
    expect(validateRecommendation(r)).toEqual(r);
  });
  it('turns an unknown lesson into no recommendation, never a link', () => {
    const r = validateRecommendation({ recommended_lesson: 'buy-signals', confidence: 'high', reason: 'x' });
    expect(r.recommended_lesson).toBeNull();
    expect(r.confidence).toBe('low');
    expect(r.reason).toBe('');
  });
  it('drops unknown concepts, duplicates, bad enums and over-long text', () => {
    const r = validateRecommendation({
      recommended_lesson: 'waiting', topics_discussed: ['waiting', 'waiting', 'astrology', 7], practice_concepts: ['support', 'resistance', 'waiting', 'role_reversal'],
      learner_proficiency: 'expert', confidence: 'certain', detected_language: 'xx-YY', reason: 'a'.repeat(400),
    });
    expect(r.topics_discussed).toEqual(['waiting']);
    expect(r.practice_concepts).toHaveLength(3);
    expect(r.learner_proficiency).toBe('unknown');
    expect(r.confidence).toBe('low');
    expect(r.detected_language).toBeNull();
    expect(r.reason).toHaveLength(160);
  });
  it('survives garbage', () => {
    for (const x of [null, undefined, 'lesson', 42, []]) expect(validateRecommendation(x).recommended_lesson).toBeNull();
  });
});

describe('sending the conversation (4.3)', () => {
  it('sends at most 12 turns of at most 600 characters, and nothing empty', () => {
    const turns = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'sarita' as const : 'learner' as const, text: i === 19 ? 'x'.repeat(900) : `turn ${i}` }));
    turns.push({ role: 'learner', text: '   ' });
    const out = trimTurns(turns);
    expect(out).toHaveLength(12);
    expect(out[0].text).toBe('turn 8');
    expect(out[11].text).toHaveLength(600);
  });
  it('posts to /api/sarita/recommend and validates the reply', async () => {
    const fetcher = vi.fn(async () => ok({ recommended_lesson: 'not-a-lesson' }));
    const r = await requestRecommendation([{ role: 'learner', text: 'hi' }], 'hi-IN', 'waiting', { 'X-ChartSense-Guest': 'g', Authorization: 'Bearer t' }, fetcher);
    expect(r.recommended_lesson).toBeNull();
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/sarita/recommend');
    expect(init.headers).toMatchObject({ 'X-ChartSense-Guest': 'g', Authorization: 'Bearer t' });
    expect(JSON.parse(init.body as string)).toEqual({ turns: [{ role: 'learner', text: 'hi' }], language: 'hi-IN', lesson_context: 'waiting' });
  });
  it('the preview recommender only returns catalogue lessons, or none', () => {
    expect(previewRecommendation([{ role: 'learner', text: 'Is that a floor?' }]).recommended_lesson).toBe('support-resistance');
    expect(previewRecommendation([{ role: 'learner', text: 'hello' }]).recommended_lesson).toBeNull();
  });
});

describe('voice session prerequisites (4.2, 4.4)', () => {
  it('reads capabilities defensively and caches them', async () => {
    expect(readCapabilities({ browser_voice: 'yes', limits: { max_seconds: -1 } })).toMatchObject({ browser_voice: false, limits: { max_seconds: 480 } });
    resetCapabilitiesForTests();
    const fetcher = vi.fn(async () => ok({ browser_voice: true, phone: true, limits: { per_identity_per_day: 3, max_seconds: 300 } }));
    expect((await getCapabilities(fetcher)).limits.max_seconds).toBe(300);
    await getCapabilities(fetcher);
    expect(fetcher).toHaveBeenCalledOnce();
    resetCapabilitiesForTests();
    expect((await getCapabilities(async () => { throw new TypeError('offline'); })).browser_voice).toBe(false);
    resetCapabilitiesForTests();
  });
  it('stores the guest token and reuses it until close to expiry', async () => {
    const store = memory();
    const fetcher = vi.fn(async () => ok({ guest_token: 'abc', expires_at: '2027-01-30T00:00:00Z' }));
    const now = Date.parse('2027-01-01T00:00:00Z');
    expect(await guestToken(store, fetcher, now)).toBe('abc');
    expect(await guestToken(store, fetcher, now)).toBe('abc');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.parse(store.m.get(GUEST_KEY)!).guest_token).toBe('abc');
    await guestToken(store, fetcher, Date.parse('2027-01-29T12:00:00Z'));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('sends the guest token always and the bearer only when signed in', async () => {
    const store = memory();
    const fetcher = vi.fn(async () => ok({ guest_token: 'g', expires_at: '2999-01-01T00:00:00Z' }));
    expect(await voiceHeaders(store, fetcher, null)).toEqual({ 'X-ChartSense-Guest': 'g' });
    expect(await voiceHeaders(store, fetcher, 'jwt')).toEqual({ 'X-ChartSense-Guest': 'g', Authorization: 'Bearer jwt' });
  });
});
