/**
 * VOICE PREVIEW (NOT CONNECTED). Development builds only, when the server reports no browser voice.
 * It plays a short scripted exchange through the same states and transcript events as the real
 * driver, so the panel, the countdown and the lesson handoff can be checked without Sarvam.
 * It uses no microphone and sends nothing anywhere.
 */
import type { DriverFactory } from './driver';

const SCRIPT: [who: 'learner' | 'sarita', text: string][] = [
  ['sarita', 'Namaste! I am Sarita, your chart guide. What would you like to understand today?'],
  ['learner', 'Price keeps stopping at the same level. Is that a floor?'],
  ['sarita', 'Yes, traders call that support. It is a price where buyers stepped in before. It is worth watching, not a guarantee.'],
  ['learner', 'How do I find it on a chart?'],
  ['sarita', 'Look for two or more turns at about the same height. ChartSense has a lesson where you draw that line yourself.'],
];

export const previewDriver: DriverFactory = async ({ onEvent }) => {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, job: () => void) => { const t = setTimeout(() => { timers.delete(t); job(); }, ms); timers.add(t); };
  const clear = () => { timers.forEach(clearTimeout); timers.clear(); };
  return {
    async start() {
      await new Promise((ok) => setTimeout(ok, 700));
      let at = 300;
      for (const [who, text] of SCRIPT) {
        if (who === 'sarita') {
          later(at, () => onEvent({ type: 'thinking' }));
          later(at + 600, () => { onEvent({ type: 'speaking' }); onEvent({ type: 'transcript', role: 'sarita', text }); });
          at += 600 + text.length * 45;
          later(at, () => onEvent({ type: 'listening' }));
        } else {
          at += 1400;
          later(at, () => onEvent({ type: 'transcript', role: 'learner', text }));
        }
        at += 400;
      }
      later(0, () => onEvent({ type: 'listening' }));
    },
    async stop() { clear(); },
    mute() {},
    unmute() {},
  };
};
