import type { ReactNode } from 'react';
import { usesLiveInstructor, usesMockLessons, type Mission } from '../api';
import { MarketChart } from '../chart/MarketChart';
import { timeframes } from '../chart/timeframes';
import { LanguageMenu, useLanguage } from '../language/LanguageContext';
import { Coach } from './Coach';
import { DrawRail, drawTools } from './DrawRail';
import { Menu } from './Menu';
import { ReplayBar, stepOf } from './ReplayBar';
import { useSession } from './useSession';

export function Workspace({ mission, picker, onLeave }: { mission: Mission; picker: ReactNode; onLeave(): void }) {
  const { t, heard } = useLanguage();
  const s = useSession(mission.id, heard);
  const { at, count } = stepOf(s);
  const today = s.days[s.days.length - 1];
  const state = !s.session ? 'Loading' : s.beat ? (s.beat.ask && !s.settling ? 'Waiting for you' : s.playing ? 'Lesson playing' : 'Lesson paused') : s.phase === 'done' ? 'Finished' : 'Waiting for you';
  return (
    <main className="workspace">
      <header className="topbar">
        <button className="back" onClick={onLeave} aria-label="Back to all lessons"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4-6 6 6 6" /></svg></button>
        <h1>{t(mission.question)}</h1>
        {s.session && <span className="step">{t(`Step ${at + 1} of ${count}`)}</span>}
        <div className="top-end"><LanguageMenu />{picker}</div>
      </header>
      <DrawRail s={s} />
      <div className="chart-head">
        <span className="instrument">{t('Practice chart')}</span>
        <Menu label={`Timeframe, ${s.timeframe.name}`} button={<b>{s.timeframe.short}</b>}
          items={timeframes.map((f) => ({ id: f.id, label: t(f.name), short: f.short, group: t(f.group), checked: f.id === s.timeframe.id, onPick: () => s.setTimeframe(f) }))} />
        <div className="narrow">
          <Menu label="Draw on the chart" active={!!s.drawTool} button={<span>{t(drawTools.find((d) => d.id === s.drawTool)?.name ?? 'Draw')}</span>}
            items={[...drawTools.map((d) => ({ id: d.id, label: t(d.name), onPick: () => s.setDrawTool(d.id) })), { id: 'undo', label: t('Undo last drawing'), disabled: !s.canUndo, onPick: s.undo }]} />
        </div>
        {today && <p className="price-now">{t('Price')} <b>{today.close.toFixed(1)}</b><span>{today.close >= today.open ? '▲' : '▼'} {Math.abs(today.close - today.open).toFixed(1)} {t(today.close >= today.open ? 'up on the day' : 'down on the day')}</span></p>}
      </div>
      <div className="stage">
        {s.session ? (
          <MarketChart
            days={s.days} timeframe={s.timeframe} viewFrom={s.session.viewFrom} total={s.total} priceRange={s.session.priceRange}
            tool={s.tool} level={s.beat ? null : s.level} drawings={s.drawings} pending={s.pending}
            notes={s.beat ? [] : s.notes.filter((n) => n.afterDay <= s.cursor)} marks={s.say.marks} viewKey={s.viewKey} zoomed={!!s.beat}
            focus={s.tool === 'level' && s.level !== null ? undefined : s.say.focus}
            guess={s.beat ? null : s.phase === 'decide' || (s.phase === 'see' && s.cursor === s.start && s.revealed === s.start) ? s.stance : null}
            pointer={s.pointer} onTouch={() => { if (s.beat && s.playing) s.togglePlay(); }}
            maxVisible={s.phase === 'see' ? s.total : s.revealed}
            onLevel={s.setLevel} onPoint={s.point} onCover={(n) => { if (!s.beat && n !== s.cursor) s.moveTo(n); }}
          />
        ) : <p className="loading">{s.failed || 'Loading the chart…'} {s.failed && <button className="second" onClick={s.restart}>Try again</button>}</p>}
      </div>
      <Coach s={s} context={mission.topic} onLeave={onLeave} />
      <ReplayBar s={s} />
      <footer className="foot"><span>{t('Synthetic data, not a real market')}{usesMockLessons && (usesLiveInstructor ? ' · Questions answered by Sarvam' : ' · Scripted instructor')}</span><span>{t(state)}</span></footer>
    </main>
  );
}
