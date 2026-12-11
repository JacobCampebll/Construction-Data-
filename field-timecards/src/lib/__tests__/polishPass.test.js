import { describe, it, expect } from 'vitest';
import { fetchAllPages, matchesJob, filterJobs, jobSearchOr, searchJobs, jobHeading, jobDashLabel, PAGE_SIZE } from '../jobsData.js';
import { isDbRole, changedByName, lastChangedText } from '../people.js';
import { coSuffix, coColumnLabel, coNumberMap } from '../coColumns.js';
import { diaryChangedBy, timeCardLine } from '../digest.js';

// 1,946 jobs, like Allen's job list, with TEST01 past row 1,000.
const JOBS = Array.from({ length: 1945 }, (_, i) => ({ job_number: String(100000 + i).padStart(6, '0'), job_name: `Job ${i}` }))
  .concat({ job_number: 'TEST01', job_name: 'TEST JOB' })
  .map((j, i) => (i === 1500 ? { job_number: '122107', job_name: 'KY 9 Widening' } : j));

// A query builder that honors .range() the way PostgREST does (never more than 1,000 rows).
function pagedTable(rows, calls = []) {
  return () => {
    const q = { ops: [] };
    q.range = (from, to) => { calls.push([from, to]); return Promise.resolve({ data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null }); };
    return q;
  };
}

