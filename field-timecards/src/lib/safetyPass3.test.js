import { describe, it, expect } from 'vitest';
import { observeUrl, qrCode, qrText, qrPath } from './qr.js';
import { weekLabel, weekDays, md, repeatDates, occurrences, scheduledDone, monthGrid } from './safetySchedule.js';
import { CARRIERS, carrierDomain, formatPhone, smsAddress, recipientErrors, upsertEntry, removeEntry, ALERTS_KEY } from './safetyAlerts.js';
import { observationLine, splitObservation, quickKind } from './safetyData.js';
import { employeeMetrics, countBy } from './safetyReports.js';
import { saveTemplate, renameTemplate, loadTemplates } from './templates.js';
import { rememberReturn, takeReturn } from './returnTo.js';
import { presetRange } from '../components/hj/FilterPanel.jsx';
import { parseTopic } from './safety.js';

const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };

describe('E2 observation QR code', () => {
  it('encodes the form URL, with ?job= when one job is picked', () => {
    expect(observeUrl('https://taccon.netlify.app/', '')).toBe('https://taccon.netlify.app/safety/observe');
    const url = observeUrl('https://taccon.netlify.app', '226436');
    expect(url).toBe('https://taccon.netlify.app/safety/observe?job=226436');
    const q = qrCode(url);
    expect(qrText(q)).toBe(url);
    expect(q.modules.size).toBeGreaterThan(20);
    expect(qrPath(q)).toMatch(/^M\d/);
  });
});

describe('E3 quick observation body', () => {
  it('maps kind from Positive/Negative and Type', () => {
    expect(quickKind(true, 'Near Miss')).toBe('positive');
    expect(quickKind(false, 'Near Miss')).toBe('near_miss');
    expect(quickKind(false, 'Caught In, On, or Between')).toBe('hazard');
  });
  it('writes and reads the trailing line', () => {
    const line = observationLine({ rating: 3, cause: 'Unsafe Act', type: 'Caught In, On, or Between' });
    expect(line).toBe('\n— Rating 3/5 · Cause: Unsafe Act · Type: Caught In, On, or Between');
    expect(splitObservation(`Loose rebar${line}`)).toEqual({ text: 'Loose rebar', rating: 3, cause: 'Unsafe Act', type: 'Caught In, On, or Between' });
    expect(splitObservation('Plain note').text).toBe('Plain note');
    expect(observationLine({})).toBe('');
  });
});

describe('E4 return after sign-in', () => {
  it('keeps only the observation form path', () => {
    const s = mem();
    rememberReturn({ pathname: '/safety/observe', search: '?job=100200' }, s);
    expect(takeReturn(s)).toBe('/safety/observe?job=100200');
    expect(takeReturn(s)).toBe('');
    rememberReturn({ pathname: '/time', search: '' }, s);
    expect(takeReturn(s)).toBe('');
  });
});

