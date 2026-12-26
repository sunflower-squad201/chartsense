import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CandlestickSeries, LineStyle, ColorType, CrosshairMode, createChart,
  type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type UTCTimestamp,
} from 'lightweight-charts';
import { track } from '../analytics/track';
import type { MarketCandle } from '../api/marketApi';
import { draftPlan, forRise, measure, pull, showRatio, type Plan } from './plan';
import { decimals, roundPrice, showGap, showPrice } from './price';
import { useChartColours } from './theme';

/** A point on the chart in market terms, so it survives panning, zooming and changing timeframe. */
export interface ChartPoint { time: number; price: number }
export type Drawing =
  | { id: number; type: 'horizontal_line'; price: number }
  | { id: number; type: 'trend_line'; a: ChartPoint; b: ChartPoint }
  | { id: number; type: 'area'; a: ChartPoint; b: ChartPoint }
  | ({ id: number; type: 'plan' } & Plan);
export type DrawingDraft = Drawing extends infer D ? (D extends Drawing ? Omit<D, 'id'> : never) : never;
export type Tool = 'cursor' | Drawing['type'];

const dateFormat = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
});
const dayFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
type Part = 'body' | 'a' | 'b' | 'stop' | 'target';
const VISIBLE_BARS = 140;
/** How many candles wide a new trade plan is drawn. */
const PLAN_BARS = 22;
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
  /** A drawing was moved or resized. */
  onChange(drawing: Drawing): void;
  /** Which candles are on screen, by position. */
  onView?(from: number, to: number): void;
}

