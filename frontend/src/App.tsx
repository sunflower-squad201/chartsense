import { useEffect, useState } from 'react';
import { track } from './analytics/track';
import { api, type Mission, type MissionId } from './api';
import { LanguageProvider } from './language/LanguageContext';
import { Entry } from './entry/Entry';
import { LookPicker, useLook } from './look';
import { Workspace } from './workspace/Workspace';
import { MarketWorkspace } from './workspace/MarketWorkspace';

export const App = () => <LanguageProvider><Shell /></LanguageProvider>;

function Shell() {
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<MissionId>('role-reversal');
  const [running, setRunning] = useState<MissionId | null>(null);
  const [viewMarket, setViewMarket] = useState(false);
  const [look, setLook] = useLook();

  useEffect(() => {
    track({ name: 'app_opened' });
    api.listMissions().then(setMissions, () => setFailed(true));
  }, []);
  const picker = <LookPicker look={look} onLook={setLook} />;
  function openMarket() {
    track({ name: 'market_selected', instrument: 'DEMO/USD' });
    setViewMarket(true);
  }
  if (viewMarket) return <MarketWorkspace picker={picker} onLeave={() => setViewMarket(false)} />;
  if (!missions) return (
    <div className="loading">
      <p>{failed ? 'Missions could not be loaded. Reload the page to try again.' : 'Loading missions…'}</p>
      <button className="second" onClick={openMarket}>Open market workspace</button>
    </div>
  );
  const mission = missions.find((m) => m.id === running);
  return mission
    ? <Workspace mission={mission} picker={picker} onLeave={() => setRunning(null)} />
    : <Entry missions={missions} selected={selected} picker={picker} onSelect={setSelected} onOpenMarket={openMarket} onStart={(id) => { setSelected(id); setRunning(id); }} />;
}
