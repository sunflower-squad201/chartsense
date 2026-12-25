import { useEffect, useRef, useState, type ReactNode } from 'react';
import { track } from '../analytics/track';
import { askInstructor } from '../api';
import type { InstructorContext } from '../api/instructorApi';
import { MARKET_TIMEFRAMES, marketApi, type MarketSeries, type MarketTimeframe } from '../api/marketApi';
import { CandleChart, describeDrawing, type Drawing, type DrawingDraft, type Tool } from '../chart/CandleChart';
import { loadDrawings, nextDrawingId, saveDrawings } from '../chart/savedDrawings';

/** The workspace shows one market for now. Drawings are saved per instrument. */
const INSTRUMENT = 'DEMO/USD';
import { SpokenField } from '../voice/SpokenField';

type State = { kind: 'loading' } | { kind: 'ready'; data: MarketSeries } | { kind: 'error'; message: string };
type Panel = 'drawings' | 'ask';
interface Turn { role: 'learner' | 'sense'; text: string }

const svg = (d: ReactNode) => <svg viewBox="0 0 20 20" aria-hidden="true">{d}</svg>;
const TOOLS: { id: Tool; name: string; key: string; icon: ReactNode }[] = [
  { id: 'cursor', name: 'Cursor', key: 'v', icon: svg(<path d="M5 3l10 6.5-4.6 1L8.3 15z" />) },
  { id: 'horizontal_line', name: 'Horizontal line', key: 'h', icon: svg(<><path d="M2.5 10h15" /><circle cx="10" cy="10" r="1.8" /></>) },
  { id: 'trend_line', name: 'Trend line', key: 't', icon: svg(<><path d="M4 15.5 16 4.5" /><circle cx="4" cy="15.5" r="1.8" /><circle cx="16" cy="4.5" r="1.8" /></>) },
  { id: 'area', name: 'Area', key: 'a', icon: svg(<rect x="3.5" y="5.5" width="13" height="9" rx="1" />) },
];
const NAMES: Record<Drawing['type'], string> = { horizontal_line: 'Horizontal line', trend_line: 'Trend line', area: 'Area' };
const icons = {
  trash: svg(<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" />),
  clear: svg(<path d="M4 4l12 12M16 4 4 16" />),
  full: svg(<path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4" />),
  exit: svg(<path d="M7.5 3.5v4h-4M12.5 3.5v4h4M7.5 16.5v-4h-4M12.5 16.5v-4h4" />),
  spark: svg(<path d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6zM15.5 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />),
};

export function MarketWorkspace({ picker, onLeave }: { picker: ReactNode; onLeave(): void }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [timeframe, setTimeframe] = useState<MarketTimeframe>('15m');
  const [drawings, setDrawings] = useState<Drawing[]>(() => loadDrawings(INSTRUMENT));
  const [tool, setTool] = useState<Tool>('cursor');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>('drawings');
  const [full, setFull] = useState(false);
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [asking, setAsking] = useState(false);
  const nextId = useRef(nextDrawingId(drawings));
  useEffect(() => { saveDrawings(INSTRUMENT, drawings); }, [drawings]);
  const body = useRef<HTMLDivElement>(null);
  const tf = MARKET_TIMEFRAMES.find((t) => t.id === timeframe)!;

  useEffect(() => {
    const controller = new AbortController();
    marketApi.candles(controller.signal, timeframe).then(
      (data) => { if (!controller.signal.aborted) setState({ kind: 'ready', data }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: error instanceof Error ? error.message : 'Market data could not be loaded.' });
        track({ name: 'chart_load_failed', reason: 'request' });
      },
    );
    return () => controller.abort();
  }, [attempt, timeframe]);

  // Leaving browser full screen with Esc also leaves ours.
  useEffect(() => {
    const sync = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  function toggleFull() {
    if (full) { if (document.fullscreenElement) void document.exitFullscreen(); setFull(false); return; }
    setFull(true);
    body.current?.requestFullscreen?.().catch(() => { /* the CSS version still fills the window */ });
  }

  function add(draft: DrawingDraft) {
    const drawing = { ...draft, id: nextId.current++ } as Drawing;
    setDrawings((items) => [...items, drawing]);
    setSelectedId(drawing.id);
    setTool('cursor');
    track({ name: 'annotation_created', annotation_type: drawing.type });
  }
  function remove(id: number) {
    const gone = drawings.find((d) => d.id === id);
    setDrawings((items) => items.filter((d) => d.id !== id));
    setSelectedId((s) => (s === id ? null : s));
    if (gone) track({ name: 'annotation_deleted', annotation_type: gone.type });
  }

  // TradingView-style keys: V H T A pick a tool, Delete removes the selection, Esc backs out.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { if (tool !== 'cursor') setTool('cursor'); else setSelectedId(null); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId !== null) { e.preventDefault(); remove(selectedId); return; }
      const pick = TOOLS.find((t) => t.key === e.key.toLowerCase());
      if (pick) setTool(pick.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function ask() {
    const q = question.trim();
    if (!q || asking || state.kind !== 'ready') return;
    setQuestion('');
    setTurns((t) => [...t, { role: 'learner', text: q }]);
    if (!askInstructor) { setTurns((t) => [...t, { role: 'sense', text: 'Sense needs the backend. Start FastAPI and try again.' }]); return; }
    setAsking(true);
    track({ name: 'market_ai_asked' });
    const daily = tf.seconds >= 86_400;
    const recent = state.data.candles.slice(-60);
    const lines = drawings.map((d) => describeDrawing(d, daily));
    const earlier = turns.slice(-4).map((t) => `${t.role === 'learner' ? 'Learner' : 'Sense'}: ${t.text.slice(0, 200)}`);
    const context: InstructorContext = {
      lesson: [
        `Market workspace, free practice on a synthetic DEMO/USD chart of ${tf.name} candles. "day" in the candles below counts candles, not days.`,
        lines.length ? `The learner's drawings: ${lines.join('; ')}.` : 'The learner has not drawn anything yet.',
        earlier.length ? `Earlier: ${earlier.join(' | ')}` : '',
      ].join(' ').slice(0, 1500),
      visible_candles: recent.map((c, i) => ({ day: state.data.candles.length - recent.length + i + 1, open: c.open, high: c.high, low: c.low, close: c.close })),
      learner_level: drawings.find((d) => d.type === 'horizontal_line')?.price ?? null,
      learner_stance: null,
      days_uncovered_since_call: 0,
    };
    try {
      setTurns((t) => [...t, { role: 'sense', text: '' }]);
      const reply = await askInstructor(q, context);
      setTurns((t) => [...t.slice(0, -1), { role: 'sense', text: reply }]);
    } catch {
      setTurns((t) => [...t.slice(0, -1), { role: 'sense', text: 'That did not go through. Try again in a moment.' }]);
    }
    setAsking(false);
  }

  const metadata = state.kind === 'ready' ? state.data.metadata : undefined;
  const daily = tf.seconds >= 86_400;
  return (
    <main className="market-workspace">
      <header className="market-top">
        <button className="second market-back" onClick={onLeave}>← Explore</button>
        <h1>Market workspace</h1>
        {picker}
      </header>
      <div ref={body} className={`market-body${full ? ' full' : ''}`}>
        {state.kind === 'error' && (
          <div role="alert" className="market-message">
            <p>{state.message}</p>
            <button className="second" onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>Try again</button>
          </div>
        )}
        {state.kind === 'loading' && <p role="status" className="market-message">Loading market data…</p>}
        {state.kind === 'ready' && state.data.candles.length === 0 && <p role="status" className="market-message">No candles are available for this market.</p>}
        {state.kind === 'ready' && state.data.candles.length > 0 && metadata && (
          <div className="market-grid">
            <section className="market-stage" aria-label="Market chart">
              <header className="market-instrument">
                <h2>{metadata.instrument}</h2>
                <div className="timeframes" role="radiogroup" aria-label="Timeframe">
                  {MARKET_TIMEFRAMES.map((t) => (
                    <button key={t.id} role="radio" aria-checked={t.id === timeframe} title={t.name}
                      onClick={() => { if (t.id !== timeframe) { setTimeframe(t.id); track({ name: 'market_timeframe_changed', timeframe: t.id }); } }}>{t.label}</button>
                  ))}
                </div>
                <span className="market-mode">{metadata.data_kind === 'synthetic' ? 'Synthetic data' : metadata.data_kind}</span>
                <button className="ask-ai" aria-pressed={panel === 'ask'} onClick={() => setPanel(panel === 'ask' ? 'drawings' : 'ask')}>{icons.spark}Ask Sense</button>
                <button className="chart-icon" aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen (Esc)' : 'Full screen'} onClick={toggleFull}>{full ? icons.exit : icons.full}</button>
              </header>
              <div className="market-work">
                <div className="tool-rail" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
                  {TOOLS.map((t) => (
                    <button key={t.id} className="chart-icon" aria-pressed={tool === t.id} aria-label={t.name} title={`${t.name} (${t.key.toUpperCase()})`} onClick={() => setTool(t.id)}>{t.icon}</button>
                  ))}
                  <span className="tool-gap" />
                  <button className="chart-icon" aria-label="Delete selected drawing" title="Delete selected (Del)" disabled={selectedId === null} onClick={() => selectedId !== null && remove(selectedId)}>{icons.trash}</button>
                  <button className="chart-icon" aria-label="Remove all drawings" title="Remove all drawings" disabled={!drawings.length} onClick={() => { setDrawings([]); setSelectedId(null); }}>{icons.clear}</button>
                </div>
                <div className="market-chart-area" onPointerDown={() => { if (tool === 'cursor') setSelectedId(null); }}>
                  <CandleChart candles={state.data.candles} step={MARKET_TIMEFRAMES.find((t) => t.id === metadata.timeframe)?.seconds ?? tf.seconds} drawings={drawings} tool={tool} selectedId={selectedId} onAdd={add} onSelect={setSelectedId} />
                  {tool !== 'cursor' && <p className="tool-hint">{tool === 'horizontal_line' ? 'Click a price to draw a line.' : 'Click two points, or press and drag.'} Esc to cancel.</p>}
                </div>
              </div>
              <footer className="market-source">
                <span>{metadata.source} · UTC</span>
                <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc.</a>
              </footer>
            </section>

            <aside className="market-notes" aria-label={panel === 'ask' ? 'Ask Sense' : 'Drawings'}>
              <div className="notes-tabs" role="tablist">
                <button role="tab" aria-selected={panel === 'drawings'} onClick={() => setPanel('drawings')}>Drawings{drawings.length > 0 && ` · ${drawings.length}`}</button>
                <button role="tab" aria-selected={panel === 'ask'} onClick={() => setPanel('ask')}>Ask Sense</button>
              </div>
              {panel === 'drawings' ? (
                drawings.length ? (
                  <ul className="drawing-list">
                    {drawings.map((d) => (
                      <li key={d.id} className={d.id === selectedId ? 'selected' : undefined}>
                        <button className="drawing-name" onClick={() => setSelectedId(d.id)}>
                          <b>{NAMES[d.type]}</b>
                          <span>{describeDrawing(d, daily).replace(/^(Horizontal line|Trend line|Area) ?/, '')}</span>
                        </button>
                        <button className="chart-icon" aria-label={`Remove ${describeDrawing(d, daily)}`} onClick={() => remove(d.id)}>{icons.trash}</button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="notes-empty">Pick a tool on the left of the chart. Lines and areas stay in place when you change timeframe.</p>
              ) : (
                <div className="market-ask">
                  <div className="ask-log" aria-live="polite">
                    {turns.length === 0 && <p className="notes-empty">Ask about what you see. Sense reads the latest {Math.min(60, state.data.candles.length)} candles on this timeframe and your drawings. It explains; it does not predict or advise.</p>}
                    {turns.map((t, i) => t.role === 'learner'
                      ? <p key={i} className="ask-me" dir="auto">{t.text}</p>
                      : <p key={i} className={`ask-sense${t.text ? '' : ' thinking'}`} dir="auto">{t.text || 'Sense is thinking…'}</p>)}
                  </div>
                  <SpokenField id="market-question" label="Your question" rows={2} value={question} onChange={setQuestion} onSubmit={() => void ask()}
                    placeholder={drawings.length ? 'Is my line in a sensible place?' : 'Where does price keep turning?'} />
                  <button className="main" disabled={asking || !question.trim()} onClick={() => void ask()}>Ask</button>
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
