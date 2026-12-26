import type { CSSProperties } from 'react';
import { useLanguage } from '../language/LanguageContext';
import type { SessionState } from './useSession';

const speeds = [1, 1.5, 0.5];

const own = [
  { id: 'mark', name: 'Draw a line' }, { id: 'decide', name: 'Predict' }, { id: 'see', name: 'Uncover' }, { id: 'done', name: 'Result' },
] as const;

/** Lessons with no line to draw skip that step. */
const turns = (s: SessionState) => (s.session?.line === false ? own.slice(1) : own);

export function stepOf(s: SessionState) {
  const mine = turns(s);
  const beats = s.session?.lesson.length ?? 0;
  return { at: s.beat ? s.beatAt! : beats + mine.findIndex((x) => x.id === s.phase), count: beats + mine.length };
}

/** The lesson as a timeline. Filled in the learner's colour wherever it is their turn. */
export function ReplayBar({ s }: { s: SessionState }) {
  const { t } = useLanguage();
  const beats = s.session?.lesson ?? [];
  const { at } = stepOf(s);
  /** The hidden days are opening: the same button plays and pauses them. */
  const opening = !s.beat && s.phase === 'see' && !s.checkIn;
  const moving = opening ? s.running : s.playing && !s.beat?.ask;
  const uncovered = s.total > s.start ? (s.revealed - s.start) / (s.total - s.start) : 0;
  const fill = (i: number) => ({ '--fill': i < at ? 1 : i > at ? 0 : s.beat ? (s.settling ? 0.35 : 0.8) : s.phase === 'see' ? uncovered : s.phase === 'done' ? 1 : 0.12 }) as CSSProperties;
  return (
    <div className="bar" role="group" aria-label="Lesson playback">
      <button className="play" onClick={opening ? s.playOn : s.togglePlay} disabled={!opening && (!s.beat || !!s.beat.ask)} aria-label={moving ? 'Pause the lesson' : 'Play the lesson'}>
        <svg viewBox="0 0 20 20" aria-hidden="true">{moving ? <path d="M5 3h3.6v14H5zM11.4 3H15v14h-3.6z" /> : <path d="M5 2.8v14.4L17 10z" />}</svg><span aria-hidden="true">{t(moving ? 'Pause' : 'Play')}</span>
      </button>
      <ol className="timeline">
        {beats.map((b, i) => (
          <li key={b.name} className={b.ask ? 'turn' : ''} aria-current={i === at ? 'step' : undefined}>
            <button onClick={() => s.playFrom(i)} title={`Play from "${b.name}"`}><i style={fill(i)} /><span>{t(b.name)}</span></button>
          </li>
        ))}
        {turns(s).map((x, k) => {
          const i = beats.length + k, back = k === 0 && !!s.beat;
          return (
            <li key={x.id} className={x.id === 'done' ? '' : 'turn'} aria-current={i === at ? 'step' : undefined}>
              <button disabled={!back} onClick={s.takeOver} title={back ? 'Skip to your turn' : x.name}><i style={fill(i)} /><span>{t(x.name)}</span></button>
            </li>
          );
        })}
      </ol>
      <button className="tool speed" title="Lesson speed" aria-label={`Lesson speed, ${s.speed} times`} onClick={() => s.setSpeed(speeds[(speeds.indexOf(s.speed) + 1) % speeds.length])}>{s.speed}×</button>
      <button className="tool ask-toggle" aria-pressed={s.asking} onClick={s.asking ? s.closeAsk : s.openAsk} disabled={!s.session} aria-label={t(s.asking ? 'Close' : 'Ask Sarita')}>{t(s.asking ? 'Close' : 'Ask')}</button>
    </div>
  );
}