describe('fetchAllPages: every job past the 1,000-row PostgREST cap', () => {
  it('reads 1,000 rows a page until a short page and returns all 1,946 jobs', async () => {
    const calls = [];
    const rows = await fetchAllPages(pagedTable(JOBS, calls));
    expect(rows).toHaveLength(1946);
    expect(calls).toEqual([[0, 999], [1000, 1999]]);
    expect(rows.some((j) => j.job_number === 'TEST01')).toBe(true);
    expect(rows.some((j) => j.job_number === '122107')).toBe(true);
  });

  it('asks for one more page when a page is exactly full', async () => {
    const calls = [];
    const two = Array.from({ length: 2000 }, (_, i) => ({ job_number: String(i) }));
    const rows = await fetchAllPages(pagedTable(two, calls));
    expect(rows).toHaveLength(2000);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('throws the first page error', async () => {
    const make = () => ({ range: () => Promise.resolve({ data: null, error: new Error('nope') }) });
    await expect(fetchAllPages(make)).rejects.toThrow('nope');
  });

  it('pages of 1,000 by default', () => expect(PAGE_SIZE).toBe(1000));
});

describe('job search by code and description (case-insensitive substring)', () => {
  it('matches the job code', () => {
    expect(filterJobs(JOBS, '122107').map((j) => j.job_number)).toEqual(['122107']);
    expect(filterJobs(JOBS, 'test01').map((j) => j.job_number)).toEqual(['TEST01']);
    expect(filterJobs(JOBS, ' TEST01 ').map((j) => j.job_number)).toEqual(['TEST01']);
  });
  it('matches the description / name', () => {
    expect(filterJobs(JOBS, 'widening').map((j) => j.job_number)).toEqual(['122107']);
    expect(matchesJob({ job_number: '000918', job_name: 'US 60 Resurfacing' }, 'resurf')).toBe(true);
    expect(matchesJob({ job_number: '000918', job_name: null }, 'resurf')).toBe(false);
  });
  it('an empty search keeps everything', () => expect(filterJobs(JOBS, '')).toHaveLength(1946));
  it('builds a safe PostgREST .or() filter on code and description', () => {
    expect(jobSearchOr('122107')).toBe('job_number.ilike.%122107%,job_name.ilike.%122107%');
    expect(jobSearchOr('a,b(c)%')).toBe('job_number.ilike.%a b c%,job_name.ilike.%a b c%');
    expect(jobSearchOr('   ')).toBe('');
  });
  it('searchJobs runs the .or() search ordered by code, read in pages', async () => {
    const ops = [];
    const db = { from: (t) => {
      const q = { t };
      q.select = (c) => { ops.push(['select', t, c]); return q; };
      q.or = (x) => { ops.push(['or', x]); return q; };
      q.order = (c) => { ops.push(['order', c]); return q; };
      q.range = (a, b) => { ops.push(['range', a, b]); return Promise.resolve({ data: [{ job_number: '122107', job_name: 'KY 9 Widening' }], error: null }); };
      return q;
    } };
    const rows = await searchJobs(db, '122107');
    expect(rows).toEqual([{ job_number: '122107', job_name: 'KY 9 Widening' }]);
    expect(ops).toEqual([['select', 'v_jobs', 'job_number,job_name'], ['or', 'job_number.ilike.%122107%,job_name.ilike.%122107%'], ['order', 'job_number'], ['range', 0, 999]]);
  });
});

describe('End-Of-Job Review heading', () => {
  it('"CODE: Description" with a description', () => expect(jobHeading('TEST01', 'TEST JOB')).toBe('TEST01: TEST JOB'));
  it('just the code, no trailing colon, when the description is blank or missing', () => {
    expect(jobHeading('TEST01', '')).toBe('TEST01');
    expect(jobHeading('TEST01', '   ')).toBe('TEST01');
    expect(jobHeading('TEST01', undefined)).toBe('TEST01');
    expect(jobHeading('TEST01', null)).not.toMatch(/:\s*$/);
  });
  it('field header label "CODE — Name", or just the code', () => {
    expect(jobDashLabel('000918', 'US 60 Resurfacing')).toBe('000918 — US 60 Resurfacing');
    expect(jobDashLabel('000918', '')).toBe('000918');
  });
});

describe('raw database roles never show as a person (Daily Digest)', () => {
  it.each(['postgres', 'service_role', 'authenticator', 'anon', 'supabase_admin', 'POSTGRES', ' service_role '])('%s is a database role', (r) => {
    expect(isDbRole(r)).toBe(true);
    expect(changedByName(r)).toBe('System');
    expect(lastChangedText(r, '12/10/2026 6:38 AM')).toBe('Last changed by System on 12/10/2026 6:38 AM');
  });
  it('people keep their names; no name drops the "by"', () => {
    expect(isDbRole('derrick_vaught@theallen.com')).toBe(false);
    expect(lastChangedText('Derrick Vaught', '12/10/2026 6:38 AM')).toBe('Last changed by Derrick Vaught on 12/10/2026 6:38 AM');
    expect(lastChangedText('', '12/10/2026 6:38 AM')).toBe('Last changed on 12/10/2026 6:38 AM');
    expect(lastChangedText('', '')).toBe('');
    expect(lastChangedText('Test', '')).toBe('');
  });
  it('the diary byline and time card line map an audit actor of postgres to System', () => {
    const nameOf = (w) => changedByName(w, {});
    const card = { id: 'c1', foreman_name: 'Derrick Vaught', status: 'submitted', submitted_by: 'postgres', submitted_at: '2026-12-09T22:18:52Z' };
    const changed = diaryChangedBy(card, [{ row_id: 'c1', actor: 'postgres', at: '2026-12-10T11:38:00Z', b: 'a', a: 'b' }], nameOf);
    expect(changed.who).toBe('System');
    expect(lastChangedText(changed.who, 'x')).not.toContain('postgres');
    expect(timeCardLine(card, nameOf).text).toMatch(/^Submitted by System/);
    expect(timeCardLine({ ...card, submitted_by: 'service_role' }, nameOf).text).not.toContain('service_role');
  });
});

describe('Daily Report change-order columns', () => {
  const base = { id: 'a', code: '3020', description: 'TEST Surface course' };
  const co = { id: 'b', code: '3020', description: 'TEST Surface course', change_order_id: 'co1' };
  it('a base column keeps its plain label', () => {
    expect(coSuffix(base)).toBe('');
    expect(coColumnLabel(base.description, base)).toBe('TEST Surface course');
  });
  it('a CO column carries the CO number', () => {
    expect(coColumnLabel(co.description, co, { co1: 1 })).toBe('TEST Surface course (CO #1)');
    expect(coColumnLabel(`${co.code} ${co.description}`, co, coNumberMap([{ id: 'co1', co_number: 7 }]))).toBe('3020 TEST Surface course (CO #7)');
  });
  it('"(CO)" when the number is unknown, so the two columns are never the same', () => {
    expect(coColumnLabel(co.description, co)).toBe('TEST Surface course (CO)');
    expect(coColumnLabel(co.description, co)).not.toBe(coColumnLabel(base.description, base));
    expect(coColumnLabel('', co, { co1: 2 })).toBe('(CO #2)');
  });
});

