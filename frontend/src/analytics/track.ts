import { LOCAL_ONLY, SCHEMA_VERSION, sanitize, type LocalEvent, type SentEvent } from './taxonomy';

export type Event = SentEvent | LocalEvent;
export type { SentEvent, LocalEvent } from './taxonomy';

/** One event as POST /api/events receives it (docs/ANALYTICS.md). */
export interface WireEvent { name: string; schema_version: number; occurred_at: string; props: Record<string, unknown> }
export interface Batch { install_id: string; events: WireEvent[] }

export const INSTALL_ID_KEY = 'chartsense.install-id';
export const MAX_BATCH = 20;
const MAX_QUEUE = 200;

export interface AnalyticsDeps {
  enabled: boolean;
  /** Log every event to the console (development builds). */
  log: boolean;
  endpoint: string;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** Normal delivery. Resolves true when the server accepted the batch. */
  send(url: string, batch: Batch): Promise<boolean>;
  /** Delivery while the page is going away. Returns false if the browser refused it. */
  beacon(url: string, batch: Batch): boolean;
  now(): Date;
  randomId(): string;
  flushEveryMs: number;
}

function randomUuid(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function defaultDeps(): AnalyticsDeps {
  const env = import.meta.env;
  const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  const root = ((env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/+$/, '');
  let storage: AnalyticsDeps['storage'] = null;
  try { storage = inBrowser ? window.localStorage : null; } catch { storage = null; }
  return {
    // Off with VITE_ANALYTICS=off, in tests, outside a browser, and in the single-file offline preview.
    enabled: inBrowser && env.VITE_ANALYTICS !== 'off' && env.MODE !== 'test' && env.MODE !== 'single',
    log: Boolean(env.DEV),
    endpoint: `${root}/api/events`,
    storage,
    async send(url, batch) {
      try {
        const r = await fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) });
        return r.ok;
      } catch { return false; }
    },
    beacon(url, batch) {
      try {
        return navigator.sendBeacon?.(url, new Blob([JSON.stringify(batch)], { type: 'application/json' })) ?? false;
      } catch { return false; }
    },
    now: () => new Date(),
    randomId: randomUuid,
    flushEveryMs: 15_000,
  };
}

const local = new Set<string>(LOCAL_ONLY);

/**
 * A small batching queue. Events wait in memory, go out 20 at a time, on a timer and when the page hides.
 * A failed batch is put back once; analytics never blocks or breaks the interface.
 */
export function createAnalytics(deps: AnalyticsDeps) {
  let queue: WireEvent[] = [];
  let installId: string | null = null;
  let returning = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  /** Random per browser, made on first use. Not an account ID, not derived from anything about the person. */
  function getInstallId(): string {
    if (installId) return installId;
    let stored: string | null = null;
    try { stored = deps.storage?.getItem(INSTALL_ID_KEY) ?? null; } catch { stored = null; }
    if (stored && /^[0-9a-f-]{36}$/i.test(stored)) {
      returning = true;
      installId = stored;
    } else {
      installId = deps.randomId();
      try { deps.storage?.setItem(INSTALL_ID_KEY, installId); } catch { /* private mode: one ID for this page only */ }
    }
    return installId;
  }

  function take(): Batch | null {
    if (!queue.length) return null;
    const events = queue.slice(0, MAX_BATCH);
    queue = queue.slice(MAX_BATCH);
    return { install_id: getInstallId(), events };
  }

  let inflight: Promise<void> | null = null;

  async function drain(): Promise<void> {
    for (let batch = take(); batch; batch = take()) {
      const ok = await deps.send(deps.endpoint, batch);
      if (!ok) {
        // Put it back once, in order, and stop until the next flush.
        queue = [...batch.events, ...queue].slice(0, MAX_QUEUE);
        break;
      }
    }
  }

  /** Send everything queued. A flush during another waits for it, then sends what arrived meanwhile. */
  function flush(): Promise<void> {
    if (!deps.enabled) return Promise.resolve();
    if (inflight) return inflight.then(() => (inflight ? inflight : flush()));
    inflight = drain().finally(() => { inflight = null; });
    return inflight;
  }

  /** The page is going away: hand everything to the browser with sendBeacon. */
  function flushOnHide(): void {
    if (!deps.enabled) return;
    for (let batch = take(); batch; batch = take()) {
      if (!deps.beacon(deps.endpoint, batch)) void deps.send(deps.endpoint, batch);
    }
  }

  function start(): void {
    if (!deps.enabled || timer || typeof window === 'undefined') return;
    timer = setInterval(() => { void flush(); }, deps.flushEveryMs);
    window.addEventListener('pagehide', flushOnHide);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnHide(); });
  }

  function isReturningNow(): boolean { getInstallId(); return returning; }

  function track(event: Event): void {
    if (deps.log) console.info('[ChartSense]', { ...event, schema_version: SCHEMA_VERSION });
    if (!deps.enabled || local.has(event.name)) return;
    const { name, ...props } = event as { name: string } & Record<string, unknown>;
    if (name === 'app_opened' && props.returning === undefined) props.returning = isReturningNow();
    const clean = sanitize(name, props);
    if (!clean) {
      if (deps.log) console.warn('[ChartSense] analytics event dropped: not in the taxonomy or invalid props', name);
      return;
    }
    start();
    queue.push({ name, schema_version: SCHEMA_VERSION, occurred_at: deps.now().toISOString(), props: clean });
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    if (queue.length >= MAX_BATCH) void flush();
  }

  return {
    track,
    flush,
    flushOnHide,
    /** The install ID, creating it if needed (null when analytics is off, so none is ever stored). */
    installId: () => (deps.enabled ? getInstallId() : null),
    /** True when this browser already had an install ID before this page load. */
    isReturning: () => { if (deps.enabled) getInstallId(); return returning; },
    pending: () => queue.length,
  };
}

const analytics = createAnalytics(defaultDeps());

/** Record a product event. Safe to call anywhere; does nothing when analytics is off. */
export function track(event: Event): void {
  analytics.track(event);
}

export const flushAnalytics = analytics.flush;
export const isReturningInstall = analytics.isReturning;

/** Measure one AI request and record `ai_latency`. Returns the request's own result or rethrows its error. */
export async function timed<T>(provider: Extract<SentEvent, { name: 'ai_latency' }>['provider'], run: () => Promise<T>, fallbackUsed?: () => boolean): Promise<T> {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () => Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start);
  try {
    const value = await run();
    track({ name: 'ai_latency', provider, ms: elapsed(), outcome: 'ok', ...(fallbackUsed ? { fallback_used: fallbackUsed() } : {}) });
    return value;
  } catch (error) {
    const timeout = error instanceof DOMException && error.name === 'AbortError';
    track({ name: 'ai_latency', provider, ms: elapsed(), outcome: timeout ? 'timeout' : 'error', fallback_used: true });
    throw error;
  }
}
