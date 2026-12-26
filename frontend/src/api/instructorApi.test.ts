import { describe, expect, it, vi } from 'vitest';
import { createInstructorClient, createLiveServices, type InstructorContext, type LiveServices } from './instructorApi';
import { createMockApi } from './mockApi';
import { ceilingEndings, ceilingHistory, CEILING_FROM, reversalEndings, reversalHistory } from '../mock/series';
import { turnsNear } from '../mock/coach';

const services = (over: Partial<LiveServices> = {}): LiveServices => ({
  transcribe: vi.fn().mockResolvedValue({ transcript: 'hello' }),
  speak: vi.fn().mockResolvedValue(new Blob()),
  ask: vi.fn().mockResolvedValue('From Sarvam'),
  translate: vi.fn(async (texts: string[], to: string) => texts.map((x) => `[${to}] ${x}`)),
  languages: vi.fn().mockResolvedValue(['en-IN', 'hi-IN', 'ta-IN']),
  detect: vi.fn().mockResolvedValue('ta-IN'),
  ...over,
});
const context: InstructorContext = { lesson: 'x', visible_candles: [], learner_level: null, learner_stance: null, days_uncovered_since_call: 0 };

describe('instructor client', () => {
  it('posts the question and context and returns the trimmed reply', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ reply: '  Hello  ' }), { status: 200 }));
    await expect(createInstructorClient('https://example.test/', fetcher)('Why?', context)).resolves.toBe('Hello');
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://example.test/instructor');
    expect(JSON.parse(init.body)).toEqual({ message: 'Why?', context });
  });
  it('rejects on HTTP errors and malformed replies', async () => {
    const failing = vi.fn().mockResolvedValue(new Response('{}', { status: 503 }));
    await expect(createInstructorClient('', failing)('Why?', context)).rejects.toThrow('503');
    const odd = vi.fn().mockResolvedValue(new Response(JSON.stringify({ reply: 3 }), { status: 200 }));
    await expect(createInstructorClient('', odd)('Why?', context)).rejects.toThrow('unexpected');
  });
});

describe('lesson questions with the live instructor', () => {
  it('sends only uncovered days and the learner call, never hidden ones', async () => {
    const live = services();
    const api = createMockApi(0, live);
    const s = await api.startSession('role-reversal');
    await api.reviewLevel(s.id, 412);
    await api.commitView(s.id, { stance: 'holds', reason: '' });
    await api.uncoverNext(s.id);
    await expect(api.ask(s.id, 'Why does the line matter?')).resolves.toMatchObject({ text: 'From Sarvam', language: 'ta-IN' });
    const sent: InstructorContext = vi.mocked(live.ask).mock.calls[0][1];
    const lastSeen = reversalEndings.held[0].index;
    expect(sent.visible_candles.at(-1)!.day).toBe(lastSeen);
    expect(sent.visible_candles.every((c) => c.day <= lastSeen)).toBe(true);
    expect(sent.visible_candles.length).toBeLessThanOrEqual(40);
    expect(sent).toMatchObject({ learner_level: 412, learner_stance: 'holds', days_uncovered_since_call: 1 });
    expect(reversalHistory.length).toBeLessThan(lastSeen + 1);
  });
  it('falls back to the scripted answer when the backend fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createMockApi(0, services({ ask: vi.fn().mockRejectedValue(new Error('down')), detect: vi.fn().mockRejectedValue(new Error('down')) }));
    const s = await api.startSession('role-reversal');
    const r = await api.ask(s.id, 'What is a candle?');
    expect(r.text).toContain('Each bar is one day');
    expect(r.language).toBe('en-IN');
  });
});

describe('languages through Sarvam', () => {
  it('lists the backend languages and falls back to English and Hindi', async () => {
    await expect(createMockApi(0, services()).replyLanguages()).resolves.toEqual(['en-IN', 'hi-IN', 'ta-IN']);
    const down = createMockApi(0, services({ languages: vi.fn().mockRejectedValue(new Error('down')) }));
    await expect(down.replyLanguages()).resolves.toEqual(['en-IN', 'hi-IN']);
  });
  it('keeps hand-written Hindi and sends only the rest to Sarvam', async () => {
    const live = services();
    const out = await createMockApi(0, live).translate(['Play', 'Something new'], 'hi-IN');
    expect(out).toEqual(['चलाएँ', '[hi-IN] Something new']);
    expect(live.translate).toHaveBeenCalledWith(['Something new'], 'hi-IN');
  });
  it('translates other languages and shows English if Sarvam fails', async () => {
    await expect(createMockApi(0, services()).translate(['Play'], 'ta-IN')).resolves.toEqual(['[ta-IN] Play']);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const down = createMockApi(0, services({ translate: vi.fn().mockRejectedValue(new Error('down')) }));
    await expect(down.translate(['Play'], 'ta-IN')).resolves.toEqual(['Play']);
  });
  it('answers a question typed on the home screen and still suggests a lesson', async () => {
    const r = await createMockApi(0, services({ detect: vi.fn().mockResolvedValue('en-IN') })).matchDifficulty('What is a candle');
    expect(r).toMatchObject({ answer: 'From Sarvam', language: 'en-IN', missionId: 'support-resistance' });
  });
});

