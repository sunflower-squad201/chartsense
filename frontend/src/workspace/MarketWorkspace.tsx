import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { track } from '../analytics/track';
import { askInstructor } from '../api';
import { candlesForSarita, type View } from '../api/chartForSarita';
import type { InstructorContext } from '../api/instructorApi';
import { DEMO, KNOWN, MARKET_TIMEFRAMES, marketApi, type Instrument, type MarketSeries, type MarketTimeframe } from '../api/marketApi';
import { CandleChart, describeDrawing, type Drawing, type DrawingDraft, type Tool } from '../chart/CandleChart';
import { loadDrawings, nextDrawingId, saveDrawings } from '../chart/savedDrawings';

import { CallSarita } from '../call/CallSarita';
import { Menu } from './Menu';
import { PlanCard } from './PlanCard';
import { SpokenField } from '../voice/SpokenField';
import { activeDrawings, initialMarketNotes, marketNotesReducer } from './marketNotes';

type State = { kind: 'loading' } | { kind: 'ready'; data: MarketSeries } | { kind: 'error'; message: string };
type Panel = 'drawings' | 'ask';

const svg = (d: ReactNode) => <svg viewBox="0 0 20 20" aria-hidden="true">{d}</svg>;
const TOOLS: { id: Tool; name: string; key: string; icon: ReactNode }[] = [
  { id: 'cursor', name: 'Cursor', key: 'v', icon: svg(<path d="M5 3l10 6.5-4.6 1L8.3 15z" />) },
  { id: 'horizontal_line', name: 'Horizontal line', key: 'h', icon: svg(<><path d="M2.5 10h15" /><circle cx="10" cy="10" r="1.8" /></>) },
  { id: 'trend_line', name: 'Trend line', key: 't', icon: svg(<><path d="M4 15.5 16 4.5" /><circle cx="4" cy="15.5" r="1.8" /><circle cx="16" cy="4.5" r="1.8" /></>) },
  { id: 'area', name: 'Zone', key: 'z', icon: svg(<rect x="3.5" y="5.5" width="13" height="9" rx="1" />) },
  { id: 'plan', name: 'Trade plan: entry, stop loss and target', key: 'p', icon: svg(<><path d="M3.5 3.5h13v13h-13zM3.5 11.500h13" /><path d="m6 16 4-4.200M10.500 16l4-4.200" /></>) },
];
/** What is being traded, in words a beginner can use. */
const ABOUT: Record<string, { name: string; kind: string; what: string }> = {
  'BTC/USD': { name: 'Bitcoin', kind: 'Cryptocurrency', what: 'The price of one bitcoin, in US dollars.' },
  'PAXG/USD': { name: 'Gold', kind: 'Metal', what: 'About the price of one ounce of gold, in US dollars. It comes from PAXG, a digital token backed by gold, so it can differ slightly.' },
  'EUR/USD': { name: 'Euro and US dollar', kind: 'Currencies', what: 'How many US dollars one euro buys. When it goes up, the euro is getting stronger.' },
  'DEMO/USD': { name: 'Made-up market', kind: 'For practice', what: 'Not a real thing. The prices are invented so you can practise safely.' },
};
const about = (id: string) => ABOUT[id] ?? { name: id, kind: '', what: '' };
const NAMES: Record<Drawing['type'], string> = { horizontal_line: 'Horizontal line', trend_line: 'Trend line', area: 'Zone', plan: 'Trade plan' };
const icons = {
  trash: svg(<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" />),
  clear: svg(<path d="M4 4l12 12M16 4 4 16" />),
  full: svg(<path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4" />),
  exit: svg(<path d="M7.5 3.5v4h-4M12.5 3.5v4h4M7.5 16.5v-4h-4M12.5 16.5v-4h4" />),
  spark: svg(<path d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6zM15.5 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />),
};

export function MarketWorkspace({ onLeave }: { onLeave(): void }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [timeframe, setTimeframe] = useState<MarketTimeframe>('15m');
  const [markets, setMarkets] = useState<Instrument[]>(KNOWN);
  const [market, setMarket] = useState(DEMO);
  const [notebook, dispatch] = useReducer(marketNotesReducer, DEMO.id, (id) => initialMarketNotes(loadDrawings(id)));
  const { question, turns, asking, scope } = notebook;
  const drawings = activeDrawings(notebook);
  const setDrawings = (update: Drawing[] | ((items: Drawing[]) => Drawing[])) => dispatch({ type: 'drawings', scope, update });
  /** Practice: everything after this moment is hidden, on every timeframe. */
  const [cut, setCut] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState<Tool>('cursor');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>('drawings');
  const [full, setFull] = useState(false);
  const view = useRef<View | null>(null);
  /** The timeframe to return to when a shorter one has no candles that old. */
  const before = useRef<MarketTimeframe>('15m');
  const notes = useRef<HTMLElement>(null);
  const nextId = useRef(nextDrawingId(drawings));
  useEffect(() => { saveDrawings(market.id, notebook.saved); }, [notebook.saved, market.id]);
  useEffect(() => { void marketApi.instruments().then(setMarkets); }, []);
  function openMarket(next: Instrument) {
    if (next.id === market.id) return;
    const saved = loadDrawings(next.id);
    nextId.current = nextDrawingId(saved);
    view.current = null;
    dispatch({ type: 'market', saved });
    setMarket(next); setSelectedId(null); setCut(null); setPlaying(false); setTool('cursor');
    setState({ kind: 'loading' });
    track({ name: 'market_selected', instrument: next.id });
  }
  const body = useRef<HTMLDivElement>(null);
  const tf = MARKET_TIMEFRAMES.find((t) => t.id === timeframe)!;

  useEffect(() => {
    const controller = new AbortController();
    marketApi.candles(controller.signal, timeframe, market.id).then(
      (data) => { if (!controller.signal.aborted) setState({ kind: 'ready', data }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: error instanceof Error ? error.message : 'Market data could not be loaded.' });
        track({ name: 'chart_load_failed', reason: 'request' });
      },
    );
    return () => controller.abort();
  }, [attempt, timeframe, market.id]);

  const all = state.kind === 'ready' ? state.data.candles : [];
  const step = state.kind === 'ready' ? MARKET_TIMEFRAMES.find((t) => t.id === state.data.metadata.timeframe)!.seconds : tf.seconds;
  /** Only candles that had ended by the cut reach the chart/Sarita. The full series is still in this browser. */
  const candles = useMemo(() => (cut === null ? all : all.filter((c) => c.timestamp + step <= cut)), [all, cut, step]);
  const hidden = all.length - candles.length;
  function practise() {
    if (all.length < 40) return;
    // Somewhere in the later part, so there is a past to read and a future to find out.
    const at = Math.floor(all.length * (0.55 + Math.random() * 0.3));
    dispatch({ type: 'practice' });
    view.current = null;
    setCut(all[at].timestamp); setPlaying(false); setSelectedId(null); setTool('cursor');
    track({ name: 'market_practice_started', instrument: market.id });
  }
  function finishPractice() {
    dispatch({ type: 'finish' });
    view.current = null;
    setCut(null); setPlaying(false); setSelectedId(null); setTool('cursor');
  }
  function changeTimeframe(next: MarketTimeframe) {
    if (next === timeframe) return;
    dispatch({ type: 'timeframe' });
    before.current = timeframe;
    view.current = null;
    setState({ kind: 'loading' });
    setPlaying(false); setTimeframe(next);
    track({ name: 'market_timeframe_changed', timeframe: next });
  }
  const forward = () => setCut((c) => (c === null ? c : Math.max(c, candles.length ? candles[candles.length - 1].timestamp + step : c) + step));
  useEffect(() => {
    if (!playing) return;
    if (!hidden) { setPlaying(false); return; }
    const x = setTimeout(forward, 450);
    return () => clearTimeout(x);
  });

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
    if (drawing.type === 'plan') setPanel('drawings');
    track({ name: 'annotation_created', annotation_type: drawing.type });
  }
  function remove(id: number) {
    const gone = drawings.find((d) => d.id === id);
    setDrawings((items) => items.filter((d) => d.id !== id));
    setSelectedId((s) => (s === id ? null : s));
    if (gone) track({ name: 'annotation_deleted', annotation_type: gone.type });
  }

  // TradingView-style keys: V H T Z P pick a tool, Delete removes the selection, Esc backs out.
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
    dispatch({ type: 'ask', scope, text: q });
    if (!askInstructor) {
      dispatch({ type: 'reply', scope, text: 'Sarita needs the backend. Start FastAPI and try again.' });
      return;
    }
    track({ name: 'market_ai_asked' });
    const daily = tf.seconds >= 86_400;
    const { rows, perRow } = candlesForSarita(candles, step, view.current, drawings);
    const lines = drawings.map((d) => describeDrawing(d, daily));
    const earlier = turns.slice(-4).map((t) => `${t.role === 'learner' ? 'Learner' : 'Sarita'}: ${t.text.slice(0, 200)}`);
    const context: InstructorContext = {
      lesson: [
        `Market workspace, free practice on a chart of ${about(market.id).name} (${market.id}), ${market.data_kind === 'historical' ? 'real past prices' : 'made-up prices'}, ${tf.name} candles.${cut !== null ? ' Later candles are hidden from the learner and from you.' : ''}${perRow > 1 ? ` Each row below combines ${perRow} candles.` : ''}`,
        lines.length ? `The learner's drawings: ${lines.join('; ')}.` : 'The learner has not drawn anything yet.',
        earlier.length ? `Earlier: ${earlier.join(' | ')}` : '',
      ].join(' ').slice(0, 1500),
      visible_candles: rows,
      timeframe: tf.name,
      learner_level: drawings.find((d) => d.type === 'horizontal_line')?.price ?? null,
      learner_stance: null,
      days_uncovered_since_call: 0,
    };
    try {
      const reply = await askInstructor(q, context);
      dispatch({ type: 'reply', scope, text: reply });
    } catch {
      dispatch({ type: 'reply', scope, text: 'That did not go through. Try again in a moment.' });
    }
  }

  const metadata = state.kind === 'ready' ? state.data.metadata : undefined;
  const daily = tf.seconds >= 86_400;
  const chosen = drawings.find((d) => d.id === selectedId);
  return (
    <main className="market-workspace">
      <header className="market-top">
        <button className="second market-back" onClick={onLeave}>← Home</button>
        <h1>Market workspace</h1>
      </header>
      <div ref={body} className={`market-body${full ? ' full' : ''}`}>
        {state.kind === 'error' && (
          <div role="alert" className="market-message">
            <p>{state.message}</p>
            <button className="second" onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>Try again</button>
          </div>
        )}
        {state.kind === 'loading' && <p role="status" className="market-message">Loading market data…</p>}
        {state.kind === 'ready' && all.length === 0 && <p role="status" className="market-message">No candles are available for this market.</p>}
        {state.kind === 'ready' && all.length > 0 && candles.length === 0 && (
          <div role="status" className="market-message">
            <p>We do not have {tf.label} candles from that far back. Your practice spot is still there.</p>
            <button className="main" onClick={() => changeTimeframe(before.current)}>Back to {MARKET_TIMEFRAMES.find((t) => t.id === before.current)!.label}</button>
          </div>
        )}
        {state.kind === 'ready' && candles.length > 0 && metadata && (
          <div className="market-grid">
            <section className="market-stage" aria-label="Market chart">
              <header className="market-instrument">
                <div className="instrument-pick">
                  <Menu label={`Instrument, ${about(market.id).name}`} tall button={<b>{about(market.id).name}</b>}
                    items={markets.map((m) => ({ id: m.id, label: about(m.id).name, short: m.available ? about(m.id).kind : 'Not connected', group: m.data_kind === 'historical' ? 'Real past prices' : 'Not real', checked: m.id === market.id, disabled: !m.available, onPick: () => openMarket(m) }))} />
                </div>
                <div className="timeframes" role="radiogroup" aria-label="Timeframe">
                  {MARKET_TIMEFRAMES.map((t) => (
                    <button key={t.id} role="radio" aria-checked={t.id === timeframe} title={t.name}
                      onClick={() => changeTimeframe(t.id)}>{t.label}</button>
                  ))}
                </div>
                {cut === null && <button className="practise" onClick={practise}>Test yourself</button>}
                <button className="ask-ai" aria-pressed={panel === 'ask'} onClick={() => { const open = panel !== 'ask'; setPanel(open ? 'ask' : 'drawings'); if (open) requestAnimationFrame(() => notes.current?.scrollIntoView({ block: 'nearest' })); }}>{icons.spark}Ask Sarita</button>
                <button className="chart-icon" aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen (Esc)' : 'Full screen'} onClick={toggleFull}>{full ? icons.exit : icons.full}</button>
              </header>
              <p className="market-what"><b>{metadata.data_kind === 'synthetic' ? 'Not real prices.' : 'Real past prices.'}</b> {about(market.id).what}</p>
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
                  <CandleChart key={scope} candles={candles} step={step} drawings={drawings} tool={tool} selectedId={selectedId} onAdd={add} onSelect={setSelectedId}
                    onChange={(d) => setDrawings((all) => all.map((x) => (x.id === d.id ? d : x)))} onView={(from, to) => { view.current = { from, to }; }} />
                  {tool !== 'cursor' && <p className="tool-hint">{tool === 'horizontal_line' ? 'Click a price to draw a line.' : tool === 'plan' ? 'Press where you would get in, drag to your stop loss.' : 'Drag across the chart, or tap two points.'} Esc to cancel.</p>}
                </div>
              </div>
              {cut !== null && (
                <div className="practice" role="group" aria-label="Practice">
                  <p>{hidden ? <><b>{hidden} candles are hidden.</b> Mark what matters, decide what you expect, then play.</> : <><b>That is everything.</b> Did it do what you expected?</>} Visual practice only, not a blind assessment.</p>
                  {hidden > 0 ? <>
                    <button className="second" onClick={() => { setPlaying(false); forward(); }}>One candle</button>
                    <button className="main" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
                  </> : <button className="main" onClick={practise}>Try another spot</button>}
                  <button className="tool" onClick={finishPractice}>{hidden ? 'Show everything' : 'Finish'}</button>
                </div>
              )}
              <footer className="market-source">
                <span>{metadata.source}{metadata.data_kind === 'historical' && `, up to ${new Date((all[all.length - 1].timestamp + step) * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`} · UTC</span>
                <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc.</a>
              </footer>
            </section>

            <aside ref={notes} className="market-notes" aria-label={panel === 'ask' ? 'Ask Sarita' : 'Drawings'}>
              <div className="notes-tabs" role="tablist">
                <button role="tab" aria-selected={panel === 'drawings'} onClick={() => setPanel('drawings')}>Drawings{drawings.length > 0 && ` · ${drawings.length}`}</button>
                <button role="tab" aria-selected={panel === 'ask'} onClick={() => setPanel('ask')}>Ask Sarita</button>
              </div>
              {panel === 'drawings' ? (
                drawings.length ? (<>
                  {chosen?.type === 'plan' && <PlanCard key={chosen.id} plan={chosen} candles={candles} step={step} onChange={(d) => setDrawings((all) => all.map((x) => (x.id === d.id ? d : x)))} />}
                  <ul className="drawing-list">
                    {drawings.map((d) => (
                      <li key={d.id} className={d.id === selectedId ? 'selected' : undefined}>
                        <button className="drawing-name" onClick={() => setSelectedId(d.id)}>
                          <b>{NAMES[d.type]}</b>
                          <span>{describeDrawing(d, daily).replace(/^(Horizontal line|Trend line|Zone|Trade plan:) ?/, '')}</span>
                        </button>
                        <button className="chart-icon" aria-label={`Remove ${describeDrawing(d, daily)}`} onClick={() => remove(d.id)}>{icons.trash}</button>
                      </li>
                    ))}
                  </ul>
                </>) : <p className="notes-empty">Pick a tool on the left of the chart. Lines and zones stay in place when you change timeframe.</p>
              ) : (
                <div className="market-ask">
                  <div className="ask-log" aria-live="polite">
                    {turns.length === 0 && <p className="notes-empty">Ask about what you see. Sarita sees the candles on your screen and what you drew. It explains; it does not predict or advise.</p>}
                    {turns.map((t, i) => t.role === 'learner'
                      ? <p key={i} className="ask-me" dir="auto">{t.text}</p>
                      : <p key={i} className={`ask-sense${t.text ? '' : ' thinking'}`} dir="auto">{t.text || 'Sarita is thinking…'}</p>)}
                  </div>
                  <SpokenField key={scope} id="market-question" label="Your question" rows={2} value={question} onChange={(text) => dispatch({ type: 'question', scope, text })} onSubmit={() => void ask()}
                    placeholder={drawings.length ? 'Is my line in a sensible place?' : 'Where does price keep turning?'} />
                  <button className="main" disabled={asking || !question.trim()} onClick={() => void ask()}>Ask</button>
                  <CallSarita from="market" look="text" about="I am practising on a chart in ChartSense, and I want help reading it." />
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
