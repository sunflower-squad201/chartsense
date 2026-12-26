import { useEffect, useRef, useState } from 'react';
import { CallSarita } from '../call/CallSarita';
import { LanguageMenu, useLanguage } from '../language/LanguageContext';
import { getReady, hush, rememberVoice, say as sayAloud, voiceOn, type Spoken } from '../voice/narrator';
import { mountFirstVisit } from './firstVisit';
import { lines, type Line } from './script';
import { firstVisitSpoken, firstVisitText } from './locale';

const KEY = 'chartsense.first-visit';
export const firstVisitDone = () => { try { return localStorage.getItem(KEY) === 'done'; } catch { return false; } };
export const markFirstVisitDone = () => { try { localStorage.setItem(KEY, 'done'); } catch { /* it is simply offered again */ } };

/** Use the selected language; offer Roman-script Hinglish separately from Hindi. */
export function FirstVisit({ onLeave, onNext }: { onLeave(): void; onNext(): void }) {
  const { t, language, showEnglish } = useLanguage();
  const [preferHinglish, setPreferHinglish] = useState(false);
  const hinglish = language.code === 'hi-IN' && preferHinglish;
  const root = useRef<HTMLElement>(null);
  const visit = useRef<ReturnType<typeof mountFirstVisit> | null>(null);
  const callOpen = useRef(false);
  const text = useRef((line: Line) => line[1]);
  const english = useRef<(line: Line) => string>(() => '');
  text.current = (line) => firstVisitText(line, language.code, hinglish, t);
  english.current = (line) => { const shown = firstVisitText(line, language.code, hinglish, t); return showEnglish && language.code !== 'en-IN' && shown !== line[1] ? line[1] : ''; };
  const say = (h: string, e: string) => text.current([h, e]);
  const [voice, setVoice] = useState(voiceOn);
  const [silent, setSilent] = useState(false);
  /** Nothing yet if the translation has not arrived: she would read English with the wrong accent. */
  const spoken = (line: Line): Spoken | null => firstVisitSpoken(line, language.code, t);
  const speak = useRef<(line: Line) => Promise<unknown>>(async () => {});
  speak.current = async (line) => {
    const s = voice ? spoken(line) : null;
    if (!s) { hush(); return; }
    setSilent(!(await sayAloud(s)));
  };
  const next = useRef(onNext);
  next.current = onNext;

  useEffect(() => {
    const v = mountFirstVisit(root.current!, { text: (l) => text.current(l), english: (l) => english.current(l), speak: (l) => speak.current(l), hush, onDone: markFirstVisitDone, onNext: () => next.current() });
    visit.current = v;
    const away = () => v.hold(document.hidden || callOpen.current);
    document.addEventListener('visibilitychange', away);
    return () => { document.removeEventListener('visibilitychange', away); v.destroy(); visit.current = null; };
  }, []);
  useEffect(() => { visit.current?.refresh(); }, [hinglish, language.code, t, showEnglish]);
  const saying = `${voice}|${hinglish}|${language.code}|${!!spoken(lines.price)}`;
  const said = useRef(saying);
  useEffect(() => { if (said.current !== saying) { said.current = saying; visit.current?.repeat(); } }, [saying]);
  useEffect(() => (voice && (language.code === 'hi-IN' || language.code === 'en-IN') ? getReady(Object.values(lines).flatMap((l) => spoken(l) ?? [])) : undefined), [voice, hinglish, language.code]);

  return (
    <main className="first-visit" ref={root}>
      <header className="topbar">
        <button className="back" onClick={onLeave} aria-label={t('Back to home')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4-6 6 6 6" /></svg></button>
        <h1>{t('Your first chart')}</h1>
        <nav id="steps" aria-label={t('Parts of this lesson')} />
        <CallSarita from="first-visit" look="compact" about={say('ChartSense pe mera pehla chart chal raha hai, aur candle samajh nahi aayi.', 'I am on my first chart in ChartSense, and I did not understand candles.')}
          onCall={() => { callOpen.current = true; visit.current?.hold(true); }}
          onClose={() => { callOpen.current = false; visit.current?.hold(document.hidden); }} />
      </header>
      <div id="stage" className="fv-stage">
        <svg id="c" role="img" aria-label={t('Practice price chart')} />
        <div id="tf" role="group" aria-label={t('Timeframe')} hidden />
        <button className="grip" id="gl" hidden aria-label={t('Pull the day apart, left side')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4 6 10l6 6" /></svg></button>
        <button className="grip" id="gr" hidden aria-label={t('Pull the day apart, right side')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 4 6 6-6 6" /></svg></button>
        <button className="grip" id="stopGrip" hidden role="slider" aria-label={t('Stop loss price')} aria-valuemin={93} aria-valuemax={103}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5-5 5 5M5 12l5 5 5-5" /></svg></button>
      </div>
      <section className="fv-talk" aria-label="Sarita">
        <div id="words" title={t('Tap to skip ahead')}><p className="fv-who">Sarita</p><p id="prev" dir="auto" /><p id="line" dir="auto" aria-live="polite" /><p id="line-en" className="english" lang="en" dir="ltr" /></div>
        <div id="act" />
      </section>
      <footer className="fv-foot"><span>{say('Banaya hua data. Asli company nahi.', 'Made-up data. Not a real company.')}</span>
        <span className="fv-switches">
          <button className="fv-voice" aria-pressed={voice} onClick={() => { rememberVoice(!voice); setVoice(!voice); setSilent(false); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8v4h3l4 3.5v-11L6 8z" />{voice ? <path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.3 5.2a7 7 0 0 1 0 9.6" /> : <path d="m13.5 8 4 4m0-4-4 4" />}</svg>
            {silent && voice ? say('Awaaz nahi mili', 'No voice here') : voice ? say('Awaaz chalu', 'Voice on') : say('Awaaz band', 'Voice off')}
          </button>
          {language.code === 'hi-IN' && <button aria-pressed={hinglish} onClick={() => setPreferHinglish(!hinglish)}>{hinglish ? 'हिन्दी' : 'Hinglish'}</button>}
          <LanguageMenu />
        </span>
      </footer>
    </main>
  );
}
