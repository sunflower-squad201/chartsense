import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import {
  CandlestickSeries, CrosshairMode, createChart,
  type IChartApi, type ISeriesApi, type Logical, type AutoscaleInfo, type MouseEventParams, type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle, Focus, Mark, Stance } from '../api/types';
import { barLabel, tickLabel, barToDay, dayToBar, isWeekly, toBars, type Timeframe } from './timeframes';
import { useLanguage } from '../language/LanguageContext';
import { useChartColours } from './theme';

export type Tool = 'look' | 'level' | 'hline' | 'trend' | 'zone';
/** `day` is a position in time, not a candle number, so it means the same on every timeframe. */
export interface ChartPoint { day: number; price: number }
export interface Drawing { id: number; kind: 'hline' | 'trend' | 'zone'; a: ChartPoint; b: ChartPoint }
export interface PinnedNote { afterDay: number; title: string; words: string }

interface Props {
  days: Candle[];
  timeframe: Timeframe;
  viewFrom: number;
  /** History plus every covered day: keeps the horizontal scale fixed while the cover moves. */
  total: number;
  priceRange: { min: number; max: number };
  tool: Tool;
  level: number | null;
  drawings: Drawing[];
  pending: ChartPoint | null;
  notes: PinnedNote[];
  focus?: Focus;
  marks?: Mark[];
  spotlight?: boolean;
  /** The learner's prediction, sketched on the cover. */
  guess?: Stance | null;
  viewKey: number;
  /** During a lesson, start close on a few large candles and widen as days appear. */
  zoomed?: boolean;
  /** The instructor's own pointer, moving on the learner's chart. */
  pointer?: 'latest' | { day: number; price: number } | null;
  onTouch?(): void;
  /** How far the learner may drag the cover right now. */
  maxVisible: number;
  onLevel(price: number): void;
  onPoint(p: ChartPoint): void;
  /** A line or zone drawn in one press, drag and release. */
  onDraw(a: ChartPoint, b: ChartPoint): void;
  onCover(visibleDays: number): void;
}

const DAY = 86400;
const at = (i: number) => (i * DAY) as UTCTimestamp;
const barAt = (t: unknown) => Math.round(Number(t) / DAY);
const round = (n: number) => Math.round(n * 10) / 10;

