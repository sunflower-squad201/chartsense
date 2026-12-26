import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface MenuItem { id: string; label: string; short?: string; group?: string; checked?: boolean; /** A checkbox, not one of a set of choices. */ toggle?: boolean; disabled?: boolean; onPick(): void }

/** A button that opens a short list. Used for the timeframe and for drawing. */
export function Menu({ label, button, items, active, tall }: { tall?: boolean; label: string; button: ReactNode; items: MenuItem[]; active?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = () => Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role^=menuitem]:not(:disabled)') ?? []);

  useEffect(() => {
    if (!open) return;
    const list = options();
    (list.find((b) => b.getAttribute('aria-checked') === 'true') ?? list[0])?.focus();
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);

  function onKey(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    if (e.key === 'Tab') setOpen(false);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const list = options(), i = list.indexOf(document.activeElement as HTMLButtonElement);
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    }
  }
  return (
    <div className="menu" ref={root} onKeyDown={onKey}>
      <button ref={trigger} className={`menu-button${active ? ' active' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        {button}<svg viewBox="0 0 10 6" aria-hidden="true"><path d="m1 1 4 4 4-4" /></svg>
      </button>
      {open && (
        <div className={`menu-list${tall ? ' tall' : ''}`} role="menu" aria-label={label}>
          {items.map((x, i) => (
            <div key={x.id} role="none">
              {x.group && x.group !== items[i - 1]?.group && <p className="menu-group" role="presentation">{x.group}</p>}
              <button role={x.checked === undefined ? 'menuitem' : x.toggle ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={x.checked} disabled={x.disabled} tabIndex={-1}
                onClick={() => { x.onPick(); setOpen(false); trigger.current?.focus(); }}>
                <span>{x.label}</span>{x.short && <span className="short">{x.short}</span>}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