export function CandleChart({ candles, step, drawings, tool, selectedId, onAdd, onSelect, onChange, onView }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const colours = useChartColours();
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const [, setFrame] = useState(0);
  const [pending, setPending] = useState<{ a: ChartPoint; b: ChartPoint; down: { x: number; y: number } } | null>(null);
  const viewed = useRef(onView);
  viewed.current = onView;
  /** The drawing in hand: which part was picked up, where, and how it was before. */
  const held = useRef<{ part: Part; from: ChartPoint; was: Drawing } | null>(null);
  const fitted = useRef<{ start: number; step: number; count: number } | null>(null);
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
      priceLineVisible: false, lastValueVisible: false,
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
        if (signature !== last) { last = signature; setFrame((f) => f + 1); const r = ts.getVisibleLogicalRange(); if (r) viewed.current?.(r.from, r.to); }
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
    // The same candles as the lessons: hollow for up, solid for down.
    series.current?.applyOptions({
      upColor: colours.paper, downColor: colours.ink, borderUpColor: colours.ink, borderDownColor: colours.ink,
      wickUpColor: colours.ink, wickDownColor: colours.ink,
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
    const digits = decimals(candles[candles.length - 1].close);
    series.current.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits } });
    const ts = chart.current?.timeScale();
    const was = fitted.current;
    fitted.current = { start: candles[0].timestamp, step, count: candles.length };
    if (was && was.start === candles[0].timestamp && was.step === step) {
      // The same chart with candles added or hidden: follow the newest one and keep the zoom.
      const seen = ts?.getVisibleLogicalRange(), by = candles.length - was.count;
      if (seen) ts?.setVisibleLogicalRange({ from: seen.from + by, to: seen.to + by });
      return;
    }
    // Fewer candles on a narrow screen, so each one can be read.
    const bars = (host.current?.clientWidth ?? 900) < 520 ? 55 : VISIBLE_BARS;
    if (candles.length > bars) ts?.setVisibleLogicalRange({ from: candles.length - bars, to: candles.length + 6 });
    else ts?.fitContent();
    setSelection(null);
    track({ name: 'chart_loaded', candle_count: candles.length });
  }, [candles, step]);

  // Horizontal lines use the chart's own price lines, so their price shows on the axis.
  useEffect(() => {
    const current = series.current;
    if (!current) return;
    const tag = (price: number, color: string, title: string) => current.createPriceLine({ price, color, lineVisible: false, axisLabelVisible: true, title });
    const lines: IPriceLine[] = drawings.flatMap((d) => d.type === 'horizontal_line' ? [current.createPriceLine({
      price: d.price, color: colours.learner, lineWidth: d.id === selectedId ? 3 : 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: 'Your line',
    })] : d.type === 'plan' && d.id === selectedId ? [tag(d.target, colours.gain, ''), tag(d.a.price, colours.learner, ''), tag(d.stop, colours.loss, '')] : []);
    // A hollow last candle would give the library's own tag a white background, so draw it in ink.
    const last = candles[candles.length - 1];
    if (last) lines.push(tag(last.close, colours.ink, 'Last price'));
    return () => { if (series.current === current) lines.forEach((line) => current.removePriceLine(line)); };
  }, [drawings, selectedId, colours, candles]);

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
    return { time: t0 + Number(logical) * step, price: roundPrice(price) };
  }

  const lift = (d: Drawing, part: Part) => (event: ReactPointerEvent) => {
    event.stopPropagation();
    onSelect(d.id);
    const from = toPoint(event);
    if (!from) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { part, from, was: d };
  };
  function carry(event: ReactPointerEvent) {
    const h = held.current, p = h && toPoint(event);
    if (!h || !p) return;
    const time = p.time - h.from.time, price = p.price - h.from.price;
    const shift = (q: ChartPoint): ChartPoint => ({ time: q.time + time, price: roundPrice(q.price + price) });
    if (h.was.type === 'plan') {
      // A plan starts on a whole candle, and a part stays a few pixels from the entry.
      const least = Math.abs((series.current?.coordinateToPrice(0) ?? 0) - (series.current?.coordinateToPrice(6) ?? 0));
      onChange({ ...h.was, ...pull(h.was, h.part, Math.round(time / step) * step, price, least) });
    } else if (h.was.type === 'horizontal_line') onChange({ ...h.was, price: roundPrice(h.was.price + price) });
    else if (h.part === 'body') onChange({ ...h.was, a: shift(h.was.a), b: shift(h.was.b) });
    else if (h.part === 'a' || h.part === 'b') onChange({ ...h.was, [h.part]: shift(h.was[h.part]) });
  }

  /** Entry where the press began, stop loss where it ended. A plain tap gets a sensible stop to adjust. */
  function planFrom(a: ChartPoint, stopPrice?: number): Plan {
    const top = series.current?.coordinateToPrice(0) ?? a.price, foot = series.current?.coordinateToPrice(host.current?.clientHeight ?? 1) ?? a.price;
    const first = t0 + Math.floor((a.time - t0) / step + 0.5) * step;
    return draftPlan({ time: first, price: a.price }, stopPrice ?? a.price - Math.abs(top - foot) * 0.09, PLAN_BARS * step);
  }
  function addPlan(plan: Plan) {
    onAdd({ type: 'plan', ...plan });
    // Make room on the right, so a plan drawn at the newest candle is not cut off.
    const ts = chart.current?.timeScale(), seen = ts?.getVisibleLogicalRange(), end = (plan.b.time - t0) / step + 2;
    if (ts && seen && seen.to < end) ts.setVisibleLogicalRange({ from: seen.from + end - seen.to, to: end });
  }

  function down(event: ReactPointerEvent) {
    if (tool === 'cursor') return;
    const p = toPoint(event);
    if (!p) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === 'horizontal_line') { onAdd({ type: 'horizontal_line', price: p.price }); return; }
    if (tool === 'plan') { setPending({ a: p, b: p, down: { x: event.clientX, y: event.clientY } }); return; }
    if (pending) { onAdd({ type: tool, a: pending.a, b: p }); setPending(null); return; }
    setPending({ a: p, b: p, down: { x: event.clientX, y: event.clientY } });
  }
  function move(event: ReactPointerEvent) {
    if (held.current) { carry(event); return; }
    if (!pending) return;
    const p = toPoint(event);
    if (p) setPending({ ...pending, b: p });
  }
  function up(event: ReactPointerEvent) {
    if (held.current) { held.current = null; return; }
    if (!pending || tool === 'cursor' || tool === 'horizontal_line') return;
    if (tool === 'plan') {
      addPlan(planFrom(pending.a, Math.abs(event.clientY - pending.down.y) > DRAG_PX ? pending.b.price : undefined));
      setPending(null);
      return;
    }
    // Press, drag and release draws in one go; a plain click waits for a second click.
    if (Math.hypot(event.clientX - pending.down.x, event.clientY - pending.down.y) > DRAG_PX) {
      onAdd({ type: tool, a: pending.a, b: pending.b });
      setPending(null);
    }
  }

  const width = host.current?.clientWidth ?? 0;
  const shown: (DrawingDraft & { id: number })[] = [...drawings];
  if (pending && (tool === 'trend_line' || tool === 'area')) shown.push({ id: -1, type: tool, a: pending.a, b: pending.b });

  if (pending && tool === 'plan') shown.push({ id: -1, type: 'plan', ...planFrom(pending.a, pending.b.price === pending.a.price ? undefined : pending.b.price) });
  /** Chart width without the price axis. */
  const plot = width - (chart.current?.priceScale('right').width() ?? 0);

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
            <span key={label}><span>{label}</span> <b>{showPrice(value)}</b></span>
          ))}
        </output>
      </div>
      <div className="market-canvas-wrap">
        <div ref={host} className="market-canvas" aria-label="Interactive candlestick chart" />
        <svg className={`drawings${tool !== 'cursor' ? ' drawing' : ''}`} aria-hidden="true"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { held.current = null; setPending(null); }}>
          {tool !== 'cursor' && <rect className="catch" width="100%" height="100%" />}
          {shown.map((d) => {
            const selected = d.id === selectedId;
            const pick = tool === 'cursor' && d.id > 0 ? lift(d as Drawing, 'body') : undefined;
            const grab = (part: Part) => (pick && d.type !== 'horizontal_line' ? lift(d as Drawing, part) : undefined);
            if (d.type === 'horizontal_line') {
              const y = toY(d.price);
              return y === null ? null : <line key={d.id} className="hit" x1={0} x2={width} y1={y} y2={y} onPointerDown={pick} />;
            }
            const ax = toX(d.a.time), ay = toY(d.a.price), bx = toX(d.b.time), by = toY(d.b.price);
            if (ax === null || ay === null || bx === null || by === null) return null;
            if (d.type === 'plan') {
              const yStop = toY(d.stop), yTarget = toY(d.target);
              if (yStop === null || yTarget === null) return null;
              return <PlanShape key={d.id} plan={d} x={ax} w={bx - ax} y={ay} yStop={yStop} yTarget={yTarget} plot={plot} selected={selected || d.id === -1} pick={pick} grab={grab} />;
            }
            const handles = (selected || d.id === -1) && <>{([['a', ax, ay], ['b', bx, by]] as const).map(([part, x, y]) => (
              <g key={part} className="grab" onPointerDown={grab(part)}><circle className="reach" cx={x} cy={y} r={16} /><circle className="handle" cx={x} cy={y} r={5.5} /></g>
            ))}</>;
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
                <path className="edge" d={`M${x} ${y}h${w}M${x} ${y + h}h${w}`} />
                {w > 60 && <text x={Math.max(6, x + 6)} y={y - 7}>Zone {showPrice(lo)} to {showPrice(hi)}</text>}
                {handles}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface PlanShapeProps {
  plan: Plan; x: number; w: number; y: number; yStop: number; yTarget: number; plot: number; selected: boolean;
  pick?: (e: ReactPointerEvent) => void; grab(part: Part): ((e: ReactPointerEvent) => void) | undefined;
}
/** Two parts that never look alike: a plain one for the gain, a striped one for the loss, each named and priced. */
function PlanShape({ plan, x, w, y, yStop, yTarget, plot, selected, pick, grab }: PlanShapeProps) {
  const m = measure(plan), rise = forRise(plan), stripes = useId().replace(/:/g, '');
  const box = (to: number) => ({ x, y: Math.min(y, to), width: w, height: Math.max(1, Math.abs(to - y)) });
  // Names sit outside the coloured parts and stay on the chart when the plan is near its edge.
  const right = x + 215 > plot, tx = right ? Math.min(x + w, plot) - 4 : Math.max(4, x + 2), anchor = right ? 'end' : 'start';
  const outside = (to: number) => (to < y ? to - 8 : to + 18);
  return (
    <g className={`shape plan${selected ? ' selected' : ''}`} onPointerDown={pick}>
      <defs><pattern id={stripes} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line className="stripe" x1="0" x2="0" y1="0" y2="8" /></pattern></defs>
      <rect className="gain" {...box(yTarget)} />
      <rect className="loss" {...box(yStop)} /><rect fill={`url(#${stripes})`} {...box(yStop)} />
      <path className="gain-edge" d={`M${x} ${yTarget}h${w}`} /><path className="loss-edge" d={`M${x} ${yStop}h${w}`} /><path className="entry-edge" d={`M${x} ${y}h${w}`} />
      <text className="gain-word" x={tx} y={outside(yTarget)} textAnchor={anchor}>Target {showPrice(plan.target)}, gain {showGap(m.gain, plan.a.price)}</text>
      <text className="loss-word" x={tx} y={outside(yStop)} textAnchor={anchor}>Stop loss {showPrice(plan.stop)}, lose {showGap(m.risk, plan.a.price)}</text>
      <text x={tx} y={rise ? y - 7 : y + 16} textAnchor={anchor}>{rise ? 'Buy' : 'Sell'} {showPrice(plan.a.price)} · Risk {showRatio(m.ratio)}</text>
      {selected && ([['a', x, y], ['b', x + w, y], ['target', x + w / 2, yTarget], ['stop', x + w / 2, yStop]] as const).map(([part, hx, hy]) => (
        <g key={part} className={`grab ${part}`} onPointerDown={grab(part)}><circle className="reach" cx={hx} cy={hy} r={16} /><circle className="handle" cx={hx} cy={hy} r={5.5} /></g>
      ))}
    </g>
  );
}

/** One line per drawing, for the list and for the instructor. */
export function describeDrawing(d: Drawing, daily = false): string {
  const when = (t: number) => (daily ? dayFormat.format(t * 1000) : `${dateFormat.format(t * 1000)} UTC`);
  if (d.type === 'horizontal_line') return `Horizontal line at ${showPrice(d.price)}`;
  if (d.type === 'trend_line') return `Trend line from ${showPrice(d.a.price)} (${when(d.a.time)}) to ${showPrice(d.b.price)} (${when(d.b.time)})`;
  if (d.type === 'plan') {
    const m = measure(d);
    return `Trade plan: ${forRise(d) ? 'buy' : 'sell'} at ${showPrice(d.a.price)}, stop loss ${showPrice(d.stop)} (lose ${showGap(m.risk, d.a.price)}), target ${showPrice(d.target)} (gain ${showGap(m.gain, d.a.price)}), risk to target ${showRatio(m.ratio)}`;
  }
  const [lo, hi] = [Math.min(d.a.price, d.b.price), Math.max(d.a.price, d.b.price)];
  return `Zone from ${showPrice(lo)} to ${showPrice(hi)}, ${when(Math.min(d.a.time, d.b.time))} to ${when(Math.max(d.a.time, d.b.time))}`;
}
