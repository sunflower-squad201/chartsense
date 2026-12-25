import { describe, expect, it, vi } from 'vitest';
import { createInstructorClient, type InstructorContext } from './instructorApi';
import { createMockApi } from './mockApi';
import { reversalEndings, reversalHistory } from '../mock/series';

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
    const live = vi.fn().mockResolvedValue('From Sarvam');
    const api = createMockApi(0, live);
    const s = await api.startSession('role-reversal');
    await api.reviewLevel(s.id, 412);
    await api.commitView(s.id, { stance: 'holds', reason: '' });
    await api.uncoverNext(s.id);
    await expect(api.ask(s.id, 'Why does the line matter?')).resolves.toMatchObject({ text: 'From Sarvam' });
    const sent: InstructorContext = live.mock.calls[0][1];
    const lastSeen = reversalEndings.held[0].index;
    expect(sent.visible_candles.at(-1)!.day).toBe(lastSeen);
    expect(sent.visible_candles.every((c) => c.day <= lastSeen)).toBe(true);
    expect(sent.visible_candles.length).toBeLessThanOrEqual(40);
    expect(sent).toMatchObject({ learner_level: 412, learner_stance: 'holds', days_uncovered_since_call: 1 });
    expect(reversalHistory.length).toBeLessThan(lastSeen + 1);
  });
  it('falls back to the scripted answer when the backend fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createMockApi(0, vi.fn().mockRejectedValue(new Error('down')));
    const s = await api.startSession('role-reversal');
    const r = await api.ask(s.id, 'What is a candle?');
    expect(r.text).toContain('Each bar is one day');
  });
});
