import { useEffect, useState } from 'react';
import { useLanguage } from './language/LanguageContext';

export const looks = [
  { id: 'gallery', name: 'Gallery' },
  { id: 'slate', name: 'Slate' },
  { id: 'sun', name: 'Sun' },
  { id: 'sky', name: 'Sky' },
  { id: 'clear', name: 'Clear' },
] as const;
export type Look = (typeof looks)[number]['id'];
const KEY = 'chartsense.look-3';

export function useLook() {
  const [look, set] = useState<Look>(() => {
    try { const v = localStorage.getItem(KEY); if (looks.some((l) => l.id === v)) return v as Look; } catch { /* use the default */ }
    return 'gallery';
  });
  useEffect(() => {
    document.documentElement.dataset.look = look;
    try { localStorage.setItem(KEY, look); } catch { /* not remembered */ }
  }, [look]);
  return [look, set] as const;
}

/** For comparing directions while the look is undecided. Remove once one is chosen. */
export function LookPicker({ look, onLook }: { look: Look; onLook(l: Look): void }) {
  const { t } = useLanguage();
  return (
    <fieldset className="looks">
      <legend>{t('Look')}</legend>
      {looks.map((l) => (
        <label key={l.id} data-look={l.id} title={l.name}>
          <input type="radio" name="look" checked={l.id === look} onChange={() => onLook(l.id)} /><i /><span>{l.name}</span>
        </label>
      ))}
    </fieldset>
  );
}
