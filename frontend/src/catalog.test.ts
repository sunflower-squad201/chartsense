import { describe, expect, it } from 'vitest';
import { ASSESSMENT, CONCEPT_NAMES, CONCEPTS, CONFIDENCE, LESSON_CONCEPTS, LESSON_IDS, PROFICIENCY, isConceptId, isLessonId } from './catalog';

// The fixture the backend's catalogue test reads as well (docs/M2_CONTRACTS.md section 1).
import shared from '../../docs/catalog.json';

describe('catalogue parity with docs/catalog.json', () => {
  it('lists the same lessons, in the same order', () => {
    expect([...LESSON_IDS]).toEqual(shared.lessons);
  });
  it('lists the same concepts and the lesson that teaches each', () => {
    expect(CONCEPTS).toEqual(shared.concepts);
  });
  it('uses the same enums', () => {
    expect([...PROFICIENCY]).toEqual(shared.proficiency);
    expect([...CONFIDENCE]).toEqual(shared.confidence);
    expect([...ASSESSMENT]).toEqual(shared.assessment);
  });
  it('names every concept and maps every lesson to known concepts, its own first', () => {
    expect(Object.keys(CONCEPT_NAMES).sort()).toEqual(Object.keys(shared.concepts).sort());
    for (const id of LESSON_IDS) {
      expect(LESSON_CONCEPTS[id].length).toBeGreaterThan(0);
      expect(LESSON_CONCEPTS[id].every(isConceptId)).toBe(true);
      expect(CONCEPTS[LESSON_CONCEPTS[id][0]]).toBe(id);
    }
  });
  it('rejects unknown and inherited names', () => {
    expect(isLessonId('waiting')).toBe(true);
    expect(isLessonId('buy-now')).toBe(false);
    expect(isConceptId('support')).toBe(true);
    for (const x of ['toString', 'constructor', '__proto__', 'Support', '', null]) expect(isConceptId(x)).toBe(false);
  });
});
