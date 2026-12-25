import type { Candle } from '../api/types';

/** Static candles for the entry screen. Same candle language as the workspace, no interaction. */
export function PreviewChart({ candles }: { candles: Candle[] }) {
  const shown = candles.slice(-52);
  const W = 1000, H = 600, slots = shown.length + 0.4;
  const step = W / slots;
  const lo = Math.min(...shown.map((c) => c.low)), hi = Math.max(...shown.map((c) => c.high));
  const y = (p: number) => 130 + ((hi - p) / (hi - lo)) * (H - 270);
  return (
    <svg className="preview-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => <line key={i} x1="0" x2={W} y1={130 + (i * (H - 270)) / 4} y2={130 + (i * (H - 270)) / 4} className="grid" />)}
      {shown.map((c, i) => {
        const x = (i + 0.7) * step, up = c.close >= c.open;
        const top = y(Math.max(c.open, c.close)), h = Math.max(1.5, y(Math.min(c.open, c.close)) - top);
        return (
          <g key={c.index}>
            <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} className="wick" />
            <rect x={x - step * 0.32} width={step * 0.64} y={top} height={h} className={up ? 'up' : 'down'} />
          </g>
        );
      })}
    </svg>
  );
}
