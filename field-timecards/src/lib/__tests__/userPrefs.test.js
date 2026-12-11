import { describe, it, expect, beforeEach } from 'vitest';
import { makeFakeDb } from '../../test/fakeDb.js';
import { getPref, setPref, pushPref, pullPrefs, resetPrefs, prefEmail, PREF_TABLE } from '../userPrefs.js';

const signedIn = (tables = {}, email = 'Pat.Lee@X.com') => {
  const c = makeFakeDb(tables);
  c.auth.getSession = async () => ({ data: { session: { user: { email } } } });
  return c;
};

beforeEach(() => { localStorage.clear(); resetPrefs(); });

describe('user_pref (follows the user across devices)', () => {
  it('the email is the lower-case signed-in email; signed out is empty', async () => {
    expect(await prefEmail(signedIn())).toBe('pat.lee@x.com');
    expect(await prefEmail(makeFakeDb({}))).toBe('');
  });

  it('setPref writes this browser at once and upserts the user_pref row', async () => {
    const c = signedIn();
    expect(await setPref('hj:qty-columns', ['unit'], { client: c })).toBe(true);
    expect(JSON.parse(localStorage.getItem('hj:qty-columns'))).toEqual(['unit']);
    const up = c.calls.find((x) => x.table === PREF_TABLE).ops[0];
    expect(up).toEqual(['upsert', { email: 'pat.lee@x.com', key: 'hj:qty-columns', value: ['unit'] }, { onConflict: 'email,key' }]);
  });

  it('signed out or refused: kept in this browser only', async () => {
    expect(await setPref('hj:digest-cc-options', ['quantity'], { client: makeFakeDb({}) })).toBe(false);
    expect(getPref('hj:digest-cc-options', [])).toEqual(['quantity']);
    expect(await pushPref('k', 1, signedIn({ [PREF_TABLE]: new Error('denied') }))).toBe(false);
  });

  it('pullPrefs copies the saved values into this browser (last job stays a plain string)', async () => {
    const c = signedIn({ [PREF_TABLE]: [{ key: 'hj:last-job', value: '226436' }, { key: 'hj:qty-columns', value: ['pct'] }] });
    const got = await pullPrefs({ client: c });
    expect(got).toEqual({ 'hj:last-job': '226436', 'hj:qty-columns': ['pct'] });
    expect(localStorage.getItem('hj:last-job')).toBe('226436');
    expect(getPref('hj:qty-columns', null)).toEqual(['pct']);
    const sel = c.calls.find((x) => x.table === PREF_TABLE).ops;
    expect(sel).toContainEqual(['eq', 'email', 'pat.lee@x.com']);
  });

  it('pullPrefs runs once per page unless forced; signed out gives {}', async () => {
    const c = signedIn({ [PREF_TABLE]: [] });
    await pullPrefs({ client: c });
    await pullPrefs({ client: c });
    expect(c.calls.filter((x) => x.table === PREF_TABLE)).toHaveLength(1);
    await pullPrefs({ client: c, force: true });
    expect(c.calls.filter((x) => x.table === PREF_TABLE)).toHaveLength(2);
    resetPrefs();
    expect(await pullPrefs({ client: makeFakeDb({}) })).toEqual({});
  });

  it('getPref falls back on a missing or broken value', () => {
    expect(getPref('nope', 7)).toBe(7);
    localStorage.setItem('bad', '{oops');
    expect(getPref('bad', 'x')).toBe('x');
  });
});
