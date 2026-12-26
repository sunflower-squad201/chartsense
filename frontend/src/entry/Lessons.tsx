import type { Mission, MissionId } from '../api';
import type { Candle } from '../api/types';
import { PreviewChart } from '../chart/PreviewChart';
import { firstVisitDone } from '../first/FirstVisitPage';
import { LanguageMenu, useLanguage } from '../language/LanguageContext';
import { lessonDone } from '../workspace/useSession';
import { localEstimates, MasteryList } from '../learning/MasteryList';

export interface Step { id: MissionId | 'first'; name: string; topic: string; candles: Candle[]; done: boolean; go(): void }

/** One day, then the two halves of it: what the first chart is about. */
const splitting: Candle[] = ([[104, 105, 96, 103], [104, 105, 96, 96.6], [96.6, 103.6, 96.6, 103]] as const).map(([open, high, low, close], index) => ({ index, open, high, low, close }));

/** The path, in the order worth doing it. The home screen offers the first one not done. */
export function lessonPath(missions: Mission[], onFirst: () => void, onStart: (id: MissionId) => void): Step[] {
  return [
    { id: 'first', name: 'Your first chart', topic: 'Candles, timeframes, a zone and a stop loss', candles: splitting, done: firstVisitDone(), go: onFirst },
    ...missions.filter((m) => m.playable).map((m): Step => ({ id: m.id, name: m.question, topic: m.topic, candles: m.preview.candles, done: lessonDone(m.id), go: () => onStart(m.id) })),
  ];
}

export function Lessons({ path, onLeave }: { path: Step[]; onLeave(): void }) {
  const { t } = useLanguage();
  const next = path.findIndex((s) => !s.done), done = path.filter((s) => s.done).length;
  return (
    <main className="lessons">
      <header className="topbar">
        <button className="back" onClick={onLeave} aria-label={t('Back to home')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4-6 6 6 6" /></svg></button>
        <h1>{t('Lessons')}</h1>
        <span className="step">{done} / {path.length} {t('done')}</span>
        <div className="top-end"><LanguageMenu /></div>
      </header>
      <ol className="path">
        {path.map((s, i) => (
          <li key={s.id}>
            <button className={i === next ? 'path-step now' : 'path-step'} onClick={s.go}>
              <span className="path-chart"><PreviewChart candles={s.candles} /></span>
              <span className="path-words"><b>{t(s.name)}</b><span>{t(s.topic)}</span></span>
              <span className="path-state">{s.done ? <><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.6 3.6 7.4-8" /></svg>{t('Done')}</> : i === next ? <span className="main">{t('Start')}</span> : null}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="path-note">{t('Prices in these lessons are made up. You can do them in any order.')}</p>
      <div className="path-progress"><MasteryList estimates={localEstimates()} where="browser" /></div>
    </main>
  );
}
