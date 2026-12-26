import { useEffect, useState } from 'react';

const names = ['paper', 'ink', 'soft', 'rule', 'learner', 'desk', 'gain', 'loss'] as const;
export type ChartColours = Record<(typeof names)[number], string>;

function read(): ChartColours {
  const probe = document.createElement('i');
  document.body.append(probe);
  const out = {} as ChartColours;
  for (const n of names) {
    probe.style.color = `var(--${n === 'desk' ? 'on-desk' : n})`;
    out[n] = getComputedStyle(probe).color;
  }
  probe.remove();
  return out;
}

/** Canvas cannot use CSS variables, so resolve them and follow theme changes. */
export function useChartColours(): ChartColours {
  const [colours, set] = useState(read);
  useEffect(() => {
    const update = () => set(read());
    const watch = new MutationObserver(update);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] });
    return () => watch.disconnect();
  }, []);
  return colours;
}
