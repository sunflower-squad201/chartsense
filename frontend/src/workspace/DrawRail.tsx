import { useLanguage } from '../language/LanguageContext';
import type { DrawTool, SessionState } from './useSession';

export const drawTools: { id: DrawTool; name: string; d: string }[] = [
  { id: 'hline', name: 'Line', d: 'M2 10h16' },
  { id: 'trend', name: 'Trend line', d: 'M3 16.5 17 3.5' },
  { id: 'zone', name: 'Zone', d: 'M3 5.5h14v9H3z' },
];

/** Picking a tool pauses the lesson, so the chart is free to draw on. */
export function DrawRail({ s }: { s: SessionState }) {
  const { t: tr } = useLanguage();
  const marking = s.tool === 'level';
  return (
    <nav className="rail" aria-label="Drawing tools">
      <button aria-pressed={!s.drawTool && !marking} disabled={marking} onClick={() => s.setDrawTool(null)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v16M2 10h16" /></svg>{tr('Explore')}</button>
      {drawTools.map((t) => (
        <button key={t.id} disabled={!s.session} aria-pressed={s.drawTool === t.id || (t.id === 'hline' && marking)}
          onClick={() => s.setDrawTool(s.drawTool === t.id || (t.id === 'hline' && !s.beat && s.phase === 'mark') ? null : t.id)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d={t.d} /></svg>{tr(t.name)}
        </button>
      ))}
      <button disabled={!s.canUndo} onClick={s.undo}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4 3 8l4 4M3 8h9a5 5 0 0 1 0 10H9" /></svg>{tr('Undo')}</button>
    </nav>
  );
}
