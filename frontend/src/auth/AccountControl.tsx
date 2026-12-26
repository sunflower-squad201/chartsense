import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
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
  const [recovery, setRecovery] = useState(false);
  useEffect(() => {
    let active = true;
    let changed = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((event, next) => {
      changed = true;
      if (active) {
        setSession(next); setChecking(false);
        if (event === 'PASSWORD_RECOVERY') { setRecovery(true); setOpen(true); }
      }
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
      {open && <AccountDialog key={session?.user.id ?? 'guest'} session={session} client={client} recovery={recovery} onRecovered={() => setRecovery(false)} onClose={() => setOpen(false)} onProgressChanged={onProgressChanged} />}
    </>
  );
}

function AccountDialog({ session, client, recovery, onRecovered, onClose, onProgressChanged }: {
  session: Session | null; client: SupabaseClient; recovery: boolean; onRecovered(): void; onClose(): void; onProgressChanged(): void;
}) {
  const { t } = useLanguage();
  const title = useId();
  const box = useRef<HTMLDialogElement>(null);
  const [local, setLocal] = useState(localProgress);
  const [cloud, setCloud] = useState<LessonId[] | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const googleEnabled = import.meta.env.VITE_SUPABASE_GOOGLE_ENABLED === 'true';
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

  async function googleSignIn() {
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

  function switchMode(next: 'signin' | 'signup' | 'reset') {
    setMode(next);
    setPassword('');
    setNotice('');
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const redirectTo = window.location.origin + window.location.pathname;
      if (recovery) {
        if (password.length < 8) throw new Error('Password too short');
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        setPassword('');
        onRecovered();
        setNotice('Password updated.');
      } else if (mode === 'reset') {
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (error) throw error;
        setNotice('If an account exists, check your email for a reset link.');
      } else if (mode === 'signup') {
        const { data, error } = await client.auth.signUp({
          email: email.trim(), password, options: { emailRedirectTo: redirectTo },
        });
        if (error) throw error;
        setPassword('');
        if (!data.session) setNotice('Check your email to confirm your account, then sign in.');
      } else {
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setPassword('');
      }
    } catch {
      if (mounted.current) setNotice(recovery ? 'Password could not be updated. Try again.'
        : mode === 'reset' ? 'Reset email could not be sent. Try again later.'
        : mode === 'signup' ? 'Account could not be created. Check your email and password, then try again.'
        : 'Sign-in failed. Check your email, password and account confirmation.');
    } finally {
      if (mounted.current) setBusy(false);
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
          <h2 id={title}>{t(recovery ? 'Set a new password' : session ? 'Your progress' : 'Save your progress')}</h2>
          <button type="button" className="icon" aria-label={t('Close')} disabled={busy} onClick={() => box.current?.close()}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg>
          </button>
        </header>
        {recovery || !session ? (
          <>
            {!recovery && <p>{t('Make an optional account to keep completed lessons. You can continue learning without signing in.')}</p>}
            <form className="account-form" onSubmit={submitEmail}>
              {!recovery && <label>
                {t('Email')}
                <input type="email" name="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
              </label>}
              {(recovery || mode !== 'reset') && <label>
                {t(recovery ? 'New password' : 'Password')}
                <input type="password" name="password" autoComplete={recovery || mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={recovery || mode === 'signup' ? 8 : 1} required disabled={busy} />
              </label>}
              <button type="submit" className="main" disabled={busy}>
                {t(busy ? 'Please wait…' : recovery ? 'Update password' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in')}
              </button>
            </form>
            {!recovery && <>
              <div className="account-actions">
                {mode !== 'signin' && <button type="button" className="tool" disabled={busy} onClick={() => switchMode('signin')}>{t('Back to sign in')}</button>}
                {mode === 'signin' && <button type="button" className="tool" disabled={busy} onClick={() => switchMode('signup')}>{t('Create an account')}</button>}
                {mode === 'signin' && <button type="button" className="tool" disabled={busy} onClick={() => switchMode('reset')}>{t('Forgot password?')}</button>}
              </div>
              {googleEnabled && <button type="button" className="second account-google" disabled={busy} onClick={() => void googleSignIn()}>
                {t('Continue with Google')}
              </button>}
              <button type="button" className="tool account-guest" disabled={busy} onClick={() => box.current?.close()}>{t('Keep learning as guest')}</button>
            </>}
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
