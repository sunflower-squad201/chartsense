import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mockApi';
import { reversalEndings, reversalHistory } from './series';
import { toHindi } from './hindi';
import { turnsNear } from './coach';
import { timeframes, toBars } from '../chart/timeframes';

describe('synthetic data', () => {
  it('is valid OHLC', () => {
    for (const c of [...reversalHistory, ...reversalEndings.held, ...reversalEndings.gaveWay]) {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
    }
  });
  it('turns three times near 412 before the breakout', () => {
    expect(turnsNear(reversalHistory, 412)).toHaveLength(3);
    expect(reversalHistory.slice(0, 238).every((c) => c.high <= 412.6)).toBe(true);
  });
  it('has endings that agree on their first four candles, then part', () => {
    expect(reversalEndings.held.slice(0, 4)).toEqual(reversalEndings.gaveWay.slice(0, 4));
    expect(reversalEndings.held.at(-1)!.close).toBeGreaterThan(412);
    expect(reversalEndings.gaveWay.at(-1)!.close).toBeLessThan(412);
  });
});

describe('mock instructor', () => {
  it('never sends covered candles up front', async () => {
    const s = await createMockApi(0).startSession('role-reversal');
    expect(s.covered).toBe(15);
    expect(JSON.stringify(s)).not.toContain('423.4');
  });
  it('questions a weak level without blocking it', async () => {
    const api = createMockApi(0);
    const s = await api.startSession('role-reversal');
    expect((await api.reviewLevel(s.id, 404)).grounded).toBe(false);
    expect((await api.reviewLevel(s.id, 412)).grounded).toBe(true);
    expect((await api.reviewLevel(s.id, 413)).grounded).toBe(true);
  });
  it('points at the days its words mention', async () => {
    const s = await createMockApi(0).startSession('role-reversal');
    for (const m of s.guidedOpening.marks!) expect(Math.abs(s.history[m.day].high - 412)).toBeLessThan(1);
  });
  it('lesson answer matches its words', async () => {
    const s = await createMockApi(0).startSession('role-reversal');
    expect(s.history[s.lesson[3].shown - 1].close).toBeLessThan(s.history[s.lesson[2].shown - 1].close);
  });
  it('answers a question without giving away the hidden days', async () => {
    const api = createMockApi(0);
    const s = await api.startSession('role-reversal');
    expect((await api.ask(s.id, 'what happens next?')).text).toMatch(/will not tell you/);
    expect((await api.ask(s.id, 'zzz')).text).toMatch(/prototype/);
  });
  it('checks in on the dip that closes back above the line', async () => {
    const api = createMockApi(0);
    const s = await api.startSession('role-reversal');
    await api.reviewLevel(s.id, 412);
    await api.uncoverNext(s.id); await api.uncoverNext(s.id);
    expect((await api.uncoverNext(s.id)).checkIn?.text).toMatch(/came back above/);
  });
});

describe('language', () => {
  it('replies in the language the learner used', async () => {
    const api = createMockApi(0);
    expect((await api.matchDifficulty('mujhe breakout samajh nahi aata')).language).toBe('hi-IN');
    expect((await api.matchDifficulty('मुझे समझ नहीं आता')).language).toBe('hi-IN');
    expect((await api.matchDifficulty('I jump in too early')).language).toBe('en-IN');
  });
  it('has Hindi for every lesson line', async () => {
    const api = createMockApi(0);
    const s = await api.startSession('role-reversal');
    const lines = [...s.lesson.flatMap((b) => [b.name, b.text, ...Object.values(b.afterGuess ?? {}), ...(b.ask ?? []).map((a) => a.label)]), s.opening.text, s.guidedOpening.text];
    for (const line of await api.translate(lines, 'hi-IN')) expect(line).not.toMatch(/[A-Za-z]/);
  });
});

describe('timeframes', () => {
  const all = [...reversalHistory, ...reversalEndings.held];
  it('every timeframe adds back up to the same days', () => {
    for (const tf of timeframes) {
      const bars = toBars(all, tf);
      expect(bars).toHaveLength(Math.ceil(all.length * tf.perDay));
      expect(Math.max(...bars.map((b) => b.high))).toBe(Math.max(...all.map((d) => d.high)));
      expect(Math.min(...bars.map((b) => b.low))).toBe(Math.min(...all.map((d) => d.low)));
      if (tf.perDay > 1) all.forEach((d, i) => {
        const part = bars.slice(i * tf.perDay, (i + 1) * tf.perDay);
        expect([part[0].open, Math.max(...part.map((b) => b.high)), Math.min(...part.map((b) => b.low)), part.at(-1)!.close]).toEqual([d.open, d.high, d.low, d.close]);
      });
    }
  });
  it('an unfinished week holds only the uncovered days', () => {
    const week = timeframes.find((t) => t.id === '1W')!;
    const shown = [...reversalHistory, ...reversalEndings.held.slice(0, 3)];
    expect(toBars(shown, week).at(-1)!.close).toBe(shown.at(-1)!.close);
  });
});

describe('hand-written Hindi is all or nothing', () => {
  it('never returns a line that is half Hindi and half English', () => {
    const line = 'This is a price. Each bar is one day. Watch the price climb to here, then fall.';
    expect(toHindi(line)).toBe(line);
  });
  it('joins sentences when every one has a checked translation', () => {
    expect(toHindi('This is a price. Each bar is one day.')).toBe('यह एक कीमत है। हर पट्टी एक दिन है।');
  });
});
