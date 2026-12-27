import { useEffect, useState } from 'react';
import { track } from './analytics/track';
import { api, type Mission, type MissionId } from './api';
import { LanguageProvider } from './language/LanguageContext';
import { Entry } from './entry/Entry';
import { FirstVisit, firstVisitDone } from './first/FirstVisitPage';
import { Welcome, welcomeFirst } from './welcome/Welcome';
import { lessonDone } from './workspace/useSession';
import { lessonPath, Lessons } from './entry/Lessons';
import { LookPicker, useLook } from './look';
import { Workspace } from './workspace/Workspace';
import { MarketLab } from './lab/MarketLab';
import { MarketWorkspace } from './workspace/MarketWorkspace';
import { LearningNavProvider, type LearningNav, type OpenHow } from './learning/navigation';
import type { SessionSource } from './learning/sessions';
import { AccountControl, AccountDialog } from './auth/AccountControl';
import { useAuthSession } from './auth/session';

/** What the learner chose on the welcome page before signing in. Kept across the Google redirect. */
type Intent = 'start' | 'lessons' | 'ask' | 'market' | 'home' | 'stay';
const PENDING = 'chartsense.after-signin';
const INTENTS: readonly Intent[] = ['start', 'lessons', 'ask', 'market', 'home', 'stay'];
const readPending = (): Intent | null => { try { const v = sessionStorage.getItem(PENDING); return INTENTS.find((i) => i === v) ?? null; } catch { return null; } };
const writePending = (i: Intent | null) => { try { if (i) sessionStorage.setItem(PENDING, i); else sessionStorage.removeItem(PENDING); } catch { /* the choice is simply not resumed */ } };

export const App = () => <LanguageProvider><Shell /></LanguageProvider>;

function Shell() {
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [running, setRunningRaw] = useState<MissionId | null>(null);
  /** Where the open lesson came from, for the learning-session record. */
  const [how, setHow] = useState<OpenHow>({ source: 'home' });
  const setRunning = (id: MissionId | null, from: OpenHow = { source: 'home' }) => { setHow(from); setRunningRaw(id); };
  const [viewMarket, setViewMarket] = useState(false);
  const [viewLab, setViewLab] = useState(false);
  const openLab = () => setViewLab(true);
  const [viewLessons, setViewLessons] = useState(false);
  const [firstVisit, setFirstVisit] = useState(false);
  const [look, setLook] = useLook();
  /** Only someone with no history here is shown around. After that it is in the sidebar. */
  const [welcome, setWelcome] = useState(welcomeFirst);
  const [asking, setAsking] = useState(false);
  const [, refreshProgress] = useState(0);
  const auth = useAuthSession();
  /** The sign-in step shown before the app opens, and what to open after it. */
  const [gate, setGate] = useState<Intent | null>(null);

  useEffect(() => {
    track({ name: 'app_opened' });
    api.listMissions().then(setMissions, () => setFailed(true));
  }, []);
  const picker = <LookPicker look={look} onLook={setLook} />;
  function openMarket() {
    track({ name: 'market_selected', instrument: 'DEMO/USD' });
    setViewMarket(true);
  }
  const startFirst = () => { track({ name: 'first_visit_started' }); setFirstVisit(true); };
  const pathNames = missions ? lessonPath(missions, startFirst, setRunning) : [];
  /** One way for any screen (Sarita's handoff included) to open a lesson. */
  const nav: LearningNav = {
    lessons: pathNames.map((s) => ({ id: s.id, name: s.name, done: s.done })),
    openLesson(id, from) {
      setViewMarket(false); setViewLessons(false); setWelcome(false);
      if (id === 'first') { setRunningRaw(null); startFirst(); return; }
      setFirstVisit(false);
      setRunning(id, from);
    },
  };
  function runIntent(intent: Intent) {
    if (intent === 'stay') return;
    setWelcome(false);
    if (intent === 'lessons') setViewLessons(true);
    else if (intent === 'ask') setAsking(true);
    else if (intent === 'market') openMarket();
    else if (intent === 'start') {
      if (!firstVisitDone()) startFirst();
      else { const m = missions?.find((x) => x.playable && !lessonDone(x.id)); if (m) setRunning(m.id); }
    }
  }
  /** Sign in only when a learner explicitly asks to use an account. */
  function requireAccount(intent: Intent) {
    if (!auth.client || auth.session) { runIntent(intent); return; }
    writePending(intent);
    setGate(intent);
  }
  // Signed in (here, or back from Google): continue to what was chosen.
  useEffect(() => {
    if (!auth.session) return;
    const intent = gate ?? readPending();
    writePending(null);
    setGate(null);
    if (intent) runIntent(intent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.session]);
  const gateDialog = gate && auth.client && !auth.session ? (
    <AccountDialog key="gate" session={null} client={auth.client} recovery={false} onRecovered={() => {}} onProgressChanged={() => {}}
      onClose={() => { writePending(null); setGate(null); }} />
  ) : null;
  return <LearningNavProvider value={nav}>{screen()}{gateDialog}</LearningNavProvider>;

  function screen() {
  if (firstVisit) return <FirstVisit onLeave={() => setFirstVisit(false)} onNext={() => { setFirstVisit(false); setRunning('support-resistance'); }} />;
  if (viewLab) return <MarketLab onLeave={() => setViewLab(false)} />;
  if (viewMarket) return <MarketWorkspace onLeave={() => setViewMarket(false)} />;
  if (welcome) {
    const go = (intent: Intent) => () => runIntent(intent);
    const next = !firstVisitDone() ? { label: 'Start with one day', go: go('start') }
      : missions?.some((x) => x.playable && !lessonDone(x.id)) ? { label: 'Go to your next lesson', go: go('start') } : undefined;
    return <Welcome start={next} onLessons={go('lessons')} onAsk={go('ask')} onMarket={go('market')} onLab={openLab} onHome={go('home')}
      onAccount={auth.client && !auth.session ? () => requireAccount('stay') : undefined}
      account={auth.session ? <AccountControl onProgressChanged={() => refreshProgress((v) => v + 1)} /> : undefined} />;
  }
  if (!missions) return (
    <div className="loading">
      <p>{failed ? 'Missions could not be loaded. Reload the page to try again.' : 'Loading missions…'}</p>
      <button className="second" onClick={openMarket}>Open market workspace</button>
    </div>
  );
  const mission = missions.find((m) => m.id === running);
  const source: SessionSource = viewLessons ? 'lesson_list' : 'home';
  const path = lessonPath(missions, startFirst, (id) => setRunning(id, { source }));
  if (!mission && viewLessons) return <Lessons path={path} onLeave={() => setViewLessons(false)} />;
  return mission
    ? <Workspace key={`${mission.id}:${how.recommendationId ?? ''}`} mission={mission} source={how.source} recommendationId={how.recommendationId} onLeave={() => setRunning(null)} />
    : <Entry missions={missions} picker={picker} onOpenMarket={openMarket} onOpenLab={openLab} onOpenLessons={() => setViewLessons(true)} path={path} onStart={setRunning} asking={asking} onAsked={() => setAsking(false)} onOpenGuide={() => setWelcome(true)} onProgressChanged={() => refreshProgress((v) => v + 1)} />;
  }
}
