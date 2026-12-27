import { useEffect, useState, type ReactNode } from 'react';
import { track } from '../analytics/track';
import { phone } from '../call/sarita';
import { LanguageMenu, useLanguage } from '../language/LanguageContext';
import { AskPicture, LearnPicture, PractisePicture, Room } from './pictures';

const KEY = 'chartsense.welcome';
export const welcomeSeen = () => { try { return localStorage.getItem(KEY) === 'seen'; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(KEY, 'seen'); } catch { /* it is simply shown again */ } };
const SESSION = 'chartsense.welcome-session';
/** The welcome page opens first once per browser session (each new tab or visit to the link), and at /welcome. */
let first: boolean | undefined;
/** Decided once per page load, so React's double render in development does not flip it. */
export const welcomeFirst = () => (first ??= decideFirst());
const decideFirst = () => {
  try {
    if (location.pathname.replace(/\/+$/, '') === '/welcome') return true;
    if (sessionStorage.getItem(SESSION)) return false;
    sessionStorage.setItem(SESSION, '1');
    return true;
  } catch { return !welcomeSeen(); }
};

interface Props {
  /** What the main button does. Missing once every lesson is done. */
  start?: { label: string; go(): void };
  onLessons(): void;
  onAsk(): void;
  onMarket(): void;
  onLab(): void;
  onHome(): void;
  /** Accounts are configured and nobody is signed in: show Log in / Sign up. */
  onAccount?(): void;
  /** Shown in the header while signed in. */
  account?: ReactNode;
}

/** One screen, not a slideshow: what is here, when each part is useful, and one place to begin. */
export function Welcome({ start, onLessons, onAsk, onMarket, onLab, onHome, onAccount, account }: Props) {
  const { t } = useLanguage();
  const [firstTime] = useState(() => !welcomeSeen());
  useEffect(() => { markSeen(); track({ name: 'welcome_shown' }); }, []);
  const pick = (choice: 'start' | 'lessons' | 'ask' | 'market' | 'home', go: () => void) => () => { track({ name: 'welcome_choice', choice }); go(); };
  const rooms = [
    { id: 'learn', when: 'Start here', name: 'Learn', does: 'Sarita explains, you mark the chart, then you see what happened next.', action: 'See the lessons', picture: <LearnPicture />, go: pick('lessons', onLessons) },
    { id: 'ask', when: 'Whenever you are stuck', name: 'Ask Sarita', does: phone ? 'Type it, say it or call her, in the language you think in.' : 'Type it or say it, in the language you think in.', action: 'Ask something', picture: <AskPicture />, go: pick('ask', onAsk) },
    { id: 'practise', when: 'When you feel ready', name: 'Practise', does: 'Open a full chart. Mark zones, plan a stop loss, then hide the later days and test yourself.', action: 'Open the charts', picture: <PractisePicture />, go: pick('market', onMarket) },
  ];
  return (
    <main className="welcome" data-look="gallery">
      <header className="welcome-top"><span className="brand">ChartSense</span>
        <span className="welcome-top-end">
          <LanguageMenu />
          {onAccount ? <button type="button" className="second welcome-account" onClick={() => { track({ name: 'welcome_choice', choice: 'account' }); onAccount(); }}>{t('Sign in with Google')}</button> : account}
        </span>
      </header>
      <section className="welcome-words">
        <h1>{t('Learn to read a price chart, starting from zero.')}</h1>
        <div>
          <p>{t('Sarita shows you, then you try. A wrong guess costs nothing here, because no real money is used.')}</p>
          <p className="welcome-go">
            {start && <button className="main big" onClick={pick('start', start.go)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>{t(start.label)}</button>}
            <button className="welcome-skip" onClick={pick('home', onHome)}>{t(firstTime ? 'Look around first' : 'Back to home')}</button>
          </p>
        </div>
      </section>
      <ul className="frames">
        {rooms.map((r) => (
          <li key={r.id}>
            <button className={`frame ${r.id}`} onClick={r.go}>
              <span className="frame-picture">{r.picture}</span>
              <span className="frame-words">
                <small>{t(r.when)}</small>
                <b>{t(r.name)}</b>
                <span>{t(r.does)}</span>
                <span className="frame-go">{t(r.action)}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5" /></svg></span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <section className="lab-entry"><button className="second" onClick={onLab}>Explore Market Twins · synthetic demo</button></section>
      <Room />
    </main>
  );
}
