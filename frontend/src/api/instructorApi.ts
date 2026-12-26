import type { Stance } from './types';

/** What is on the learner's screen. Only days they can already see: hidden days must never be put here. */
export interface InstructorContext {
  lesson: string;
  visible_candles: { day: number; open: number; high: number; low: number; close: number }[];
  /** How long one candle lasts. Left out, candles are days. */
  timeframe?: string;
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

/** Sarvam services the preview uses through FastAPI. Every one can fail; callers fall back to the mock. */
export interface LiveServices {
  ask: AskInstructor;
  /** English (or any language) to `to`, in order. Untranslatable items come back unchanged. */
  translate(texts: string[], to: string): Promise<string[]>;
  languages(): Promise<string[]>;
  /** The language of something the learner typed or said, if Sarvam supports it. */
  detect(text: string): Promise<string | undefined>;
  /** Recorded speech to text with Sarvam Saaras. `hint` only when the learner chose a language by hand. */
  /** One line as audio, in Sarita's Bulbul voice. */
  speak(text: string, language: string, signal?: AbortSignal): Promise<Blob>;
  transcribe(audio: Blob, hint?: string): Promise<{ transcript: string; language?: string }>;
}

export function createLiveServices(baseUrl = '', fetcher: typeof fetch = fetch): LiveServices {
  const root = baseUrl.replace(/\/+$/, '');
  async function call(path: string, body?: unknown, timeoutMs = 30_000): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(root + path, body === undefined
        ? { signal: controller.signal, headers: { Accept: 'application/json' } }
        : { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(`${path} failed (HTTP ${response.status}).`);
      const data: unknown = await response.json().catch(() => null);
      if (typeof data !== 'object' || data === null) throw new Error(`${path} sent an unexpected reply.`);
      return data as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  }
  const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');
  return {
    ask: createInstructorClient(baseUrl, fetcher),
    async translate(texts, to) {
      const out: string[] = [];
      // The server takes up to 100 texts of up to 1,000 characters at a time.
      for (let i = 0; i < texts.length; i += 100) {
        const chunk = texts.slice(i, i + 100).map((x) => x.slice(0, 1000));
        const { texts: done } = await call('/api/translate', { texts: chunk, to }, 60_000);
        if (!strings(done) || done.length !== chunk.length) throw new Error('Translation sent an unexpected reply.');
        out.push(...done);
      }
      return out;
    },
    async languages() {
      const { languages } = await call('/api/languages');
      if (!strings(languages)) throw new Error('Languages sent an unexpected reply.');
      return languages;
    },
    async detect(text) {
      const { language } = await call('/api/detect-language', { text: text.slice(0, 2000) }, 10_000);
      return typeof language === 'string' ? language : undefined;
    },
    async speak(text, language, signal) {
      const response = await fetcher(`${root}/api/speak`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text.slice(0, 1000), language }) });
      if (!response.ok) throw new Error(`/api/speak failed (HTTP ${response.status}).`);
      return response.blob();
    },
    async transcribe(audio, hint) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45_000);
      try {
        const query = hint ? `?language=${encodeURIComponent(hint)}` : '';
        const response = await fetcher(`${root}/api/transcribe${query}`, {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': audio.type || 'audio/webm', Accept: 'application/json' }, body: audio,
        });
        if (!response.ok) throw new Error(`/api/transcribe failed (HTTP ${response.status}).`);
        const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
        if (!data || typeof data.transcript !== 'string') throw new Error('Transcription sent an unexpected reply.');
        return { transcript: data.transcript, language: typeof data.language === 'string' ? data.language : undefined };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
