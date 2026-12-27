import { useEffect, useState } from 'react';
import { MARKET_TIMEFRAMES, type MarketCandle } from '../api/marketApi';
import { CandleChart } from '../chart/CandleChart';

type Scenario = { scenario_id: string; instrument: string; timeframe: string; candles: MarketCandle[]; hidden_count: number; generation_mode: string };
type Twin = { scenarios: [Scenario, Scenario] };
const root = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
const noOp = () => {};

/** Guest-only, synthetic demonstration. Replay is controlled by an explicit user action. */
export function MarketLab({ onLeave }: { onLeave(): void }) {
  const [pair, setPair] = useState<Twin | null>(null);
  const [reveal, setReveal] = useState(0);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [observation, setObservation] = useState('');
  const [feedback, setFeedback] = useState('');
  const [question, setQuestion] = useState('');
  const [selected, setSelected] = useState(0);
  const [reply, setReply] = useState('');
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void fetch(`${root}/api/lab/twins?reveal=${reveal}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => { if (!r.ok) throw new Error('Market Twins is unavailable.'); return await r.json() as Twin; })
      .then((data) => {
        if (!Array.isArray(data.scenarios) || data.scenarios.length !== 2 || data.scenarios.some((s) => !Array.isArray(s.candles) || !s.candles.length)) throw new Error('The scenario data is incomplete.');
        if (!controller.signal.aborted) setPair(data);
      }).catch(() => { if (!controller.signal.aborted) setError('Could not load the synthetic comparison. Check that the ChartSense backend is running.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reveal, retry]);
  const hidden = pair ? Math.max(...pair.scenarios.map((s) => s.hidden_count)) : 0;
  async function ask() {
    const scenario = pair?.scenarios[selected];
    if (!scenario || !question.trim() || asking) return;
    setAsking(true); setReply('');
    try {
      const response = await fetch(`${root}/api/lab/twins/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chart: selected, reveal, message: question.trim().slice(0, 2000) }) });
      if (!response.ok) throw new Error('Provider unavailable');
      const result = await response.json();
      if (typeof result.reply !== 'string' || !result.reply.trim()) throw new Error('Invalid reply');
      setReply(result.reply);
    } catch { setReply('Live Sarita is unavailable at the moment. Please try again; no simulated answer was substituted.'); }
    finally { setAsking(false); }
  }
  return <main className="market-workspace market-lab">
    <header className="market-top"><button className="second market-back" onClick={onLeave}>← Home</button><h1>Market Twins</h1></header>
    <p className="lab-intro">Two similar market structures. Different possible outcomes. Compare what you can see before revealing what happened next.</p>
    <p className="lab-notice">Synthetic demonstration · Discovered from generated test CSV · No real prices or validated mastery score</p>
    {error && <div className="market-message" role="alert"><p>{error}</p><button className="second" onClick={() => setRetry((n) => n + 1)}>Retry</button></div>}
    {!pair && loading && <p role="status">Discovering similar market structures…</p>}
    {pair && <>
      <div className="lab-twins">
        {pair.scenarios.map((scenario, i) => <section className="market-stage lab-chart" key={scenario.scenario_id} aria-label={`Chart ${i === 0 ? 'A' : 'B'}`}>
          <header className="market-instrument"><h2>Chart {i === 0 ? 'A' : 'B'}</h2><span>{scenario.instrument} · {scenario.timeframe}</span></header>
          <CandleChart candles={scenario.candles} step={MARKET_TIMEFRAMES.find((t) => t.id === scenario.timeframe)?.seconds ?? 900} drawings={[]} tool="cursor" selectedId={null} onAdd={noOp} onSelect={noOp} onChange={noOp} />
          <footer className="market-source">{scenario.hidden_count} candles still hidden</footer>
        </section>)}
      </div>
      <section className="market-stage lab-experiment">
        <h2>What can you conclude from both charts?</h2>
        <div className="lab-options" role="radiogroup" aria-label="Your observation">
          {[
            ['same', 'Similar structures guarantee the same outcome.'],
            ['uncertain', 'Similar structures do not guarantee the same outcome.'],
            ['opposite', 'One of them must reverse because they look similar.'],
          ].map(([value, label]) => <label key={value}><input type="radio" name="lab-observation" checked={observation === value} onChange={() => { setObservation(value); setFeedback(''); }} disabled={reveal > 0} />{label}</label>)}
        </div>
        <div className="lab-actions">
          <button className="second" disabled={!observation || reveal > 0} onClick={() => setFeedback(observation === 'uncertain' ? 'Supported principle: an observable pattern is not a guarantee. Compare the subsequent candles to explore why.' : 'That conclusion goes beyond the visible evidence. A similar pattern does not determine the future.')}>Check observation</button>
          <button className="main" disabled={loading || asking || !hidden || !feedback} onClick={() => setReveal((n) => n + 1)}>Reveal one candle</button>
          <button className="second" disabled={loading || asking || !hidden || !feedback} onClick={() => setReveal((n) => n + hidden)}>Reveal remaining</button>
        </div>
        {feedback && <p role="status">{feedback} This checks one concept, not your overall skill.</p>}
        {hidden === 0 && <p>Compare the actual subsequent price movement in each chart. What changed, and what could not have been known before replay?</p>}
      </section>
      <section className="market-stage lab-experiment">
        <h2>Ask Sarita about the visible evidence</h2>
        <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <label htmlFor="lab-chart-select">Chart</label><select id="lab-chart-select" disabled={asking} value={selected} onChange={(e) => setSelected(Number(e.target.value))}><option value={0}>Chart A</option><option value={1}>Chart B</option></select>
          <label htmlFor="lab-question">Your question</label><textarea id="lab-question" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Where did price react before?" />
          <button className="main" disabled={asking || loading || !question.trim()}>{asking ? 'Thinking…' : 'Ask Sarita'}</button>
        </form>
        {reply && <p dir="auto" role="status">{reply}</p>}
      </section>
    </>}
  </main>;
}
