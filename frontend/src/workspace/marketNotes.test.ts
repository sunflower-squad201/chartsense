import { describe, expect, it } from 'vitest';
import type { Drawing } from '../chart/CandleChart';
import { activeDrawings, initialMarketNotes, marketNotesReducer as reduce } from './marketNotes';

const saved: Drawing[] = [{ id: 1, type: 'horizontal_line', price: 110 }];
const replay: Drawing[] = [{ id: 2, type: 'horizontal_line', price: 92 }];
const other: Drawing[] = [{ id: 3, type: 'horizontal_line', price: 2 }];

describe('market notebook isolation', () => {
  it('replay starts with no annotations and cannot overwrite persistent market drawings', () => {
    const before = initialMarketNotes(saved);
    const practice = reduce(before, { type: 'practice' });
    expect(activeDrawings(practice)).toEqual([]);
    const edited = reduce(practice, { type: 'drawings', scope: practice.scope, update: () => replay });
    expect(activeDrawings(edited)).toEqual(replay);
    expect(edited.saved).toBe(saved);
    const finished = reduce(edited, { type: 'finish' });
    expect(activeDrawings(finished)).toEqual(saved);
    expect(finished.practice).toBeNull();
  });

  it('starting a new replay discards previous questions, responses and annotations', () => {
    let state = reduce(initialMarketNotes(saved), { type: 'practice' });
    state = reduce(state, { type: 'drawings', scope: state.scope, update: replay });
    state = reduce(state, { type: 'ask', scope: state.scope, text: 'Will price fall?' });
    state = reduce(state, { type: 'reply', scope: state.scope, text: 'Past answer' });
    state = reduce(state, { type: 'question', scope: state.scope, text: 'Unsent question' });
    const fresh = reduce(state, { type: 'practice' });
    expect(fresh.scope).toBe(state.scope + 1);
    expect(fresh.turns).toEqual([]);
    expect(fresh.question).toBe('');
    expect(activeDrawings(fresh)).toEqual([]);
    expect(fresh.saved).toBe(saved);
  });

  it('ignores unresolved Sarita answers from before the new replay, even during a new request', () => {
    const original = reduce(initialMarketNotes(saved), { type: 'ask', scope: 0, text: 'Original question' });
    let fresh = reduce(original, { type: 'practice' });
    fresh = reduce(fresh, { type: 'ask', scope: fresh.scope, text: 'Different question' });
    const leaked = reduce(fresh, { type: 'reply', scope: 0, text: 'Future price details' });
    expect(leaked).toBe(fresh);
    expect(leaked.asking).toBe(true);
    const answered = reduce(leaked, { type: 'reply', scope: fresh.scope, text: 'New answer' });
    expect(answered.asking).toBe(false);
    expect(answered.turns).toEqual([{ role: 'learner', text: 'Different question' }, { role: 'sense', text: 'New answer' }]);
  });

  it('cannot let stale dictation or old drawing events mutate a replacement market', () => {
    const initial = reduce(initialMarketNotes(saved), { type: 'practice' });
    const switched = reduce(initial, { type: 'market', saved: other });
    expect(activeDrawings(switched)).toEqual(other);
    expect(switched.practice).toBeNull();
    expect(reduce(switched, { type: 'question', scope: initial.scope, text: 'Old dictation' })).toBe(switched);
    expect(reduce(switched, { type: 'drawings', scope: initial.scope, update: replay })).toBe(switched);
  });

  it('preserves practice annotations across timeframes but resets conversation scope', () => {
    let state = reduce(initialMarketNotes(saved), { type: 'practice' });
    state = reduce(state, { type: 'drawings', scope: state.scope, update: replay });
    state = reduce(state, { type: 'ask', scope: state.scope, text: 'Question' });
    const next = reduce(state, { type: 'timeframe' });
    expect(activeDrawings(next)).toEqual(replay);
    expect(next.saved).toBe(saved);
    expect(next.turns).toEqual([]);
    expect(next.asking).toBe(false);
    expect(reduce(next, { type: 'reply', scope: state.scope, text: 'Old answer' })).toBe(next);
  });
});
