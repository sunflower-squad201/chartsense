import { describe, expect, it } from 'vitest';
import { languages } from '../language/languages';
import { firstVisitSpoken, firstVisitText } from './locale';
import { lines } from './script';

describe('first visit language', () => {
  const line = lines.price;
  const identity = (s: string) => s;
  it('uses authored Hindi in Devanagari and offers Hinglish explicitly', () => {
    expect(firstVisitText(line, 'hi-IN', false, identity)).toBe(line[2]);
    expect(firstVisitText(line, 'hi-IN', true, identity)).toBe(line[0]);
    expect(firstVisitSpoken(line, 'hi-IN', identity)).toEqual({ text: line[2], lang: 'hi-IN' });
  });
  it('routes every supported language through its locale without silently selecting Hinglish', () => {
    expect(languages).toHaveLength(23);
    for (const { code } of languages.filter(l => l.code !== 'hi-IN')) {
      const translate = (s: string) => `[${code}] ${s}`;
      expect(firstVisitText(line, code, true, translate)).toBe(translate(line[1]));
      expect(firstVisitSpoken(line, code, translate)).toEqual({ text: translate(line[1]), lang: code });
    }
  });
  it('keeps text fallback when translated narration is unavailable', () => {
    for (const { code } of languages.filter(l => !['hi-IN', 'en-IN'].includes(l.code))) {
      expect(firstVisitText(line, code, false, identity)).toBe(line[1]);
      expect(firstVisitSpoken(line, code, identity)).toBeNull();
    }
    expect(firstVisitSpoken(line, 'en-IN', identity)).toEqual({ text: line[1], lang: 'en-IN' });
  });
});
