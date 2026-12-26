import { describe, expect, it } from 'vitest';
import { lines, stopHit, stopMissed, stopSet, type Line } from './script';

const all: Line[] = [...Object.values(lines), stopSet('₹97.5', '₹6.5'), stopHit('₹97.5', '₹6.5'), stopMissed('₹94', '₹10')];

describe('what Sarita says in the first visit', () => {
  it('has a spoken form for every line, in Devanagari only', () => {
    for (const [hinglish, , spoken] of all) {
      expect(spoken, hinglish).toBeTruthy();
      expect(spoken, hinglish).not.toMatch(/[A-Za-z₹]/);
    }
  });
  it('says the learner’s own numbers', () => {
    expect(stopSet('₹97.5', '₹6.5')[2]).toContain('97.5 रुपये');
    expect(stopMissed('₹94', '₹10')[2]).toContain('10 रुपये');
  });
});
