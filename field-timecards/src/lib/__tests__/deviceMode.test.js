import { describe, it, expect, beforeEach } from 'vitest';
import { isFieldDevice, detectFieldDevice, deviceRedirect, viewParam, isFieldPath, VIEW_KEY } from '../deviceMode.js';

const UA = {
  ipadOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  androidPhone: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  kindle: 'Mozilla/5.0 (Linux; Android 9; KFTRWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4 like Chrome/120.0 Safari/537.36',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  winChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Edg/124.0',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
};

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
const media = (matches) => (q) => ({ matches: matches.includes(q) });
const NONE = media([]);

let storage;
beforeEach(() => { storage = memStorage(); });
const env = (o) => ({ platform: '', maxTouchPoints: 0, matchMedia: NONE, search: '', storage, ...o });

describe('isFieldDevice: automatic detection', () => {
  it('iPadOS Safari (Macintosh UA + 5 touch points) is a Field device', () => {
    expect(isFieldDevice(env({ userAgent: UA.ipadOS, platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(true);
  });
  it('iPadOS by platform MacIntel and touch points alone', () => {
    expect(isFieldDevice(env({ userAgent: '', platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(true);
  });
  it('classic iPad UA', () => {
    expect(isFieldDevice(env({ userAgent: UA.ipad, maxTouchPoints: 5 }))).toBe(true);
  });
  it('iPhone, Android phone, Android tablet and Kindle UAs', () => {
    for (const k of ['iphone', 'androidPhone', 'androidTablet', 'kindle']) expect(isFieldDevice(env({ userAgent: UA[k] })), k).toBe(true);
  });
  it('macOS desktop Safari and Chrome (no touch) are Desktop', () => {
    expect(isFieldDevice(env({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0 }))).toBe(false);
    expect(isFieldDevice(env({ userAgent: UA.macChrome, platform: 'MacIntel', maxTouchPoints: 0 }))).toBe(false);
    expect(isFieldDevice(env({ userAgent: UA.macChrome, platform: 'MacIntel', maxTouchPoints: 1 }))).toBe(false);
  });
  it('Windows Chrome / Edge and Linux desktop are Desktop', () => {
    for (const k of ['winChrome', 'winEdge', 'linux']) expect(isFieldDevice(env({ userAgent: UA[k], platform: 'Win32' })), k).toBe(false);
  });
  it('Windows touchscreen laptop (touch points, fine pointer) stays Desktop', () => {
    const mm = media(['(any-pointer: fine)', '(any-pointer: coarse)']);
    expect(isFieldDevice(env({ userAgent: UA.winEdge, platform: 'Win32', maxTouchPoints: 10, matchMedia: mm }))).toBe(false);
  });
  it('a coarse, no-hover primary pointer with no fine pointer is a Field device', () => {
    expect(detectFieldDevice({ userAgent: UA.linux, matchMedia: media(['(pointer: coarse) and (hover: none)']) })).toBe(true);
    expect(detectFieldDevice({ userAgent: UA.linux, matchMedia: media(['(pointer: coarse) and (hover: none)', '(any-pointer: fine)']) })).toBe(false);
  });
  it('a throwing matchMedia does not break detection', () => {
    expect(detectFieldDevice({ userAgent: UA.winChrome, matchMedia: () => { throw new Error('no'); } })).toBe(false);
  });
});

describe('isFieldDevice: ?view= escape hatch and sessionStorage', () => {
  it('?view=field forces Field on a desktop and is remembered for the tab', () => {
    expect(isFieldDevice(env({ userAgent: UA.winChrome, search: '?view=field' }))).toBe(true);
    expect(storage.getItem(VIEW_KEY)).toBe('field');
    expect(isFieldDevice(env({ userAgent: UA.winChrome }))).toBe(true);
  });
  it('?view=desktop forces Desktop on an iPad and is remembered for the tab', () => {
    expect(isFieldDevice(env({ userAgent: UA.ipadOS, maxTouchPoints: 5, search: '?x=1&view=desktop' }))).toBe(false);
    expect(storage.getItem(VIEW_KEY)).toBe('desktop');
    expect(isFieldDevice(env({ userAgent: UA.ipadOS, maxTouchPoints: 5 }))).toBe(false);
  });
  it('?view=auto clears the override and detects again', () => {
    storage.setItem(VIEW_KEY, 'desktop');
    expect(isFieldDevice(env({ userAgent: UA.ipad, search: '?view=auto' }))).toBe(true);
    expect(storage.getItem(VIEW_KEY)).toBeNull();
    storage.setItem(VIEW_KEY, 'field');
    expect(isFieldDevice(env({ userAgent: UA.winChrome, search: '?view=auto' }))).toBe(false);
  });
  it('unknown ?view= values and stored junk are ignored', () => {
    expect(viewParam('?view=tablet')).toBeNull();
    storage.setItem(VIEW_KEY, 'tablet');
    expect(isFieldDevice(env({ userAgent: UA.winChrome, search: '?view=tablet' }))).toBe(false);
    expect(isFieldDevice(env({ userAgent: UA.iphone }))).toBe(true);
  });
  it('works with no storage at all (private mode)', () => {
    const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
    expect(isFieldDevice({ userAgent: UA.winChrome, search: '?view=field', storage: broken, matchMedia: NONE })).toBe(true);
    expect(isFieldDevice({ userAgent: UA.ipad, storage: broken, matchMedia: NONE })).toBe(true);
  });
});

describe('deviceRedirect', () => {
  it('field device: / and Manager / Safety routes go to /field', () => {
    for (const p of ['/', '/cards', '/digest', '/reports/cost-code-summary', '/setup', '/safety/dashboard', '/safety/incidents/9', '/requests/trucks', '/field-links', '/admin/users']) {
      expect(deviceRedirect(p, '', true), p).toBe('/field');
    }
  });
  it('field device: /field/* stays', () => {
    for (const p of ['/field', '/field/diary', '/field/forms/new']) expect(deviceRedirect(p, '', true), p).toBeNull();
  });
  it('field device: the QR observe link maps to Field Observations, keeping the job', () => {
    expect(deviceRedirect('/safety/observe', '?job=100800&view=field', true)).toBe('/field/observations?job=100800');
    expect(deviceRedirect('/safety/observe', '', true)).toBe('/field/observations');
  });
  it('desktop: /field and /field/* go to /; everything else stays', () => {
    expect(deviceRedirect('/field', '', false)).toBe('/');
    expect(deviceRedirect('/field/diary', '', false)).toBe('/');
    for (const p of ['/', '/cards', '/safety/dashboard', '/field-links']) expect(deviceRedirect(p, '', false), p).toBeNull();
  });
  it('isFieldPath does not match /field-links', () => {
    expect(isFieldPath('/field-links')).toBe(false);
    expect(isFieldPath('/field')).toBe(true);
  });
});