describe('F schedule dates', () => {
  it('labels the Sunday-start week and the next one', () => {
    expect(weekLabel('2026-12-10')).toBe('December 6, 2026 - December 12, 2026');
    expect(weekLabel('2026-12-17')).toBe('December 13, 2026 - December 19, 2026');
    expect(weekDays('2026-12-10').map(md)).toEqual(['12/6', '12/7', '12/8', '12/9', '12/10', '12/11', '12/12']);
  });
  it('month grid starts on a Sunday', () => {
    const g = monthGrid('2026-12-10');
    expect(g[0][0]).toBe('2026-11-29');
  });
  it('weekly every 1 on Monday, after 4 → 4 dates', () => {
    const r = { freq: 'weekly', every: 1, days: [1], ends: 'after', count: 4 };
    expect(repeatDates('2026-12-07', r)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  });
  it('daily, monthly, never and end date', () => {
    expect(repeatDates('2026-12-10', { freq: 'never' })).toEqual(['2026-12-10']);
    expect(repeatDates('2026-12-10', { freq: 'daily', every: 2, ends: 'on', until: '2026-12-15' })).toEqual(['2026-12-10', '2026-12-12', '2026-12-14']);
    expect(repeatDates('2026-01-31', { freq: 'monthly', every: 1, ends: 'after', count: 3 })).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
  });
  it('occurrences and done check', () => {
    const ev = { id: 'x', event: 'meeting', date: '2026-12-07', schedule_for: 'jobs', targets: ['226436'], repeat: { freq: 'weekly', every: 1, days: [2], ends: 'never' } };
    const occ = occurrences([ev], '2026-12-06', '2026-12-12');
    expect(occ.map((o) => o.on)).toEqual(['2026-12-08']);
    const meetings = [{ meeting_date: '2026-12-08', job_number: '226436', topic: 'Trench safety' }];
    expect(scheduledDone(ev, '2026-12-08', meetings, parseTopic)).toBe(true);
    expect(scheduledDone({ ...ev, targets: ['1'] }, '2026-12-08', meetings, parseTopic)).toBe(false);
    expect(scheduledDone({ ...ev, event: 'inspection' }, '2026-12-08', meetings, parseTopic)).toBe(false);
  });
});

describe('G reports', () => {
  it('Last Month on 12/10/2026 is November; This Month is December', () => {
    expect(presetRange('lastMonth', '2026-12-10')).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('thisMonth', '2026-12-10')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('employee metrics: attended 2 of 3 → 3, 2, 67%', () => {
    const rows = employeeMetrics({
      employees: [{ id: 'e1', employee_no: '42', first_name: 'Sam', last_name: 'Lee' }, { id: 'e2', first_name: 'No', last_name: 'Data' }],
      users: [{ employee_id: 'e1', email: 'sam@x.com' }],
      meetings: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }],
      attendees: [
        { meeting_id: 'm1', employee_id: 'e1', signed_at: 't' },
        { meeting_id: 'm2', employee_id: 'e1', signed_at: 't' },
        { meeting_id: 'm3', employee_id: 'e1', signed_at: null },
        { meeting_id: 'other', employee_id: 'e1', signed_at: 't' },
      ],
      observations: [{ created_by: 'SAM@x.com' }],
      incidents: [{ injured_employee_id: 'e1' }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: '42', employee: 'Lee, Sam', onsite: 3, attended: 2, pct: 67, training: null, observations: 1, incidents: 1 });
  });
  it('countBy counts rows by a key', () => {
    const out = countBy([{ k: 'a' }, { k: 'b' }, { k: 'a' }], 'k');
    expect(Object.fromEntries(out)).toEqual({ a: 2, b: 1 });
  });
  it('renameTemplate refuses blank, unchanged or taken names', () => {
    const s = mem();
    saveTemplate('r', 'One', { a: 1 }, s);
    saveTemplate('r', 'Two', { a: 2 }, s);
    expect(Object.keys(renameTemplate('r', 'One', 'Two', s))).toEqual(['One', 'Two']);
    expect(Object.keys(renameTemplate('r', 'One', ' ', s))).toEqual(['One', 'Two']);
    expect(renameTemplate('r', 'One', 'Uno', s)).toEqual({ Uno: { a: 1 }, Two: { a: 2 } });
    expect(Object.keys(loadTemplates('r', s))).toEqual(['Uno', 'Two']);
  });
});

describe('H alert recipients', () => {
  it('carrier map', () => {
    expect(Object.fromEntries(CARRIERS)).toMatchObject({
      'AT&T': 'mms.att.net', Verizon: 'vzwpix.com', 'T-Mobile': 'tmomail.net', 'US Cellular': 'mms.uscc.net',
      Cricket: 'mms.cricketwireless.net', Boost: 'myboostmobile.com',
    });
    expect(carrierDomain('Verizon')).toBe('vzwpix.com');
    expect(smsAddress('(859) 555-0100', 'AT&T')).toBe('8595550100@mms.att.net');
    expect(ALERTS_KEY).toBe('safety_alert_recipients');
  });
  it('formats phones and checks fields', () => {
    expect(formatPhone('8592707752')).toBe('(859) 270-7752');
    expect(formatPhone('+1 859.270.7752')).toBe('(859) 270-7752');
    expect(recipientErrors({ first_name: 'A', last_name: 'B', email_on: true, email: 'nope' })).toEqual(['Enter a valid e-mail.']);
    expect(recipientErrors({ first_name: 'A', last_name: '' })).toEqual(['Enter a first and last name.']);
    expect(recipientErrors({ first_name: 'A', last_name: 'B', email_on: true, email: 'a@theallen.com' })).toEqual([]);
  });
  it('upserts and removes by id', () => {
    const a = upsertEntry([], { id: '1', first_name: 'A' });
    const b = upsertEntry(a, { id: '1', first_name: 'B' });
    expect(b).toEqual([{ id: '1', first_name: 'B' }]);
    expect(removeEntry(b, '1')).toEqual([]);
  });
});
