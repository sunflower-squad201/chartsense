import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Mission, type MissionId } from '../api';
import { PreviewChart } from '../chart/PreviewChart';
import { LanguageMenu, useLanguage } from '../language/LanguageContext';
import { CallSarita } from '../call/CallSarita';
import { AccountControl } from '../auth/AccountControl';
import type { Step } from './Lessons';
import { useDictation } from '../voice/useVoice';
import { useChats, type ChatMessage } from './chats';

interface Props { missions: Mission[]; picker: ReactNode; onStart(id: MissionId): void; onOpenMarket(): void; onOpenLab(): void; onOpenLessons(): void; onOpenGuide(): void; path: Step[]; /** Came here to ask: put the cursor in the box. */ asking: boolean; onAsked(): void; onProgressChanged(): void }

const STARTERS = ['What is a candle?', 'Why does price keep stopping at the same level?', 'How do I know when a trend is changing?'];
const wide = (px: number) => typeof window !== 'undefined' && window.matchMedia?.(`(min-width: ${px}px)`).matches;

const Icon = {
  panel: <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="3" /><path d="M7.5 3.5v13" /></svg>,
  lessons: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5.2C8.3 4 5.9 3.6 3 3.8v11.4c2.900-.2 5.300.2 7 1.400 1.700-1.200 4.100-1.600 7-1.400V3.800c-2.900-.2-5.300.2-7 1.400zM10 5.200v11.400" /></svg>,
  chat: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 15.5 3 18l3.4-1.5A7.5 7.5 0 1 0 4 15.5Z" /><path d="M7 10h.01M10 10h.01M13 10h.01" /></svg>,
  plus: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>,
  chart: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 16.5h14M6 13V8M10 13V4.5M14 13V9.5" /></svg>,
  close: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg>,
  guide: <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" /><path d="M7.8 7.8c.2-3 4.6-2.900 4.600 0 0 2-2.300 1.900-2.300 3.900M10.100 14.200v.1" /></svg>,
  play: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>,
};

