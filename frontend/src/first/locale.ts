import type { Line } from './script';

/** Keep Roman-script Hinglish distinct from Hindi. Other languages use the English source for translation. */
export function firstVisitText(line: Line, code: string, hinglish: boolean, translate: (text: string) => string): string {
  if (code === 'hi-IN') return hinglish ? line[0] : line[2] ?? translate(line[1]);
  return translate(line[1]);
}

/** Do not read untranslated English with the accent of an unrelated language. */
export function firstVisitSpoken(line: Line, code: string, translate: (text: string) => string): { text: string; lang: string } | null {
  const text = code === 'hi-IN' ? line[2] ?? translate(line[1]) : translate(line[1]);
  return text && (code === 'en-IN' || text !== line[1]) ? { text, lang: code } : null;
}
