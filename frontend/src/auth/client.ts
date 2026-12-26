import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Only a publishable key belongs in a frontend. In particular, never accept sb_secret or a service-role JWT. */
export function readAuthConfig(url: unknown, key: unknown): { url: string; key: string } | null {
  if (typeof url !== 'string' || typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key.trim())) return null;
  try {
    const host = new URL(url);
    if (host.protocol !== 'https:' || host.username || host.password || host.search || host.hash || host.pathname !== '/') return null;
    return { url: host.origin, key: key.trim() };
  } catch { return null; }
}

const config = readAuthConfig(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
let client: SupabaseClient | undefined;

/** Lazy: the guest experience and the standalone file never initialise an auth session. */
export const authClient = () => {
  if (!config || typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) return null;
  return client ??= createClient(config.url, config.key, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
  });
};
