import { authClient } from '../auth/client';

/** Same-origin by default; VITE_API_BASE_URL when the API lives elsewhere. */
export const apiRoot = () => ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/+$/, '');

/** The signed-in learner's Supabase access token, or null for a guest. Never initialises auth when it is not configured. */
export async function accessToken(): Promise<string | null> {
  const client = authClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? null;
  } catch { return null; }
}

export type Fetcher = typeof fetch;

/** JSON request with a timeout. Throws an error carrying `status` so callers can tell "retry later" from "never". */
export async function requestJson<T = unknown>(path: string, init: { method?: string; body?: unknown; token?: string | null; headers?: Record<string, string> } = {}, fetcher: Fetcher = fetch, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(`${apiRoot()}${path}`, {
      method: init.method ?? 'GET', signal: controller.signal, redirect: 'error', cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
        ...init.headers,
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (!response.ok) {
      let code: string | undefined;
      try { code = ((await response.json()) as { code?: string })?.code; } catch { /* no body */ }
      throw Object.assign(new Error(`Request failed: ${response.status}`), { status: response.status, code });
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  } finally { clearTimeout(timer); }
}

export const statusOf = (error: unknown) => (error as { status?: number })?.status;

export function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
