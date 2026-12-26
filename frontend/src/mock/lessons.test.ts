import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mockApi';
import type { MissionId, Stance } from '../api/types';
import { turnsNear } from './coach';
import { lessons } from './lessons';

const ids = Object.keys(lessons) as MissionId[];
async function finish(id: MissionId, stance: Stance) {
  const api = createMockApi(0), s = await api.startSession(id), script = lessons[id]!;
  if (s.line) expect((await api.reviewLevel(s.id, script.level)).grounded).toBe(true);
  await api.commitView(s.id, { stance, reason: '' });
  const asked: string[] = [];
  for (let i = 0; i < s.covered; i++) { const r = await api.uncoverNext(s.id); if (r.checkIn) asked.push(r.checkIn.text); }
  return { asked, summary: await api.summarise(s.id), api, s };
}

describe('every lesson', () => {
  it.each(ids)('%s has sound prices and endings that start the same', (id) => {
    const l = lessons[id]!;
    for (const c of [...l.history, ...l.endings.held, ...l.endings.gaveWay]) {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      expect(c.high).toBeLessThan(l.priceRange.max + 60);
    }
    expect(l.endings.held).toHaveLength(l.endings.gaveWay.length);
    expect(l.endings.held.slice(0, 3)).toEqual(l.endings.gaveWay.slice(0, 3));
    expect(l.lesson.every((b, i) => b.shown <= l.history.length && (!i || b.shown >= l.lesson[i - 1].shown))).toBe(true);
  });
});

describe('the false breakout', () => {
  const l = lessons['failed-breakout']!;
  it('pushes above the line at 3, then ends back under it, as its words say', () => {
    expect(turnsNear(l.history, 80).length).toBeGreaterThanOrEqual(2);
    expect(l.history[l.marks[0].day].high).toBeCloseTo(80, 0);
    const third = l.lesson[1].marks![2].day;
    expect(l.history[third].close).toBeGreaterThan(80);
    expect(l.history[l.lesson[2].shown - 1].close).toBeLessThan(80);
    expect(l.history.at(-1)!.close).toBeGreaterThan(80);
  });
  it('falls back first, then shows the other ending', async () => {
    const { summary, api, s } = await finish('failed-breakout', 'breaks');
    expect(summary.happened).toMatch(/^It did what you predicted/);
    await api.startOtherEnding(s.id);
    for (let i = 0; i < s.covered; i++) await api.uncoverNext(s.id);
    expect((await api.summarise(s.id)).happened).toMatch(/opposite/);
  });
});

describe('too messy to call', () => {
  const l = lessons['insufficient-evidence']!;
  it('really has turns at different heights', () => {
    const [a, b] = l.marks.map((m) => l.history[m.day].high);
    expect(Math.abs(a - b)).toBeGreaterThan(1.5);
  });
  it('asks for no line, never checks in, and treats "I can’t tell" as an answer', async () => {
    const { asked, summary, s } = await finish('insufficient-evidence', 'unsure');
    expect(s.line).toBe(false);
    expect(asked).toEqual([]);
    expect(summary.happened).toMatch(/^You said you could not tell/);
  });
  it('ends higher once and lower once', () => {
    const start = l.history.at(-1)!.close;
    expect(l.endings.held.at(-1)!.close).toBeGreaterThan(start);
    expect(l.endings.gaveWay.at(-1)!.close).toBeLessThan(start);
  });
});

describe('worth waiting for', () => {
  it('pokes above first, then gives the signal', async () => {
    const { asked, summary } = await finish('waiting', 'breaks');
    expect(asked[0]).toMatch(/ended the day back below it/);
    expect(summary.happened).toMatch(/came on day 6/);
    expect(summary.happened).toMatch(/2 times/);
  });
  it('can also never give it', () => expect(lessons.waiting!.endings.held.some((c) => c.close > 90)).toBe(false));
});
