import { useState } from 'react';
import { useLanguage } from '../language/LanguageContext';
import { CallSarita } from '../call/CallSarita';
import { SpokenField } from '../voice/SpokenField';
import { useReadAloud } from '../voice/useVoice';
import type { SessionState } from './useSession';
import type { LessonId } from '../catalog';

const SAVED = {
  account: 'Your answer is saved to your account.',
  browser: 'Your answer is saved in this browser. Sign in to keep it in your account.',
  queued: 'Saved in this browser. Saving to your account will be tried again.',
} as const;

/** The instructor panel. Shows the current message only: this is not a chat log. */
export function Coach({ s, lesson, context, onLeave }: { s: SessionState; lesson: string; context: string; onLeave(): void }) {
  const { aloud, setAloud } = s;
  const { t, language, english } = useLanguage();
  const translated = t(s.say.text);
  const narrationReady = language.code === 'en-IN' || translated !== s.say.text || !!s.answered;
  useReadAloud(s.say.quiet || (s.beat?.ask && s.settling) || !narrationReady ? '' : translated, aloud, language.code);
  const drawing = s.drawTool && (s.pending ? 'Click where it should end.' : s.drawTool === 'hline' ? 'Click the price you want to mark.' : `${s.drawTool === 'zone' ? 'Drag a box' : 'Drag a line'} on the chart, or tap two points.`);
  const answering = s.asking && !!s.answered;
  const result = s.phase === 'done' && !s.beat && !s.answered ? s.endings[s.endings.length - 1] : undefined;
  const yours = (!!s.beat?.ask && !s.settling) || (!s.beat && s.phase !== 'done');
  const paused = !!s.beat && !s.beat.ask && !s.playing;
  const where = s.asking ? 'Your question' : drawing ? 'Drawing' : yours ? 'Your turn' : paused ? 'Paused. The chart is yours' : s.beat ? 'Watch' : 'Result';
  const caption = s.failed || drawing || (s.asking && !s.answered ? (s.busy ? 'One moment…' : 'What is confusing? Ask in your own words.') : s.say.text) || 'Setting up the chart…';
  return (
    <section className="coach" aria-label="Instructor">
      <div className="coach-head"><strong>Sarita</strong><button className="tool" aria-pressed={aloud} onClick={() => setAloud(!aloud)}>{t(aloud ? 'Voice on' : 'Voice off')}</button></div>
      <p className="context">{t(context)}</p>
      <div className="message">
        <p className={`where${yours && !s.asking ? ' yours' : ''}`}>{t(where)}</p>
        <div aria-live="polite">
          {result && <p className="result">{t(result.happened)}</p>}
          {result && english(result.happened) && <p className="english" lang="en" dir="ltr">{english(result.happened)}</p>}
          <p className="caption" dir="auto">{t(caption)}</p>
          {english(caption) && <p className="english" lang="en" dir="ltr">{english(caption)}</p>}
        </div>
        {s.saved && !s.beat && <p className="saved-note" role="status">{t(SAVED[s.saved])}</p>}
      </div>
      <div className="answer">
        {s.session && !drawing && (answering
          ? <div className="row"><button className="main" onClick={paused ? s.togglePlay : s.closeAsk}>{t(paused ? 'Keep watching' : 'Back to my turn')}</button></div>
          : s.asking ? null : s.beat ? <LessonControls s={s} /> : <Answer s={s} onLeave={onLeave} />)}
      </div>
      {s.session && <Talk s={s} lesson={lesson} lessonId={s.session.missionId} />}
    </section>
  );
}

/** One place to type or speak. It takes the learner's reason while they predict, and questions the rest of the time. */
function Talk({ s, lesson, lessonId }: { s: SessionState; lesson: string; lessonId: LessonId }) {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const reasoning = !s.beat && s.phase === 'decide' && !!s.stance && !s.asking;
  if (reasoning) return <div className="talk open"><SpokenField id="reasoning" label="Why do you think so? Optional" rows={1} value={s.reason} onChange={s.setReason} onSubmit={() => void s.commit()} placeholder="Why? (optional)" /></div>;
  const send = () => { if (text.trim()) { void s.ask(text); setText(''); } };
  return (
    <form className={`talk${s.asking ? ' open' : ''}`} onSubmit={(e) => { e.preventDefault(); send(); }}>
      <SpokenField id="question" label="Ask a question" rows={1} value={text} onChange={setText} onSubmit={send} placeholder="Ask Sarita anything" />
      <button className="round send" disabled={s.busy || !text.trim()} aria-label="Ask"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" /></svg></button>
      <CallSarita from="lesson" look="text" lesson={lessonId} about={`${t('I am on the ChartSense lesson')} “${t(lesson)}”. ${t('Please explain it to me.')}`}
        onCall={() => { if (s.beat && s.playing) s.togglePlay(); if (s.running) s.playOn(); }} />
    </form>
  );
}

function LessonControls({ s }: { s: SessionState }) {
  const { t } = useLanguage();
  if (s.beat!.ask) return <div className="row">{s.beat!.ask.map((x) => <button key={x.id} className="main" disabled={s.settling} onClick={() => s.makeGuess(x.id)}>{t(x.label)}</button>)}</div>;
  if (!s.playing) return <div className="row"><button className="main" onClick={s.togglePlay}>{t('Keep watching')}</button></div>;
  return null;
}

function Answer({ s, onLeave }: { s: SessionState; onLeave(): void }) {
  const { t } = useLanguage();
  switch (s.phase) {
    case 'mark':
      return (
        <div className="row">
          <button className="second" disabled={s.busy} onClick={s.hint}>{t('Show me where')}</button>
          {s.level !== null && <button className="main" disabled={s.busy} onClick={() => s.keepLevel(s.doubted)}>{t(s.doubted ? 'Keep it here anyway' : 'Use this line')}</button>}
        </div>
      );
    case 'decide':
      return (
        <form className="commit" onSubmit={(e) => { e.preventDefault(); void s.commit(); }}>
          <div className="stances" role="radiogroup" aria-label="What does price do next?">
            {s.answers.map((x) => (
              <label key={x.id}><input type="radio" name="stance" checked={s.stance === x.id} onChange={() => s.setStance(x.id)} />{t(x.label)}</label>
            ))}
          </div>
          {s.stance && <button className="main" disabled={s.busy}>{t('See what happens')}</button>}
        </form>
      );
    case 'see':
      return s.checkIn ? (
        <div className="row">
          <button className="second" disabled={s.busy} onClick={() => s.answer('same')}>{t('Yes, still the same')}</button>
          <button className="second" disabled={s.busy} onClick={() => s.answer('changed')}>{t('No, changed my mind')}</button>
        </div>
      ) : (
        <div className="row">
          {!s.running && <button className="second" disabled={s.busy} onClick={s.next}>{t('One day at a time')}</button>}
          <button className="main" disabled={s.busy && !s.running} onClick={s.playOn}>{t(s.running ? 'Pause' : 'Keep going')}</button>
        </div>
      );
    case 'done':
      return s.endings.length > 1
        ? <div className="row"><button className="second" onClick={s.restart}>{t('Start again')}</button><button className="main" onClick={onLeave}>{t('Done')}</button></div>
        : <div className="row"><button className="second" onClick={onLeave}>{t('Done')}</button><button className="main" disabled={s.busy} onClick={s.otherEnding}>{t('See another ending')}</button></div>;
  }
}
