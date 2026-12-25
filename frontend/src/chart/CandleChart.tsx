import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries, ColorType, CrosshairMode, createChart,
  type IChartApi, type ISeriesApi, type MouseEventParams, type UTCTimestamp,
} from 'lightweight-charts';
import { track } from '../analytics/track';
import type { MarketCandle } from '../api/marketApi';
import { useChartColours } from './theme';

export interface PriceAnnotation {
  id: number;
  type: 'horizontal_line';
  price: number;
}

const dateFormat = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
});

export function CandleChart({ candles, annotations }: { candles: MarketCandle[]; annotations: PriceAnnotation[] }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const colours = useChartColours();
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const hovered = candles.findIndex((candle) => candle.timestamp === hoverTime);
  const index = hovered >= 0 ? hovered : Math.min(selection ?? candles.length - 1, candles.length - 1);
  const active = candles[index];

  useEffect(() => {
    if (!host.current) return;
    const instance = createChart(host.current, {
      autoSize: true,
      layout: { attributionLogo: true, fontFamily: "'Figtree Variable', sans-serif" },
      timeScale: { timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { timeFormatter: (time: unknown) => `${dateFormat.format(Number(time) * 1000)} UTC` },
    });
    chart.current = instance;
    series.current = instance.addSeries(CandlestickSeries, {
      upColor: '#258370', downColor: '#b24b4b', borderVisible: false,
      wickUpColor: '#258370', wickDownColor: '#b24b4b',
      priceLineVisible: false, lastValueVisible: false,
    });
    const move = (event: MouseEventParams) => setHoverTime(typeof event.time === 'number' ? event.time : null);
    instance.subscribeCrosshairMove(move);
    return () => {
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
    if (!series.current) return;
    series.current.setData(candles.map(({ timestamp, open, high, low, close }) => ({
      time: timestamp as UTCTimestamp, open, high, low, close,
    })));
    chart.current?.timeScale().fitContent();
    track({ name: 'chart_loaded', candle_count: candles.length });
  }, [candles]);

  useEffect(() => {
    const current = series.current;
    if (!current) return;
    const lines = annotations.map(({ price }) => current.createPriceLine({
      price, color: colours.learner, lineWidth: 2, axisLabelVisible: true, title: 'Level',
    }));
    return () => {
      if (series.current === current) lines.forEach((line) => current.removePriceLine(line));
    };
  }, [annotations, colours.learner]);

  return (
    <div className="market-chart">
      <div className="market-readout">
        <div className="market-candle-controls">
          <button type="button" aria-label="Previous candle" disabled={index <= 0} onClick={() => setSelection(index - 1)}>‹</button>
          <button type="button" aria-label="Next candle" disabled={index >= candles.length - 1} onClick={() => setSelection(index + 1)}>›</button>
        </div>
        <output aria-label="Active candle">
          <time dateTime={new Date(active.timestamp * 1000).toISOString()}>{dateFormat.format(active.timestamp * 1000)} UTC</time>
          {([['Open', active.open], ['High', active.high], ['Low', active.low], ['Close', active.close]] as const).map(([label, value]) => (
            <span key={label}><span>{label}</span> <b>{value.toFixed(2)}</b></span>
          ))}
        </output>
      </div>
      <div ref={host} className="market-canvas" aria-label="Interactive candlestick chart" />
    </div>
  );
}
