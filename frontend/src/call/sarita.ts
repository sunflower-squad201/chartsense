import { useSyncExternalStore } from 'react';

/** Sarita's phone line, set per environment. Anyone who opens the app can read it, so treat it as public. */
export function readPhone(raw: string | undefined): { href: string; shown: string } | null {
  const digits = (raw ?? '').replace(/[^\d]/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  const shown = digits.length === 12 && digits.startsWith('91') ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}` : `+${digits}`;
  return { href: `tel:+${digits}`, shown };
}
export const phone = readPhone(import.meta.env.VITE_SARITA_PHONE as string | undefined);

/** A phone: touch first, and small. Tablets and touch laptops usually cannot place calls, so they get the code. */
export const isPhone = (touch: boolean, width: number, height: number) => touch && Math.min(width, height) < 600;

const query = '(hover: none) and (pointer: coarse)';
const read = () => typeof window !== 'undefined' && isPhone(window.matchMedia(query).matches, window.screen.width, window.screen.height);
export function useIsPhone() {
  return useSyncExternalStore((changed) => {
    const m = window.matchMedia(query);
    m.addEventListener('change', changed);
    return () => m.removeEventListener('change', changed);
  }, read, () => false);
}
