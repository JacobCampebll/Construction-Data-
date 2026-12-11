import { describe, it, expect, beforeEach } from 'vitest';
import { FIELD_MODE_KEY, readFieldMode, writeFieldMode, isTouchTablet, shouldOfferField } from '../fieldMode.js';

beforeEach(() => localStorage.clear());

describe('fieldMode (A2, FB-MODE)', () => {
  it('reads and writes taccon.field.mode', () => {
    expect(FIELD_MODE_KEY).toBe('taccon.field.mode');
    expect(readFieldMode()).toBeNull();
    writeFieldMode('field');
    expect(localStorage.getItem('taccon.field.mode')).toBe('field');
    expect(readFieldMode()).toBe('field');
    writeFieldMode('desktop');
    expect(readFieldMode()).toBe('desktop');
    writeFieldMode(null);
    expect(readFieldMode()).toBeNull();
    localStorage.setItem(FIELD_MODE_KEY, 'junk');
    expect(readFieldMode()).toBeNull();
  });

  it('isTouchTablet: coarse pointer and at most 1366 px wide', () => {
    const win = (coarse, w) => ({ matchMedia: () => ({ matches: coarse }), innerWidth: w });
    expect(isTouchTablet(win(true, 1180))).toBe(true);
    expect(isTouchTablet(win(true, 1366))).toBe(true);
    expect(isTouchTablet(win(true, 1600))).toBe(false);
    expect(isTouchTablet(win(false, 1180))).toBe(false);
    expect(isTouchTablet({})).toBe(false);
  });

  it('only foremen are redirected or offered the Field App', () => {
    expect(shouldOfferField({ role: 'foreman', mode: 'field' })).toBe('redirect');
    expect(shouldOfferField({ role: 'foreman', mode: null, touch: true })).toBe('banner');
    expect(shouldOfferField({ role: 'foreman', mode: null, touch: false })).toBeNull();
    expect(shouldOfferField({ role: 'foreman', mode: 'desktop', touch: true })).toBeNull();
    expect(shouldOfferField({ role: 'office', mode: 'field', touch: true })).toBeNull();
    expect(shouldOfferField({ role: 'admin', mode: 'field', touch: true })).toBeNull();
  });
});
