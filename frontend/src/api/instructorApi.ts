import type { Stance } from './types';

/** What is on the learner's screen. Only days they can already see: hidden days must never be put here. */
export interface InstructorContext {
  lesson: string;
  visible_candles: { day: number; open: number; high: number; low: number; close: number }[];
  learner_level: number | null;
  learner_stance: Stance | null;
  days_uncovered_since_call: number;
}

export type AskInstructor = (message: string, context: InstructorContext) => Promise<string>;

/**
 * Sends a learner's question to the FastAPI `/instructor` route, which calls Sarvam-105B.
 * The Sarvam key stays on the server; the browser only ever sees the reply text.
 */
export function createInstructorClient(baseUrl = '', fetcher: typeof fetch = fetch, timeoutMs = 45_000): AskInstructor {
  const root = baseUrl.replace(/\/+$/, '');
  return async (message, context) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(`${root}/instructor`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ message: message.slice(0, 2000), context }),
      });
      if (!response.ok) throw new Error(`The instructor is unavailable (HTTP ${response.status}).`);
      const data: unknown = await response.json().catch(() => null);
      const reply = typeof data === 'object' && data !== null ? (data as { reply?: unknown }).reply : undefined;
      if (typeof reply !== 'string' || !reply.trim()) throw new Error('The instructor sent an unexpected reply.');
      return reply.trim();
    } finally {
      clearTimeout(timer);
    }
  };
}
