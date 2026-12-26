import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { authClient } from './client';
import { getCloudProgress, LESSON_IDS, readCompletedLessons, restoreCompletedLessons, type LessonId } from './progress';
import { useLanguage } from '../language/LanguageContext';

function localProgress(): LessonId[] {
  try { return readCompletedLessons(localStorage); } catch { return []; }
}

/** No login wall. This is mounted in the existing home header only when public configuration exists. */
export function AccountControl({ onProgressChanged }: { onProgressChanged(): void }) {
  const client = authClient();
  return client ? <ConfiguredAccount client={client} onProgressChanged={onProgressChanged} /> : null;
}

function ConfiguredAccount({ client, onProgressChanged }: { client: SupabaseClient; onProgressChanged(): void }) {
  const { t } = useLanguage();
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  useEffect(() => {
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

  return (
    <>
      <button type="button" className="account-trigger" onClick={() => setOpen(true)} disabled={checking} aria-haspopup="dialog">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="6" r="3" /><path d="M3.5 17c0-3.5 2.7-5.5 6.5-5.5s6.5 2 6.5 5.5" /></svg>
        <span>{t(session ? 'Your progress' : 'Save progress')}</span>
      </button>
      {open && <AccountDialog key={session?.user.id ?? 'guest'} session={session} client={client} onClose={() => setOpen(false)} onProgressChanged={onProgressChanged} />}
    </>
  );
}

function AccountDialog({ session, client, onClose, onProgressChanged }: {
  session: Session | null; client: SupabaseClient; onClose(): void; onProgressChanged(): void;
}) {
  const { t } = useLanguage();
  const title = useId();
  const box = useRef<HTMLDialogElement>(null);
  const [local, setLocal] = useState(localProgress);
  const [cloud, setCloud] = useState<LessonId[] | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    box.current?.showModal();
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!session) return;
    let active = true;
    void getCloudProgress(session.access_token).then((ids) => { if (active) setCloud(ids); })
      .catch(() => { if (active) setNotice('Saved progress is unavailable. Try again later.'); });
    return () => { active = false; };
  }, [session]);

  async function signIn() {
    setBusy(true);
    setNotice('');
    try {
      // PKCE is managed by the official SDK; only the two basic sign-in scopes are needed.
      const redirectTo = window.location.origin + window.location.pathname;
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) throw new Error('Sign-in failed');
    } catch {
      if (mounted.current) { setNotice('Sign-in could not start. You can still learn without an account.'); setBusy(false); }
    }
  }

  async function save() {
    if (!session || !consent || !local.length || busy) return;
    setBusy(true);
    setNotice('');
    try {
      // Re-read only these completed flags. Nothing typed or spoken is included.
      const data = await getCloudProgress(session.access_token, localProgress());
      if (mounted.current) {
        setCloud(data);
        setConsent(false);
        setNotice('Completed lessons saved to your account.');
      }
    } catch {
      if (mounted.current) setNotice('Progress could not be saved. Your work is still in this browser.');
    } finally { if (mounted.current) setBusy(false); }
  }

  function restore() {
    if (!cloud) return;
    let added = 0;
    try { added = restoreCompletedLessons(localStorage, cloud); } catch { /* Storage is not available. */ }
    setLocal(localProgress());
    onProgressChanged();
    setNotice(added ? 'Account progress added to this browser.' : 'Progress could not be added to this browser.');
  }

  async function signOut() {
    setBusy(true);
    setNotice('');
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      // The SDK changes the account state. Browser progress remains where it was.
      onClose();
    } catch {
      if (mounted.current) { setNotice('Could not sign out. Try again.'); setBusy(false); }
    }
  }

  return createPortal(
    <dialog ref={box} className="call-dialog account-dialog" aria-labelledby={title} onClose={onClose}
      onClick={(event) => { if (event.target === box.current && !busy) box.current?.close(); }}>
      <div className="call-body">
        <header>
          <h2 id={title}>{t(session ? 'Your progress' : 'Save your progress')}</h2>
          <button type="button" className="icon" aria-label={t('Close')} disabled={busy} onClick={() => box.current?.close()}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg>
          </button>
        </header>
        {!session ? (
          <>
            <p>{t('Make an optional account to keep completed lessons. You can continue learning without signing in.')}</p>
            <button type="button" className="second account-google" disabled={busy} onClick={() => void signIn()}>
              {t(busy ? 'Opening Google…' : 'Continue with Google')}
            </button>
            <button type="button" className="tool account-guest" disabled={busy} onClick={() => box.current?.close()}>{t('Keep learning as guest')}</button>
          </>
        ) : (
          <>
            {session.user.email && <p className="account-email" dir="auto">{session.user.email}</p>}
            <dl className="account-counts">
              <div><dt>{t('This browser')}</dt><dd>{local.length}/{LESSON_IDS.length}</dd></div>
              <div><dt>{t('Your account')}</dt><dd>{cloud ? `${cloud.length}/${LESSON_IDS.length}` : '—'}</dd></div>
            </dl>
            <p>{t('Only completed lesson flags are saved. Chats, voice recordings and call transcripts are not uploaded.')}</p>
            <p className="call-note">{t('This browser may contain lesson progress from another person. Save only progress that belongs to you.')}</p>
            <label className="account-consent">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={!local.length || busy} />
              <span>{t('This browser progress is mine. Save these completed lessons to my account.')}</span>
            </label>
            <button type="button" className="main" disabled={!consent || !local.length || busy} onClick={() => void save()}>
              {t(busy ? 'Working…' : 'Save completed lessons')}
            </button>
            <button type="button" className="second" disabled={!cloud?.some((id) => !local.includes(id)) || busy} onClick={restore}>{t('Add account progress to this browser')}</button>
            <p className="call-note">{t('Restored and guest progress stay in this browser, even after sign-out. Be careful when using a shared device.')}</p>
            <button type="button" className="tool account-guest" disabled={busy} onClick={() => void signOut()}>{t('Sign out')}</button>
          </>
        )}
        {notice && <p className="field-problem" role="status">{t(notice)}</p>}
      </div>
    </dialog>, document.body,
  );
}
