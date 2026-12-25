import { useState, type ReactNode } from 'react';
import { api, usesLiveInstructor, usesMockLessons, type Mission, type MissionId } from '../api';
import { PreviewChart } from '../chart/PreviewChart';
import { LanguageMenu, useLanguage } from '../language/LanguageContext';
import { useDictation } from '../voice/useVoice';

interface Props { missions: Mission[]; selected: MissionId; picker: ReactNode; onSelect(id: MissionId): void; onStart(id: MissionId): void; onOpenMarket(): void }

export function Entry({ missions, selected, picker, onSelect, onStart, onOpenMarket }: Props) {
  const [text, setText] = useState('');
  const { t, language, heard } = useLanguage();
  const [reason, setReason] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const voice = useDictation(text, setText, language.code);
  const first = missions.find((x) => x.playable)!;
  const match = missions.find((x) => x.id === selected)!;
  const suggested = match.playable ? match : first;

  async function find() {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.matchDifficulty(text);
      heard(r.language);
      onSelect(r.missionId);
      setReason(r.reason);
      setAnswer(r.answer ?? '');
    } catch { setAnswer(''); setReason('That did not go through. Try again, or pick a lesson below.'); }
    setBusy(false);
  }

  return (
    <main className="entry">
      <header className="entry-top"><span className="brand">ChartSense</span><div className="entry-actions"><button className="second" onClick={onOpenMarket}>Open market workspace</button>{picker}</div></header>
      <section className="pitch">
        <h1>{t('What shall we practise today?')}</h1>
        <p className="sub">{t("You don't need to know where to start.")}</p>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void find(); }}>
          <textarea id="difficulty" rows={1} value={text} aria-label="Tell me what you're struggling with" dir="auto" placeholder={t(voice.busy ? 'Writing down what you said…' : voice.listening ? 'Listening… press Stop when done' : "Tell me what you're struggling with, in any language")}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void find(); } }} />
          <div className="composer-row">
            <LanguageMenu />
            <button type="button" className="round" aria-pressed={voice.listening} aria-label={voice.listening ? 'Stop listening' : 'Speak instead of typing'} onClick={voice.toggle}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.2" y="2" width="5.6" height="9.6" rx="2.8" /><path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" /></svg>
            </button>
            <button className="round send" disabled={busy || !text.trim()} aria-label="Ask or find a lesson"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" /></svg></button>
          </div>
        </form>
        {voice.problem && <p className="field-problem" role="status">{voice.problem}</p>}
        <div aria-live="polite">
          {reason && (
            <div className="match">
              {answer && <p className="answer" dir="auto">{answer}</p>}
              <p>{t(reason)} {match.playable ? t('This lesson covers it:') : <>{t("That lesson isn't built yet.")} {t('This one is the closest you can play:')}</>}</p>
              <button className="main" onClick={() => onStart(suggested.id)}>{t(suggested.question)}</button>
            </div>
          )}
        </div>
      </section>
      <section className="shelf" aria-label="Lessons">
        {[first, ...missions.filter((x) => x !== first)].map((x) => (
          <article key={x.id} className={`lesson${x.playable ? ' first' : ''}${reason && x.id === selected ? ' found' : ''}`}>
            <div className="mini"><PreviewChart candles={x.preview.candles} /></div>
            <h2>{t(x.question)}</h2>
            {x.playable
              ? <><p>{t(x.practice)}</p><button className="main big" onClick={() => onStart(x.id)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>{t('Start here')}</button></>
              : <><p>{t(x.topic)}</p><p>{t('Not built yet')}</p></>}
          </article>
        ))}
      </section>
      {usesMockLessons && <p className="prototype-note">Preview lessons use synthetic candles. {usesLiveInstructor ? 'Questions, translation and language detection use Sarvam; the guided steps are scripted.' : 'The instructor is scripted.'} {usesLiveInstructor ? 'Speech is written down by Sarvam Saaras.' : 'Microphone input uses browser speech recognition when supported.'}</p>}
    </main>
  );
}