export function MarketChart(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const live = useRef(p);
  live.current = p;
  const colours = useChartColours();
  const { t } = useLanguage();
  /** Canvas labels are drawn outside React, so they read the current language from here. */
  const label = useRef((x: string) => x);
  label.current = (x) => x.replace(/^(Day|Week)/, (w) => t(w));
  const [, redraw] = useState(0);
  const bars = useMemo(() => toBars(p.days, p.timeframe), [p.days, p.timeframe]);
  const tf = p.timeframe;
  const totalBars = Math.ceil(p.total * tf.perDay);
  const fit = useRef(() => {});
  const [hover, setHover] = useState<number | null>(null);
  const [keyIndex, setKeyIndex] = useState<number | null>(null);

  useEffect(() => {
    const c = createChart(host.current!, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, fontFamily: "'Figtree Variable', sans-serif", fontSize: 12, attributionLogo: true },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.2, bottom: 0.06 }, minimumWidth: 58 },
      timeScale: { borderVisible: false, tickMarkFormatter: (t: unknown) => label.current(tickLabel(barAt(t), live.current.timeframe)), minBarSpacing: 1, allowBoldLabels: false },
      localization: { timeFormatter: (t: unknown) => label.current(barLabel(barAt(t), live.current.timeframe)), priceFormatter: (n: number) => n.toFixed(1) },
      crosshair: { mode: CrosshairMode.Normal },
      handleScale: { axisPressedMouseMove: { price: false, time: true } },
    });
    const s = c.addSeries(CandlestickSeries, {
      priceLineVisible: false, lastValueVisible: false,
      // Always include the mission's range, so the axis does not shift and hint at where price is going.
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const { priceRange: { min, max }, timeframe: t, level } = live.current, seen = original()?.priceRange;
        // Below a day, moves are small: zoom to what is on screen, keep the learner's line in view, pad both sides equally.
        if (seen && t.perDay > 1) {
          const lo = Math.min(seen.minValue, level ?? seen.minValue), hi = Math.max(seen.maxValue, level ?? seen.maxValue), pad = Math.max(1, (hi - lo) * 0.2);
          return { priceRange: { minValue: lo - pad, maxValue: hi + pad } };
        }
        return { priceRange: { minValue: Math.min(min, seen?.minValue ?? min), maxValue: Math.max(max, seen?.maxValue ?? max) } };
      },
    });
    chart.current = c;
    series.current = s;

    let frame = 0;
    const bump = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => redraw((n) => n + 1)); };
    // A primitive with nothing to paint: the library tells it whenever any scale changes.
    s.attachPrimitive({ updateAllViews: bump });

    fit.current = () => {
      const { total, days, timeframe: t, viewFrom } = live.current;
      const wide = host.current!.clientWidth > 620;
      const end = dayToBar(total, t), now = dayToBar(days.length, t);
      let from = dayToBar(viewFrom, t) - 0.5, to = end;
      if (isWeekly(t)) { from = wide ? -1 : now - 24; to = end + 4; }
      else if (t.perDay > 1) { from = now - (wide ? 72 : 36); to = now + (wide ? 16 : 8); }
      else if (live.current.zoomed) { from = dayToBar(viewFrom + 2, t); to = Math.min(end, Math.max(from + 30, now + 7)); }
      else if (!wide) from = dayToBar(viewFrom + 7, t); // all three peaks must fit, however narrow
      c.timeScale().setVisibleLogicalRange({ from: from as Logical, to: to as Logical });
    };
    const size = new ResizeObserver(() => { fit.current(); bump(); });
    size.observe(host.current!);

    c.subscribeCrosshairMove((e: MouseEventParams) => setHover(e.logical === undefined ? null : Math.round(e.logical)));
    return () => { cancelAnimationFrame(frame); size.disconnect(); c.remove(); chart.current = null; series.current = null; };
  }, []);

  useEffect(() => {
    series.current?.setData([
      ...bars.map(({ open, high, low, close }, i) => ({ time: at(i), open, high, low, close })),
      ...Array.from({ length: Math.max(0, totalBars - bars.length) }, (_, i) => ({ time: at(bars.length + i) })),
    ]);
  }, [bars, totalBars]);

  useEffect(() => { fit.current(); }, [tf, p.viewKey]);
  // Below a day, one step adds many candles, so keep the newest in view.
  useEffect(() => { if (tf.perDay > 1 || live.current.zoomed) fit.current(); }, [p.days.length, tf]);
  useEffect(() => { fit.current(); }, [p.zoomed]);

  useEffect(() => {
    chart.current?.applyOptions({
      layout: { textColor: colours.desk },
      grid: { vertLines: { visible: false }, horzLines: { color: colours.rule } },
      crosshair: {
        horzLine: { color: p.tool === 'level' ? colours.learner : colours.soft, style: 0, labelBackgroundColor: p.tool === 'level' ? colours.learner : colours.ink },
        vertLine: { color: colours.rule, style: 0, labelBackgroundColor: colours.ink },
      },
    });
    // Hollow for up, solid for down. No red or green, so a falling day does not read as an error.
    series.current?.applyOptions({
      upColor: colours.paper, downColor: colours.ink, borderUpColor: colours.ink, borderDownColor: colours.ink,
      wickUpColor: colours.ink, wickDownColor: colours.ink,
    });
  }, [colours, p.tool]);
  const dayWord = t('Day') + t('Week');
  useEffect(() => { chart.current?.applyOptions({ timeScale: { tickMarkFormatter: (x: unknown) => label.current(tickLabel(barAt(x), live.current.timeframe)) } }); }, [dayWord]);

  const c = chart.current, s = series.current;
  const X = (bar: number) => c?.timeScale().logicalToCoordinate(bar as Logical) ?? -999;
  /** `logicalToCoordinate` rounds to whole bars, so work out in-between positions from the bar spacing. */
  const step = X(1) - X(0);
  const XD = (day: number) => X(0) + dayToBar(day, tf) * step;
  const Y = (v: number) => s?.priceToCoordinate(v) ?? -999;
  const paneW = c?.timeScale().width() ?? 0;
  const fullH = wrap.current?.clientHeight ?? 0;
  const paneH = fullH - (c?.timeScale().height() ?? 0);
  const edge = Math.min(paneW, X(0) + (bars.length - 0.5) * step);
  const covered = p.total - p.days.length;
  const forming = isWeekly(tf) && p.days.length % 5 !== 0;

  const barIndex = keyIndex ?? hover;
  const shownBar = barIndex !== null && barIndex >= 0 ? bars[barIndex] : undefined;

  const localY = (e: RPointerEvent) => e.clientY - wrap.current!.getBoundingClientRect().top;
  const localX = (e: RPointerEvent) => e.clientX - wrap.current!.getBoundingClientRect().left;
  const drag = (move: (e: RPointerEvent) => void) => ({
    onPointerDown: (e: RPointerEvent<Element>) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: RPointerEvent<Element>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); },
  });

  // Own tap handling: the library drops the second of two quick clicks as a double click,
  // which loses a line when a learner taps, looks, and taps again.
  const press = useRef<{ x: number; y: number } | null>(null);
  const shaping = p.tool === 'trend' || p.tool === 'zone';
  const [ghost, setGhost] = useState<{ a: ChartPoint; b: ChartPoint } | null>(null);
  useEffect(() => { setGhost(null); }, [p.tool, p.pending]);
  // While a shape is being drawn, dragging must not scroll the chart underneath.
  useEffect(() => { chart.current?.applyOptions({ handleScroll: !shaping, handleScale: shaping ? false : { axisPressedMouseMove: { price: false, time: true } } }); }, [shaping]);
  const spot = (x: number, y: number): ChartPoint | null => {
    const price = s?.coordinateToPrice(y);
    return price == null ? null : { day: barToDay((x - X(0)) / step, tf), price };
  };
  function onDrag(e: RPointerEvent) {
    if (!shaping) return;
    const a = p.pending ?? (press.current && spot(press.current.x, press.current.y)), b = spot(localX(e), localY(e));
    if (a && b) setGhost({ a, b });
  }
  function onTap(e: RPointerEvent) {
    if (p.tool === 'look') p.onTouch?.();
    const from = press.current;
    press.current = null;
    const x = localX(e), y = localY(e);
    if (from && shaping && !p.pending && Math.hypot(from.x - x, from.y - y) > 6) {
      const a = spot(from.x, from.y), b = spot(Math.min(x, paneW), Math.min(y, paneH));
      if (a && b) p.onDraw(a, b);
      return;
    }
    if (!from || !c || !s || Math.hypot(from.x - x, from.y - y) > 6 || x > paneW || y > paneH) return;
    if ((e.target as Element).closest('a')) return;
    const price = s.coordinateToPrice(y);
    if (price === null) return;
    if (p.tool === 'level') p.onLevel(round(price));
    else if (p.tool !== 'look') p.onPoint({ day: barToDay((x - X(0)) / step, tf), price });
  }

  function onKey(e: KeyboardEvent) {
    const last = bars.length - 1;
    if (p.tool === 'level' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      p.onLevel(round((p.level ?? bars[last].close) + (e.key === 'ArrowUp' ? 0.2 : -0.2) * (e.shiftKey ? 10 : 1)));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setKeyIndex((k) => Math.max(0, Math.min(last, (k ?? last + 1) + (e.key === 'ArrowRight' ? 1 : -1))));
    }
  }

  return (
    <div
      ref={wrap} className={`chart tool-${p.tool}`} tabIndex={0} role="application"
      aria-label={`Candlestick chart, ${tf.name} per candle, ${covered} days hidden. ${p.tool === 'level' ? 'Up and down arrows move your line. ' : ''}Left and right arrows read candles.`}
      onPointerDown={(e) => { press.current = { x: localX(e), y: localY(e) }; if (shaping) e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={onDrag} onPointerUp={onTap}
      onKeyDown={onKey} onBlur={() => setKeyIndex(null)}
    >
      <div className="paper" style={{ width: covered > 0 ? Math.max(0, edge) : paneW, height: Math.max(0, paneH) }} />
      <div ref={host} className="chart-host" />

      {covered > 0 && edge > 0 && edge < paneW - 1 && (
        <div className={`cover${p.spotlight ? ' spotlight' : ''}`} style={{ left: edge, width: Math.max(0, paneW - edge) }}>
          <span className="cover-count"><b>{covered}</b> {t(covered === 1 ? 'day hidden' : 'days hidden')}</span>
          <div className="cover-grip" aria-hidden="true" title="Drag to move the cover"
            {...drag((e) => p.onCover(Math.max(12, Math.min(p.maxVisible, Math.round(barToDay((localX(e) - X(0)) / step, tf))))))} />
        </div>
      )}

      <svg className="marks" width={paneW} height={Math.max(0, paneH)} aria-hidden="true">
        {p.drawings.map((d) => d.kind === 'hline'
          ? <line key={d.id} className="own-line thin" x1="0" x2={paneW} y1={Y(d.a.price)} y2={Y(d.a.price)} />
          : d.kind === 'trend'
          ? <line key={d.id} className="own-line" x1={XD(d.a.day)} y1={Y(d.a.price)} x2={XD(d.b.day)} y2={Y(d.b.price)} />
          : <rect key={d.id} className="own-zone" x={Math.min(XD(d.a.day), XD(d.b.day))} width={Math.abs(XD(d.a.day) - XD(d.b.day))}
              y={Math.min(Y(d.a.price), Y(d.b.price))} height={Math.abs(Y(d.a.price) - Y(d.b.price))} />)}
        {ghost && shaping && (p.tool === 'trend'
          ? <line className="own-line" x1={XD(ghost.a.day)} y1={Y(ghost.a.price)} x2={XD(ghost.b.day)} y2={Y(ghost.b.price)} />
          : <rect className="own-zone" x={Math.min(XD(ghost.a.day), XD(ghost.b.day))} width={Math.abs(XD(ghost.a.day) - XD(ghost.b.day))} y={Math.min(Y(ghost.a.price), Y(ghost.b.price))} height={Math.abs(Y(ghost.a.price) - Y(ghost.b.price))} />)}
        {p.pending && <circle className="own-dot" cx={XD(p.pending.day)} cy={Y(p.pending.price)} r="4" />}
        {p.focus && !p.focus.label && (() => {
          const f = p.focus, one = f.fromIndex === f.toIndex, grow = one ? Math.max(4, step * 0.3) : step;
          const x = XD(f.fromIndex) - grow, w = Math.min(edge - 1, XD(f.toIndex + 1) + grow) - x;
          const y = Y(f.high) - 8, h = Y(f.low) - Y(f.high) + 16, a = Math.min(12, w / 3, h / 3);
          return <path className="look-here" d={`M${x} ${y + a}V${y}H${x + a}M${x + w - a} ${y}H${x + w}V${y + a}M${x + w} ${y + h - a}V${y + h}H${x + w - a}M${x + a} ${y + h}H${x}V${y + h - a}`} />;
        })()}
        {p.level !== null && <>
          <text className="click-label" x="14" y={Y(p.level) + 20}>{t('Your line')}</text>
          <line className="own-line" x1="0" x2={covered ? edge : paneW} y1={Y(p.level)} y2={Y(p.level)} />
          {covered > 0 && <line className="own-line on-cover" x1={edge} x2={paneW} y1={Y(p.level)} y2={Y(p.level)} />}
          <line className="own-grab" x1="0" x2={paneW} y1={Y(p.level)} y2={Y(p.level)}
            style={{ pointerEvents: p.tool === 'level' ? 'stroke' : 'none' }}
            {...drag((e) => { const v = s?.coordinateToPrice(localY(e)); if (v != null) p.onLevel(round(v)); })} />
        </>}
        {p.focus?.label && (() => {
          const f = p.focus, top = Y(f.high) - 5, h = Y(f.low) - Y(f.high) + 10;
          return <>
            <rect className={`click-band ${f.by ?? ''}`} x="0" width={edge} y={top} height={h} />
            <text className={`click-label ${f.by ?? ''}`} x={XD(f.fromIndex + (f.toIndex - f.fromIndex) * 0.32)} y={f.by ? top - 46 : top + h + 20} textAnchor="middle">{t(f.label!)}</text>
          </>;
        })()}
        {p.marks?.map((m) => {
          const d = p.days[m.day];
          if (!d) return null;
          const up = m.side === 'top', x = XD(m.day + 0.5), y = Y(up ? d.high : d.low) + (up ? -26 : 26), w = m.label.length > 1 ? m.label.length * 7.4 + 18 : 26;
          const cx = Math.max(w / 2 + 2, x);
          return (
            <g key={m.label} className="point-at">
              <line x1={x} x2={x} y1={y} y2={y + (up ? 22 : -22)} />
              <rect x={cx - w / 2} y={y - 13} width={w} height="26" rx="13" />
              <text x={cx} y={y + 5} textAnchor="middle">{m.label}</text>
            </g>
          );
        })}
        {p.guess && p.guess !== 'unsure' && p.level !== null && covered > 0 && (() => {
          const from = p.days[p.days.length - 1].close, wide = paneW - edge;
          const down = from >= p.level ? 1 : -1, way = p.guess === 'holds' ? -down : down;
          const x1 = edge + wide * 0.36, y1 = Y(p.level), x2 = edge + wide * 0.8, y2 = y1 + way * 80;
          return <path className="guess" d={`M${edge + 8} ${Y(from)}L${x1} ${y1}L${x2} ${y2}M${x2 - 11} ${y2 - way * 3}L${x2} ${y2}L${x2 + 1} ${y2 - way * 12}`} />;
        })()}
        {keyIndex !== null && <line className="key-cursor" x1={X(keyIndex)} x2={X(keyIndex)} y1="0" y2={paneH} />}
        {p.notes.map((n, i) => <line key={i} className="note-line" x1={XD(n.afterDay)} x2={XD(n.afterDay)} y1={14} y2={paneH} />)}
      </svg>

      {p.pointer && p.days.length > 0 && (() => {
        const last = p.days[p.days.length - 1];
        const at = p.pointer === 'latest' ? { day: last.index, price: last.close } : p.pointer;
        return (
          <div className="teacher" aria-hidden="true" style={{ transform: `translate(${Math.min(paneW - 70, XD(at.day + 0.5) + 5)}px, ${Y(at.price) + 5}px)` }}>
            <svg viewBox="0 0 20 22"><path d="M2 2l15 9-7 1.6L6.6 19z" /></svg><span>Sarita</span>
          </div>
        );
      })()}

      {p.level !== null && <span className="price-tag" style={{ top: Y(p.level), left: paneW }}>{p.level.toFixed(1)}</span>}

      {p.notes.map((n, i) => {
        const x = XD(n.afterDay);
        // First view sits left of its line, a revised view sits right of its own.
        return (
          <div key={i} className={`note${i ? ' later' : ''}`} style={i ? { left: x, maxWidth: Math.max(120, paneW - x - 8) } : { right: `calc(100% - ${x}px)`, maxWidth: Math.min(270, x - 8) }}>
            <strong>{t(n.title)}</strong>{n.words && <span>{n.words}</span>}
          </div>
        );
      })}

      <div className="readout" hidden={covered > 0 && edge < 250} style={{ maxWidth: Math.max(120, edge - 24) }} aria-live={keyIndex !== null ? 'polite' : 'off'}>
        {shownBar
          ? <>{label.current(barLabel(barIndex!, tf))}<span>Open {shownBar.open.toFixed(1)}</span><span>High {shownBar.high.toFixed(1)}</span><span>Low {shownBar.low.toFixed(1)}</span><span>Close {shownBar.close.toFixed(1)}</span></>
          : <><i className="key up" />{t('ended higher')}<i className="key down" />{t('ended lower')}<span>{t(`1 candle = ${tf.name}`)}{forming ? ', this week is not finished' : ''}</span></>}
      </div>
    </div>
  );
}
