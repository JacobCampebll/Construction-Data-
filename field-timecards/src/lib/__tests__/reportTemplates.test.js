import { describe, it, expect, beforeEach } from 'vitest';
import { makeFakeDb } from '../../test/fakeDb.js';
import {
  syncTemplates, mergeTemplateRows, templateRows, remote, saveTemplate, loadTemplates, defaultTemplate, TEMPLATE_TABLE,
} from '../templates.js';

const signedIn = (tables = {}) => {
  const c = makeFakeDb(tables);
  c.auth.getSession = async () => ({ data: { session: { user: { email: 'pat@x.com' } } } });
  return c;
};
const ops = (c, op) => c.calls.filter((x) => x.table === TEMPLATE_TABLE && x.ops.some((o) => o[0] === op));

beforeEach(() => localStorage.clear());

describe('report_template (saved report templates)', () => {
  it('rows carry owner, report, name and filters; the default is flagged', () => {
    expect(templateRows('pat@x.com', 'tc', { Mine: { job: '1' }, Week: null }, 'Week')).toEqual([
      { owner_email: 'pat@x.com', report: 'tc', name: 'Mine', filters: { job: '1' }, is_default: false },
      { owner_email: 'pat@x.com', report: 'tc', name: 'Week', filters: {}, is_default: true },
    ]);
  });

  it('merge: own rows win, shared rows from others fill free names, own default is used', () => {
    const rows = [
      { owner_email: 'pat@x.com', name: 'A', filters: { a: 2 }, is_default: true },
      { owner_email: 'sam@x.com', name: 'A', filters: { a: 9 }, is_shared: true },
      { owner_email: 'sam@x.com', name: 'Crew', filters: { c: 1 }, is_shared: true },
      { owner_email: 'sam@x.com', name: 'Private', filters: {}, is_shared: false },
    ];
    expect(mergeTemplateRows(rows, 'pat@x.com', { A: { a: 1 }, Local: {} }, '')).toEqual({ all: { A: { a: 2 }, Local: {}, Crew: { c: 1 } }, def: 'A' });
  });

  it('sync reads the table into this browser and uploads templates saved only here', async () => {
    saveTemplate('tc', 'Old', { job: '7' }, localStorage);
    const c = signedIn({ [TEMPLATE_TABLE]: [{ owner_email: 'pat@x.com', report: 'tc', name: 'Night', filters: { shift: 2 }, is_default: true }] });
    const r = await syncTemplates('tc', { client: c });
    expect(r).toEqual({ all: { Old: { job: '7' }, Night: { shift: 2 } }, def: 'Night' });
    expect(loadTemplates('tc')).toEqual(r.all);
    expect(defaultTemplate('tc')).toBe('Night');
    const up = ops(c, 'upsert')[0].ops.find((o) => o[0] === 'upsert');
    expect(up[1]).toEqual([{ owner_email: 'pat@x.com', report: 'tc', name: 'Old', filters: { job: '7' } }]);
    expect(up[2]).toEqual({ onConflict: 'owner_email,report,name' });
  });

  it('a shared template copied here by an earlier sync is not uploaded as the user\'s own', async () => {
    saveTemplate('tc', 'Crew', { c: 1 }, localStorage);
    const c = signedIn({ [TEMPLATE_TABLE]: [{ owner_email: 'sam@x.com', report: 'tc', name: 'Crew', filters: { c: 1 }, is_shared: true }] });
    const r = await syncTemplates('tc', { client: c });
    expect(r.all).toEqual({ Crew: { c: 1 } });
    expect(ops(c, 'upsert')).toHaveLength(0);
  });

  it('signed out or refused: this browser\'s templates, nothing written', async () => {
    saveTemplate('tc', 'Here', { a: 1 }, localStorage);
    const out = makeFakeDb({});
    expect(await syncTemplates('tc', { client: out })).toEqual({ all: { Here: { a: 1 } }, def: '' });
    expect(out.calls).toHaveLength(0);
    const refused = signedIn({ [TEMPLATE_TABLE]: new Error('denied') });
    expect((await syncTemplates('tc', { client: refused })).all).toEqual({ Here: { a: 1 } });
    expect(ops(refused, 'upsert')).toHaveLength(0);
  });

  it('remote writes run only when signed in and report success', async () => {
    const c = signedIn();
    expect(await remote((cl, email) => cl.from(TEMPLATE_TABLE).delete().eq('owner_email', email), c)).toBe(true);
    expect(ops(c, 'delete')[0].ops).toContainEqual(['eq', 'owner_email', 'pat@x.com']);
    expect(await remote(() => { throw new Error('x'); }, makeFakeDb({}))).toBe(false);
  });
});
