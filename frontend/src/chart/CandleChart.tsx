import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CandlestickSeries, LineStyle, ColorType, CrosshairMode, createChart,
  type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type UTCTimestamp,
} from 'lightweight-charts';
import { track } from '../analytics/track';
import type { MarketCandle } from '../api/marketApi';
import { useChartColours } from './theme';

/** A point on the chart in market terms, so it survives panning, zooming and changing timeframe. */
export interface ChartPoint { time: number; price: number }
export type Drawing =
  | { id: number; type: 'horizontal_line'; price: number }
  | { id: number; type: 'trend_line'; a: ChartPoint; b: ChartPoint }
  | { id: number; type: 'area'; a: ChartPoint; b: ChartPoint };
export type DrawingDraft = Drawing extends infer D ? (D extends Drawing ? Omit<D, 'id'> : never) : never;
export type Tool = 'cursor' | Drawing['type'];

const dateFormat = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
});
const dayFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const VISIBLE_BARS = 140;
const DRAG_PX = 6;

interface Props {
  candles: MarketCandle[];
  /** Seconds per candle. */
  step: number;
  drawings: Drawing[];
  tool: Tool;
  selectedId: number | null;
  onAdd(drawing: DrawingDraft): void;
  onSelect(id: number | null): void;
}

export function CandleChart({ candles, step, drawings, tool, selectedId, onAdd, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const colours = useChartColours();
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const [, setFrame] = useState(0);
  const [pending, setPending] = useState<{ a: ChartPoint; b: ChartPoint; down: { x: number; y: number } } | null>(null);
  const hovered = candles.findIndex((candle) => candle.timestamp === hoverTime);
  const index = hovered >= 0 ? hovered : Math.min(selection ?? candles.length - 1, candles.length - 1);
  const active = candles[index];
  const daily = step >= 86_400;

  useEffect(() => {
    if (!host.current) return;
    const instance = createChart(host.current, {
      autoSize: true,
      layout: { attributionLogo: true, fontFamily: "'Figtree Variable', sans-serif" },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 6 },
      crosshair: { mode: CrosshairMode.Normal },
    });
    chart.current = instance;
    series.current = instance.addSeries(CandlestickSeries, {
      upColor: '#258370', downColor: '#b24b4b', borderVisible: false,
      wickUpColor: '#258370', wickDownColor: '#b24b4b',
      priceLineVisible: false, lastValueVisible: true,
    });
    const move = (event: MouseEventParams) => setHoverTime(typeof event.time === 'number' ? event.time : null);
    instance.subscribeCrosshairMove(move);
    // The overlay follows the chart. Redraw only when the mapping from market to screen changes.
    let last = '';
    let raf = 0;
    const watch = () => {
      const s = series.current; const ts = chart.current?.timeScale();
      if (s && ts) {
        const signature = `${ts.logicalToCoordinate(0 as never)}|${ts.logicalToCoordinate(10 as never)}|${s.priceToCoordinate(100)}|${s.priceToCoordinate(101)}|${host.current?.clientWidth}|${host.current?.clientHeight}`;
        if (signature !== last) { last = signature; setFrame((f) => f + 1); }
      }
      raf = requestAnimationFrame(watch);
    };
    raf = requestAnimationFrame(watch);
    return () => {
      cancelAnimationFrame(raf);
      instance.unsubscribeCrosshairMove(move);
      instance.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.applyOptions({
      layout: { background: { type: ColorType.Solid, color: colours.paper }, textColor: colours.ink },
      grid: { vertLines: { color: colours.rule }, horzLines: { color: colours.rule } },
      rightPriceScale: { borderColor: colours.rule }, timeScale: { borderColor: colours.rule },
    });
  }, [colours]);

  useEffect(() => {
    chart.current?.applyOptions({
      localization: { timeFormatter: (time: unknown) => (daily ? dayFormat.format(Number(time) * 1000) : `${dateFormat.format(Number(time) * 1000)} UTC`) },
      timeScale: { timeVisible: !daily },
    });
  }, [daily]);

  useEffect(() => {
    if (!series.current) return;
    series.current.setData(candles.map(({ timestamp, open, high, low, close }) => ({
      time: timestamp as UTCTimestamp, open, high, low, close,
    })));
    const ts = chart.current?.timeScale();
    if (candles.length > VISIBLE_BARS) ts?.setVisibleLogicalRange({ from: candles.length - VISIBLE_BARS, to: candles.length + 6 });
    else ts?.fitContent();
    setSelection(null);
    track({ name: 'chart_loaded', candle_count: candles.length });
  }, [candles]);

  // Horizontal lines use the chart's own price lines, so their price shows on the axis.
  useEffect(() => {
    const current = series.current;
    if (!current) return;
    const lines: IPriceLine[] = drawings.flatMap((d) => d.type === 'horizontal_line' ? [current.createPriceLine({
      price: d.price, color: colours.learner, lineWidth: d.id === selectedId ? 3 : 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '',
    })] : []);
    return () => { if (series.current === current) lines.forEach((line) => current.removePriceLine(line)); };
  }, [drawings, selectedId, colours.learner]);

  // Escape stops drawing.
  useEffect(() => { setPending(null); }, [tool]);

  const t0 = candles[0]?.timestamp ?? 0;
  // logicalToCoordinate only places whole bars, so interpolate between the two around a point.
  const toX = (time: number) => {
    const ts = chart.current?.timeScale();
    if (!ts) return null;
    const logical = (time - t0) / step;
    const lo = Math.floor(logical);
    const a = ts.logicalToCoordinate(lo as never), b = ts.logicalToCoordinate((lo + 1) as never);
    return a === null || b === null ? null : a + (b - a) * (logical - lo);
  };
  const toY = (price: number) => series.current?.priceToCoordinate(price) ?? null;
  function toPoint(event: ReactPointerEvent): ChartPoint | null {
    const box = host.current?.getBoundingClientRect();
    const ts = chart.current?.timeScale();
    if (!box || !ts || !series.current) return null;
    const logical = ts.coordinateToLogical(event.clientX - box.left);
    const price = series.current.coordinateToPrice(event.clientY - box.top);
    if (logical === null || price === null) return null;
    return { time: t0 + Number(logical) * step, price: Math.round(price * 100) / 100 };
  }

  function down(event: ReactPointerEvent) {
    if (tool === 'cursor') return;
    const p = toPoint(event);
    if (!p) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === 'horizontal_line') { onAdd({ type: 'horizontal_line', price: p.price }); return; }
    if (pending) { onAdd({ type: tool, a: pending.a, b: p }); setPending(null); return; }
    setPending({ a: p, b: p, down: { x: event.clientX, y: event.clientY } });
  }
  function move(event: ReactPointerEvent) {
    if (!pending) return;
    const p = toPoint(event);
    if (p) setPending({ ...pending, b: p });
  }
  function up(event: ReactPointerEvent) {
    if (!pending || tool === 'cursor' || tool === 'horizontal_line') return;
    // Press, drag and release draws in one go; a plain click waits for a second click.
    if (Math.hypot(event.clientX - pending.down.x, event.clientY - pending.down.y) > DRAG_PX) {
      onAdd({ type: tool, a: pending.a, b: pending.b });
      setPending(null);
    }
  }

  const width = host.current?.clientWidth ?? 0;
  const shown: (DrawingDraft & { id: number })[] = [...drawings];
  if (pending && (tool === 'trend_line' || tool === 'area')) shown.push({ id: -1, type: tool, a: pending.a, b: pending.b });

  return (
    <div className="market-chart">
      <div className="market-readout">
        <div className="market-candle-controls">
          <button type="button" aria-label="Previous candle" disabled={index <= 0} onClick={() => setSelection(index - 1)}>‹</button>
          <button type="button" aria-label="Next candle" disabled={index >= candles.length - 1} onClick={() => setSelection(index + 1)}>›</button>
        </div>
        <output aria-label="Active candle">
          <time dateTime={new Date(active.timestamp * 1000).toISOString()}>{daily ? dayFormat.format(active.timestamp * 1000) : `${dateFormat.format(active.timestamp * 1000)} UTC`}</time>
          {([['O', active.open], ['H', active.high], ['L', active.low], ['C', active.close]] as const).map(([label, value]) => (
            <span key={label}><span>{label}</span> <b>{value.toFixed(2)}</b></span>
          ))}
        </output>
      </div>
      <div className="market-canvas-wrap">
        <div ref={host} className="market-canvas" aria-label="Interactive candlestick chart" />
        <svg className={`drawings${tool !== 'cursor' ? ' drawing' : ''}`} aria-hidden="true"
          onPointerDown={down} onPointerMove={move} onPointerUp={up}>
          {tool !== 'cursor' && <rect className="catch" width="100%" height="100%" />}
          {shown.map((d) => {
            const selected = d.id === selectedId;
            const pick = tool === 'cursor' && d.id > 0 ? (e: ReactPointerEvent) => { e.stopPropagation(); onSelect(d.id); } : undefined;
            if (d.type === 'horizontal_line') {
              const y = toY(d.price);
              return y === null ? null : <line key={d.id} className="hit" x1={0} x2={width} y1={y} y2={y} onPointerDown={pick} />;
            }
            const ax = toX(d.a.time), ay = toY(d.a.price), bx = toX(d.b.time), by = toY(d.b.price);
            if (ax === null || ay === null || bx === null || by === null) return null;
            const handles = (selected || d.id === -1) && <><circle className="handle" cx={ax} cy={ay} r={4.5} /><circle className="handle" cx={bx} cy={by} r={4.5} /></>;
            if (d.type === 'trend_line') return (
              <g key={d.id} className={`shape${selected ? ' selected' : ''}`} onPointerDown={pick}>
                <line className="hit" x1={ax} y1={ay} x2={bx} y2={by} />
                <line className="stroke" x1={ax} y1={ay} x2={bx} y2={by} />
                {handles}
              </g>
            );
            const [x, y, w, h] = [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
            const [lo, hi] = [Math.min(d.a.price, d.b.price), Math.max(d.a.price, d.b.price)];
            return (
              <g key={d.id} className={`shape area${selected ? ' selected' : ''}`} onPointerDown={pick}>
                <rect className="fill" x={x} y={y} width={w} height={h} />
                {(selected || d.id === -1) && h > 18 && <text x={x + 6} y={y + 15}>{lo.toFixed(2)} – {hi.toFixed(2)}</text>}
                {handles}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/** One line per drawing, for the list and for the instructor. */
export function describeDrawing(d: Drawing, daily = false): string {
  const when = (t: number) => (daily ? dayFormat.format(t * 1000) : `${dateFormat.format(t * 1000)} UTC`);
  if (d.type === 'horizontal_line') return `Horizontal line at ${d.price.toFixed(2)}`;
  if (d.type === 'trend_line') return `Trend line from ${d.a.price.toFixed(2)} (${when(d.a.time)}) to ${d.b.price.toFixed(2)} (${when(d.b.time)})`;
  const [lo, hi] = [Math.min(d.a.price, d.b.price), Math.max(d.a.price, d.b.price)];
  return `Area from ${lo.toFixed(2)} to ${hi.toFixed(2)}, ${when(Math.min(d.a.time, d.b.time))} to ${when(Math.max(d.a.time, d.b.time))}`;
}
