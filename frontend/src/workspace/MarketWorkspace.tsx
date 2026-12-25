import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { track } from '../analytics/track';
import { marketApi, type MarketSeries } from '../api/marketApi';
import { CandleChart, type PriceAnnotation } from '../chart/CandleChart';

type State = { kind: 'loading' } | { kind: 'ready'; data: MarketSeries } | { kind: 'error'; message: string };

export function MarketWorkspace({ picker, onLeave }: { picker: ReactNode; onLeave(): void }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [price, setPrice] = useState('');
  const [annotations, setAnnotations] = useState<PriceAnnotation[]>([]);
  const nextId = useRef(1);

  useEffect(() => {
    const controller = new AbortController();
    marketApi.candles(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ kind: 'ready', data }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: error instanceof Error ? error.message : 'Market data could not be loaded.' });
        track({ name: 'chart_load_failed', reason: 'request' });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  function addAnnotation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(price);
    if (!price.trim() || !Number.isFinite(value)) return;
    const annotation: PriceAnnotation = { id: nextId.current++, type: 'horizontal_line', price: value };
    setAnnotations((items) => [...items, annotation]);
    setPrice('');
    track({ name: 'annotation_created', annotation_type: annotation.type });
  }

  function removeAnnotation(annotation: PriceAnnotation) {
    setAnnotations((items) => items.filter(({ id }) => id !== annotation.id));
    track({ name: 'annotation_deleted', annotation_type: annotation.type });
  }

  const metadata = state.kind === 'ready' ? state.data.metadata : undefined;
  return (
    <main className="market-workspace">
      <header className="market-top">
        <button className="second market-back" onClick={onLeave}>← Explore</button>
        <h1>Market workspace</h1>
        {picker}
      </header>
      {state.kind === 'loading' && <p role="status" className="market-message">Loading market data…</p>}
      {state.kind === 'error' && (
        <div role="alert" className="market-message">
          <p>{state.message}</p>
          <button className="second" onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>Try again</button>
        </div>
      )}
      {state.kind === 'ready' && state.data.candles.length === 0 && (
        <p role="status" className="market-message">No candles are available for this market.</p>
      )}
      {state.kind === 'ready' && state.data.candles.length > 0 && metadata && (
        <div className="market-grid">
          <section className="market-stage" aria-label="Market chart">
            <header className="market-instrument">
              <h2>{metadata.instrument}</h2>
              <span>{metadata.timeframe}{metadata.currency && ` · ${metadata.currency}`}</span>
              <span className="market-mode">{metadata.data_kind === 'synthetic' ? 'Synthetic data' : metadata.data_kind}</span>
            </header>
            <CandleChart candles={state.data.candles} annotations={annotations} />
            <footer className="market-source">
              <span>{metadata.source} · UTC</span>
              <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc.</a>
            </footer>
          </section>
          <aside className="market-notes" aria-label="Price annotations">
            <h2>Price levels</h2>
            <form onSubmit={addAnnotation}>
              <label htmlFor="annotation-price">Price</label>
              <input id="annotation-price" type="number" step="any" required value={price} onChange={(event) => setPrice(event.target.value)} />
              <button type="submit" className="main">Add horizontal line</button>
            </form>
            {annotations.length > 0 && <ul>{annotations.map((annotation) => (
              <li key={annotation.id}>
                <span>{annotation.price}</span>
                <button type="button" aria-label={`Remove line at ${annotation.price}`} onClick={() => removeAnnotation(annotation)}>Remove</button>
              </li>
            ))}</ul>}
          </aside>
        </div>
      )}
    </main>
  );
}
