/**
 * What the browser needs before a voice session: what the server offers (4.4), a guest token (4.2)
 * and the identity headers for the session route (4.1). Nothing here holds a provider key.
 */
import { accessToken, requestJson, type Fetcher } from '../learning/account';

export interface Capabilities {
  inbound_webhook: boolean;
  outbound_call: boolean;
  browser_voice: boolean;
  phone: boolean;
  limits: { per_identity_per_day: number; max_seconds: number };
}
export const DEFAULT_LIMITS = { per_identity_per_day: 3, max_seconds: 480 };
const OFF: Capabilities = { inbound_webhook: false, outbound_call: false, browser_voice: false, phone: false, limits: DEFAULT_LIMITS };

const bool = (x: unknown) => x === true;
const seconds = (x: unknown, fallback: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(Math.floor(x), 3600) : fallback);

export function readCapabilities(raw: unknown): Capabilities {
  if (!raw || typeof raw !== 'object') return OFF;
  const r = raw as Record<string, unknown>;
  const limits = (r.limits && typeof r.limits === 'object' ? r.limits : {}) as Record<string, unknown>;
  return {
    inbound_webhook: bool(r.inbound_webhook), outbound_call: bool(r.outbound_call), browser_voice: bool(r.browser_voice), phone: bool(r.phone),
    limits: { per_identity_per_day: seconds(limits.per_identity_per_day, DEFAULT_LIMITS.per_identity_per_day), max_seconds: seconds(limits.max_seconds, DEFAULT_LIMITS.max_seconds) },
  };
}

let cached: Promise<Capabilities> | null = null;
/** Asked once per page. Any failure means "no browser voice", which keeps the text instructor. */
export function getCapabilities(fetcher: Fetcher = fetch): Promise<Capabilities> {
  return cached ??= requestJson('/api/sarita/capabilities', {}, fetcher, 8_000).then(readCapabilities, () => OFF);
}
export const resetCapabilitiesForTests = () => { cached = null; };

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const GUEST_KEY = 'chartsense.guest-token';

/** A stored token is reused until a day before it expires. It identifies this browser for voice limits only. */
export async function guestToken(store: Store, fetcher: Fetcher = fetch, now = Date.now()): Promise<string> {
  try {
    const saved = JSON.parse(store.getItem(GUEST_KEY) ?? 'null') as { guest_token?: unknown; expires_at?: unknown } | null;
    if (saved && typeof saved.guest_token === 'string' && typeof saved.expires_at === 'string' && Date.parse(saved.expires_at) - now > 86_400_000) return saved.guest_token;
  } catch { /* replaced below */ }
  const fresh = await requestJson<{ guest_token?: unknown; expires_at?: unknown }>('/api/sarita/guest', { method: 'POST' }, fetcher);
  if (!fresh || typeof fresh.guest_token !== 'string' || !fresh.guest_token) throw new Error('No guest token');
  try { store.setItem(GUEST_KEY, JSON.stringify({ guest_token: fresh.guest_token, expires_at: typeof fresh.expires_at === 'string' ? fresh.expires_at : new Date(now + 29 * 86_400_000).toISOString() })); } catch { /* used for this session only */ }
  return fresh.guest_token;
}
export const forgetGuestToken = (store: Store) => { try { store.removeItem(GUEST_KEY); } catch { /* nothing stored */ } };

/** Headers for the voice-session route: the guest token always, the Supabase bearer when signed in. */
export async function voiceHeaders(store: Store, fetcher: Fetcher = fetch, token?: string | null): Promise<Record<string, string>> {
  const [guest, bearer] = await Promise.all([guestToken(store, fetcher), token === undefined ? accessToken() : Promise.resolve(token)]);
  return { 'X-ChartSense-Guest': guest, ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) };
}
