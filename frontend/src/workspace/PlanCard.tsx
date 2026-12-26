import { useEffect, useState } from 'react';
import type { MarketCandle } from '../api/marketApi';
import type { Drawing } from '../chart/CandleChart';
import { flip, forRise, measure, outcome, OUTCOMES, problem, showRatio } from '../chart/plan';
import { showGap, showPrice } from '../chart/price';

type PlanDrawing = Extract<Drawing, { type: 'plan' }>;

/** The plan in words and numbers. Typing here and dragging on the chart change the same thing. */
export function PlanCard({ plan, candles, step, onChange }: { plan: PlanDrawing; candles: MarketCandle[]; step: number; onChange(p: PlanDrawing): void }) {
  const values = { entry: showPrice(plan.a.price), stop: showPrice(plan.stop), target: showPrice(plan.target) };
  const [typed, setTyped] = useState(values);
  const [wrong, setWrong] = useState('');
  useEffect(() => { setTyped(values); setWrong(''); }, [plan]);
  const rise = forRise(plan), m = measure(plan);

  function type(key: keyof typeof values, text: string) {
    const all = { ...typed, [key]: text };
    setTyped(all);
    const entry = Number(all.entry), next: PlanDrawing = { ...plan, a: { ...plan.a, price: entry }, b: { ...plan.b, price: entry }, stop: Number(all.stop), target: Number(all.target) };
    const why = Object.values(all).some((x) => !x.trim()) ? 'Fill in all three prices.' : problem(next);
    setWrong(why ?? '');
    return why ? undefined : next;
  }
  const field = (key: keyof typeof values, label: string) => (
    <label className={`plan-${key}`}><span>{label}</span>
      <input type="text" inputMode="decimal" value={typed[key]} aria-invalid={!!wrong} onChange={(e) => type(key, e.target.value)}
        onBlur={(e) => { const next = type(key, e.target.value); if (next && typed[key] !== values[key]) onChange(next); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
  return (
    <section className="plan-card" aria-label="Trade plan">
      <div className="notes-tabs" role="radiogroup" aria-label="What you expect">
        <button role="radio" aria-checked={rise} onClick={() => !rise && onChange({ ...plan, ...flip(plan) })}>I expect a rise</button>
        <button role="radio" aria-checked={!rise} onClick={() => rise && onChange({ ...plan, ...flip(plan) })}>I expect a fall</button>
      </div>
      {field('target', 'Target: take the gain')}
      {field('entry', rise ? 'Entry: buy' : 'Entry: sell')}
      {field('stop', 'Stop loss: get out')}
      {wrong && <p className="plan-wrong" role="alert">{wrong}</p>}
      <p className="plan-ratio"><span>Risk to target</span><b>{showRatio(m.ratio)}</b></p>
      <p>If you are wrong, you lose about <b>{showGap(m.risk, plan.a.price)}</b>. If you are right, you gain about <b>{showGap(m.gain, plan.a.price)}</b>.{m.ratio < 1 && ' That is risking more than you aim to gain.'}</p>
      <p className="plan-outcome" role="status">{OUTCOMES[outcome(plan, candles, step)]}</p>
    </section>
  );
}
