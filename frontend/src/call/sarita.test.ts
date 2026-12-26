import { describe, expect, it } from 'vitest';
import { isPhone, readPhone } from './sarita';

describe('calling Sarita', () => {
  it('makes a dialable link from however the number was typed', () => {
    expect(readPhone('+91 00000 12345')).toEqual({ href: 'tel:+910000012345', shown: '+91 00000 12345' });
  });
  it('hides the button without a usable number', () => {
    for (const x of [undefined, '', 'call me', '123', '+91 00000 12345 ext 12', '0000012345', 'abc919876543210', '++919876543210']) expect(readPhone(x)).toBeNull();
  });
  it('dials on phones, in either orientation, and shows a code on tablets and laptops', () => {
    expect(isPhone(true, 390, 844)).toBe(true);
    expect(isPhone(true, 844, 390)).toBe(true);
    expect(isPhone(true, 820, 1180)).toBe(false);
    expect(isPhone(false, 1440, 900)).toBe(false);
  });
});
