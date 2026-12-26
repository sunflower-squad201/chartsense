import { useEffect, useState } from 'react';
import { track } from './analytics/track';
import { api, type Mission, type MissionId } from './api';
import { LanguageProvider } from './language/LanguageContext';
import { Entry } from './entry/Entry';
import { FirstVisit, firstVisitDone } from './first/FirstVisitPage';
import { Welcome, welcomeSeen } from './welcome/Welcome';
import { hasChats } from './entry/chats';
import { lessonDone } from './workspace/useSession';
import { lessonPath, Lessons } from './entry/Lessons';
import { LookPicker, useLook } from './look';
import { Workspace } from './workspace/Workspace';
import { MarketWorkspace } from './workspace/MarketWorkspace';

export const App = () => <LanguageProvider><Shell /></LanguageProvider>;

function Shell() {
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState<MissionId | null>(null);
  const [viewMarket, setViewMarket] = useState(false);
  const [viewLessons, setViewLessons] = useState(false);
  const [firstVisit, setFirstVisit] = useState(false);
  const [look, setLook] = useLook();
  /** Only someone with no history here is shown around. After that it is in the sidebar. */
  const [welcome, setWelcome] = useState(() => !welcomeSeen() && !firstVisitDone() && !hasChats());
  const [asking, setAsking] = useState(false);
  const [, refreshProgress] = useState(0);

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
  if (firstVisit) return <FirstVisit onLeave={() => setFirstVisit(false)} onNext={() => { setFirstVisit(false); setRunning('support-resistance'); }} />;
  if (viewMarket) return <MarketWorkspace onLeave={() => setViewMarket(false)} />;
  if (welcome) {
    const leave = (go?: () => void) => () => { setWelcome(false); go?.(); };
    const next = !firstVisitDone() ? { label: 'Start with one day', go: leave(startFirst) }
      : (() => { const m = missions?.find((x) => x.playable && !lessonDone(x.id)); return m && { label: 'Go to your next lesson', go: leave(() => setRunning(m.id)) }; })();
    return <Welcome start={next} onLessons={leave(() => setViewLessons(true))} onAsk={leave(() => setAsking(true))} onMarket={leave(openMarket)} onHome={leave()} />;
  }
  if (!missions) return (
    <div className="loading">
      <p>{failed ? 'Missions could not be loaded. Reload the page to try again.' : 'Loading missions…'}</p>
      <button className="second" onClick={openMarket}>Open market workspace</button>
    </div>
  );
  const mission = missions.find((m) => m.id === running);
  const path = lessonPath(missions, startFirst, setRunning);
  if (!mission && viewLessons) return <Lessons path={path} onLeave={() => setViewLessons(false)} />;
  return mission
    ? <Workspace key={mission.id} mission={mission} onLeave={() => setRunning(null)} />
    : <Entry missions={missions} picker={picker} onOpenMarket={openMarket} onOpenLessons={() => setViewLessons(true)} path={path} onStart={setRunning} asking={asking} onAsked={() => setAsking(false)} onOpenGuide={() => setWelcome(true)} onProgressChanged={() => refreshProgress((v) => v + 1)} />;
}
