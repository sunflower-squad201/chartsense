import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('./sarita', async (real) => ({ ...(await real<typeof import('./sarita')>()), phone: { href: 'tel:+917965864935', shown: '+91 79658 64935' } }));

const { PhoneOption } = await import('./CallSarita');
const { LanguageProvider } = await import('../language/LanguageContext');

const html = (onPhone: boolean) => renderToStaticMarkup(<LanguageProvider><PhoneOption from="home" onPhone={onPhone} /></LanguageProvider>);

describe('Call on your phone', () => {
  it('on a phone: a Call Sarita button opens the dialler with the number filled in, no QR code', () => {
    const out = html(true);
    expect(out).toMatch(/<a class="main call-dial" href="tel:\+917965864935">.*Call Sarita<\/a>/);
    expect(out).not.toContain('call-code');
  });
  it('on a computer: a QR code to scan, the number and Copy number, no dial button', () => {
    const out = html(false);
    expect(out).toContain('class="call-code"');
    expect(out).toContain('Copy number');
    expect(out).not.toContain('call-dial');
  });
  it('never shows the number as text, on any device', () => {
    for (const onPhone of [true, false]) {
      const out = html(onPhone).replace(/href="tel:[^"]*"/g, '');
      expect(out).not.toMatch(/79658|64935|\+91/);
    }
  });
});
