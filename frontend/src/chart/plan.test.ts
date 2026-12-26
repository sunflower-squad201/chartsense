import { describe, expect, it } from 'vitest';
import { draftPlan, flip, forRise, measure, outcome, problem, pull, showRatio, type Plan } from './plan';

const plan: Plan = { a: { time: 0, price: 100 }, b: { time: 9000, price: 100 }, stop: 98, target: 104 };
const c = (i: number, open: number, high: number, low: number, close: number) => ({ timestamp: i * 900, open, high, low, close, volume: null });
const start = c(0, 99, 101, 97, 100);

describe('a trade plan', () => {
  it('works out the loss, the gain and the ratio', () => {
    expect(measure(plan)).toMatchObject({ risk: 2, gain: 4, ratio: 2, riskPct: 2, gainPct: 4 });
    expect([showRatio(2), showRatio(1.52), showRatio(12.4)]).toEqual(['1 : 2', '1 : 1.5', '1 : 12']);
  });
  it('starts with a target twice as far as the stop, either way round', () => {
    expect(draftPlan({ time: 0, price: 100 }, 99, 900).target).toBe(102);
    const fall = draftPlan({ time: 0, price: 100 }, 101, 900);
    expect([fall.target, forRise(fall), forRise(flip(fall))]).toEqual([98, false, true]);
  });
  it('keeps small prices exact', () => expect(draftPlan({ time: 0, price: 1.0702 }, 1.069, 900).target).toBe(1.0726));
  it('explains prices on the wrong side', () => {
    expect(problem(plan)).toBeUndefined();
    expect(problem({ ...plan, target: 99 })).toMatch(/target has to be above/);
    expect(problem({ ...plan, stop: 101 })).toMatch(/target has to be below/);
    expect(problem({ ...plan, stop: NaN })).toMatch(/number/);
  });
  it('never lets a dragged part cross the entry', () => {
    expect(pull(plan, 'stop', 0, 50, 0.1).stop).toBe(99.9);
    expect(pull(plan, 'target', 0, -50, 0.1).target).toBe(100.1);
    expect(pull(plan, 'a', 0, 50, 0.1).a.price).toBe(103.9);
    expect(pull(plan, 'body', 900, 1, 0.1)).toMatchObject({ stop: 99, target: 105, a: { time: 900, price: 101 } });
  });
});

describe('what happened to it', () => {
  const run = (...later: ReturnType<typeof c>[]) => outcome(plan, [start, ...later], 900);
  it('ignores the candle it was made on', () => expect(run()).toBe('open'));
  it('knows which side came first', () => {
    expect(run(c(1, 100, 101, 99, 100), c(2, 100, 104.2, 100, 104), c(3, 104, 104, 90, 91))).toBe('target');
    expect(run(c(1, 100, 101, 97.9, 99), c(2, 99, 110, 99, 109))).toBe('stop');
  });
  it('does not pretend to know when one candle touched both', () => expect(run(c(1, 100, 105, 97, 103))).toBe('unclear'));
  it('waits for price to come to the entry', () => {
    const away = [c(0, 106, 107, 105, 106), c(1, 106, 107, 105, 106)];
    expect(outcome(plan, away, 900)).toBe('waiting');
    expect(outcome(plan, [...away, c(2, 105, 105, 99.5, 100)], 900)).toBe('unclear');
    expect(outcome(plan, [...away, c(2, 103, 103, 99.5, 100), c(3, 100, 100, 97, 98)], 900)).toBe('stop');
  });
  it('reads a plan for a fall the other way up', () => expect(outcome(flip(plan), [start, c(1, 100, 101, 95.5, 96)], 900)).toBe('target'));
});