export function Entry({ missions, picker, onStart, onOpenMarket, onOpenLab, onOpenLessons, onOpenGuide, path, asking, onAsked, onProgressChanged }: Props) {
  const { t, language, heard } = useLanguage();
  const chats = useChats();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  /** Someone new sees one thing to do. Chats and lessons stay one tap away. */
  const newcomer = !chats.chats.length && !path.some((s) => s.done);
  const [railOpen, setRailOpen] = useState(() => wide(900) && !newcomer);
  const voice = useDictation(text, setText, language.code);
  const end = useRef<HTMLDivElement>(null);
  const first = missions.find((x) => x.playable)!;
  const next = path.find((x) => !x.done);
  const messages = chats.active?.messages ?? [];

  useEffect(() => { if (asking) { document.getElementById('difficulty')?.focus(); onAsked(); } }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length, busy, chats.active?.id]);
  useEffect(() => {
    if (!railOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !wide(900)) setRailOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [railOpen]);
  const closeOnNarrow = (px: number, close: () => void) => { if (!wide(px)) close(); };

  async function send(question = text) {
    const q = question.trim();
    if (!q || busy) return;
    const earlier: { question: string; answer: string }[] = [];
    messages.forEach((m, i) => { const next = messages[i + 1]; if (m.role === 'learner' && next?.role === 'sense' && next.text) earlier.push({ question: m.text, answer: next.text }); });
    setText('');
    setBusy(true);
    const id = chats.append(chats.active?.id ?? null, { role: 'learner', text: q });
    try {
      const r = await api.matchDifficulty(q, earlier);
      heard(r.language);
      chats.append(id, { role: 'sense', text: r.answer ?? '', missionId: r.missionId, reason: r.reason });
    } catch {
      chats.append(id, { role: 'sense', text: '', failed: true });
    }
    setBusy(false);
  }

  const composer = (
    <>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea id="difficulty" rows={1} value={text} aria-label="Ask Sarita anything about charts" dir="auto"
          placeholder={t(voice.busy ? 'Writing down what you said…' : voice.listening ? 'Listening… press Stop when done' : messages.length ? 'Ask a follow-up' : "Tell me what you're struggling with, in any language")}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <div className="composer-row">
          <LanguageMenu />
          <button type="button" className="round" aria-pressed={voice.listening} aria-label={voice.listening ? 'Stop listening' : 'Speak instead of typing'} onClick={voice.toggle}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.2" y="2" width="5.6" height="9.6" rx="2.8" /><path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" /></svg>
          </button>
          <CallSarita from={messages.length ? 'chat' : 'home'} look="composer"
            about={messages.length ? t('I have a question about something I was learning in ChartSense.') : t('I am new to charts. Can you explain how they work?')}
            nextStep={next ? { label: next.name, go: next.go } : undefined} />
          <button className="round send" disabled={busy || !text.trim()} aria-label="Send"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" /></svg></button>
        </div>
      </form>
      {voice.problem && <p className="field-problem" role="status">{voice.problem}</p>}
    </>
  );

  function reply(m: ChatMessage, key: number) {
    if (m.failed) return <div key={key} className="sense"><p>{t('That did not go through. Try again, or pick a lesson.')}</p></div>;
    const match = missions.find((x) => x.id === m.missionId);
    const lesson = match?.playable ? match : first;
    // Suggest each lesson once per chat: repeating the same card under every answer is noise.
    const offered = messages.slice(0, key).some((p) => p.role === 'sense' && p.missionId && (missions.find((x) => x.id === p.missionId)?.playable ? p.missionId : first.id) === lesson.id);
    return (
      <div key={key} className="sense">
        {m.text && <p dir="auto">{m.text}</p>}
        {match && !offered && (
          <article className="suggest">
            <div className="suggest-chart"><PreviewChart candles={lesson.preview.candles} /></div>
            <div className="suggest-body">
              <p className="suggest-why">{m.reason && t(m.reason)} {match.playable ? t('This lesson covers it:') : <>{t("That lesson isn't built yet.")} {t('This one is the closest you can play:')}</>}</p>
              <h3>{t(lesson.question)}</h3>
              <button className="main" onClick={() => onStart(lesson.id)}>{Icon.play}{t('Start')}</button>
            </div>
          </article>
        )}
      </div>
    );
  }

  return (
    <main className={`home${railOpen ? ' side-open' : ''}`}>
      {railOpen && <button className="scrim" tabIndex={-1} aria-hidden="true" onClick={() => setRailOpen(false)} />}
      {railOpen && (
        <aside className="side" aria-label="Chats">
          <div className="side-head">
            <span className="brand">ChartSense</span>
            <button className="icon" aria-label="Hide sidebar" onClick={() => setRailOpen(false)}>{Icon.panel}</button>
          </div>
          <nav className="side-nav">
            <button className="side-item" onClick={() => { chats.startNew(); closeOnNarrow(900, () => setRailOpen(false)); }}>{Icon.plus}{t('New chat')}</button>
            <button className="side-item" onClick={onOpenLessons}>{Icon.lessons}{t('Lessons')}</button>
            <button className="side-item" onClick={onOpenMarket}>{Icon.chart}{t('Market workspace')}</button>
            <button className="side-item" onClick={onOpenLab}>{Icon.chart}Market Twins</button>
            <button className="side-item" onClick={onOpenGuide}>{Icon.guide}{t('How it works')}</button>
          </nav>
          <p className="side-label">{t('Recent')}</p>
          {chats.chats.length ? (
            <ul className="side-chats">
              {chats.chats.map((c) => (
                <li key={c.id} className={c.id === chats.active?.id ? 'current' : undefined}>
                  <button className="side-chat" dir="auto" aria-current={c.id === chats.active?.id ? 'page' : undefined}
                    onClick={() => { chats.open(c.id); closeOnNarrow(900, () => setRailOpen(false)); }}>{Icon.chat}<span>{c.title}</span></button>
                  <button className="side-remove" aria-label={`Delete chat: ${c.title}`} onClick={() => chats.remove(c.id)}>{Icon.close}</button>
                </li>
              ))}
            </ul>
          ) : <p className="side-empty">{t('Your questions are kept here, in this browser only.')}</p>}
          <div className="side-foot">{picker}</div>
        </aside>
      )}

      <section className={`thread${messages.length ? '' : ' empty'}`} aria-label="Chat with Sarita">
        <header className="thread-head">
          {!railOpen && <button className="icon" aria-label="Show sidebar" onClick={() => setRailOpen(true)}>{Icon.panel}</button>}
          <h1 dir="auto">{chats.active ? chats.active.title : t('New chat')}</h1>
          <AccountControl onProgressChanged={onProgressChanged} />
        </header>
        <div className="thread-body" aria-live="polite">
          {messages.length ? (
            <div className="thread-inner">
              {messages.map((m, i) => m.role === 'learner'
                ? <p key={i} className="bubble" dir="auto">{m.text}</p>
                : reply(m, i))}
              {busy && <p className="thinking">{t('Sarita is thinking…')}</p>}
              <div ref={end} />
            </div>
          ) : (
            <div className="hello">
              {newcomer ? (
                <>
                  <h2>{t('New to charts? Start with one day.')}</h2>
                  <p className="sub">{t('Sarita shows you, you try it. A few minutes, nothing to know first.')}</p>
                  <button className="main big start" onClick={path[0].go}>{Icon.play}{t('Start')}</button>
                  <button className="second" onClick={onOpenLab}>Explore Market Twins</button>
                  <p className="or">{t('Or ask anything')}</p>
                  {composer}
                </>
              ) : (
                <>
                  <h2>{t('What shall we practise today?')}</h2>
                  {next && <button className="next" onClick={next.go}><span className="next-chart"><PreviewChart candles={next.candles} /></span><span className="next-words"><small>{t('Next lesson')}</small><b>{t(next.name)}</b></span><span className="next-play">{Icon.play}</span></button>}
                  {composer}
                  <div className="starters">
                    {STARTERS.map((x) => <button key={x} className="starter" disabled={busy} onClick={() => void send(t(x))}>{t(x)}</button>)}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        {messages.length > 0 && <footer className="thread-foot">{composer}</footer>}
      </section>

    </main>
  );
}
