import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { authClient } from './client';

/** The Supabase session, or null. `client` is null when accounts are not configured (then nothing asks to sign in). */
export function useAuthSession() {
  const client = authClient();
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(!!client);
  useEffect(() => {
    if (!client) return;
    let active = true;
    let changed = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, next) => {
      changed = true;
      if (active) { setSession(next); setChecking(false); }
    });
    void client.auth.getSession().then(({ data }) => {
      if (active && !changed) { setSession(data.session); setChecking(false); }
    }).catch(() => { if (active && !changed) setChecking(false); });
    return () => { active = false; subscription.unsubscribe(); };
  }, [client]);
  return { client, session, checking };
}