describe('the invisible ceiling lesson', () => {
  it('is valid OHLC and stops three times near 110 before the learner takes over', () => {
    for (const c of [...ceilingHistory, ...ceilingEndings.held, ...ceilingEndings.gaveWay]) {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
    }
    expect(turnsNear(ceilingHistory, 110).map((i) => i - CEILING_FROM)).toEqual([13, 27, 41]);
    expect(ceilingHistory.at(-1)!.close).toBeLessThan(110);
  });
  it('has endings that share four days, then turn down or break through', () => {
    expect(ceilingEndings.held.slice(0, 4)).toEqual(ceilingEndings.gaveWay.slice(0, 4));
    expect(ceilingEndings.held.at(-1)!.close).toBeLessThan(110);
    expect(ceilingEndings.gaveWay.at(-1)!.close).toBeGreaterThan(110);
  });
  it('plays end to end: line, call, uncover, summary', async () => {
    const api = createMockApi(0);
    const s = await api.startSession('support-resistance');
    expect(s.history).toBe(ceilingHistory);
    expect(s.lesson.at(-1)!.shown).toBe(ceilingHistory.length);
    expect((await api.reviewLevel(s.id, 99)).grounded).toBe(false);
    expect((await api.reviewLevel(s.id, 110)).grounded).toBe(true);
    await api.commitView(s.id, { stance: 'holds', reason: '' });
    let left = s.covered;
    while (left > 0) left = (await api.uncoverNext(s.id)).remaining;
    expect((await api.summarise(s.id)).happened).toContain('did what you predicted');
    await api.startOtherEnding(s.id);
    left = s.covered;
    const checkIns = [];
    while (left > 0) { const u = await api.uncoverNext(s.id); left = u.remaining; if (u.checkIn) checkIns.push(u.checkIn); }
    expect(checkIns.length).toBeGreaterThan(0);
    expect((await api.summarise(s.id)).happened).toContain('opposite');
  });
  it('rejects a lesson that does not exist', async () => {
    await expect(createMockApi(0).startSession('nope' as never)).rejects.toThrow('not built');
  });
});

describe('contexts fit the backend limits', () => {
  it('keeps every lesson description within 1,500 characters, even deep into a chat', async () => {
    const live = { ask: vi.fn().mockResolvedValue('ok'), translate: vi.fn(), languages: vi.fn(), detect: vi.fn().mockResolvedValue('en-IN'), transcribe: vi.fn(), speak: vi.fn() };
    const api = createMockApi(0, live);
    await api.matchDifficulty('What is a candle');
    await api.matchDifficulty('and the wicks?', Array.from({ length: 6 }, () => ({ question: 'q'.repeat(900), answer: 'a'.repeat(900) })));
    for (const id of ['role-reversal', 'support-resistance'] as const) await api.ask((await api.startSession(id)).id, 'why?');
    for (const [, ctx] of live.ask.mock.calls) {
      expect((ctx as InstructorContext).lesson.length).toBeLessThanOrEqual(1500);
      expect((ctx as InstructorContext).visible_candles.length).toBeLessThanOrEqual(60);
    }
    expect(live.ask).toHaveBeenCalledTimes(4);
  });
});

describe('speech to text', () => {
  it('posts the recorded audio as-is and returns the transcript and language', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ transcript: 'कैंडल क्या है', language: 'hi-IN' }), { status: 200 }));
    const audio = new Blob([new Uint8Array(2000)], { type: 'audio/webm;codecs=opus' });
    const out = await createLiveServices('', fetcher as unknown as typeof fetch).transcribe(audio);
    expect(out).toEqual({ transcript: 'कैंडल क्या है', language: 'hi-IN' });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/transcribe');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('audio/webm;codecs=opus');
    expect(init.body).toBe(audio);
  });
  it('passes a language hint only when given, and fails loudly on errors', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 502 }));
    const live = createLiveServices('', fetcher as unknown as typeof fetch);
    await expect(live.transcribe(new Blob(['x'], { type: 'audio/webm' }), 'ta-IN')).rejects.toThrow('HTTP 502');
    expect((fetcher.mock.calls[0] as unknown as [string])[0]).toBe('/api/transcribe?language=ta-IN');
  });
});

describe('home chat follow-ups', () => {
  it('sends the last two exchanges with a follow-up question', async () => {
    const live = services();
    const api = createMockApi(0, live);
    await api.matchDifficulty('and the thin lines?', [
      { question: 'first', answer: 'one' }, { question: 'What is a candle', answer: 'A candle shows one day of price.' }, { question: 'Why green?', answer: 'Price closed higher.' },
    ]);
    const lesson = ((live.ask as ReturnType<typeof vi.fn>).mock.calls[0][1] as InstructorContext).lesson;
    expect(lesson).toContain('A candle shows one day of price.');
    expect(lesson).toContain('Price closed higher.');
    expect(lesson).not.toContain('Learner: first');
  });
});
