import { describe, it, expect } from 'vitest';
import {
  parseAgenda, formatAgenda, agendaTopic, meetingAgenda, meetingBuckets, newAttendees, searchEmployees, cardDate,
  formsByDate, templateGroups, inspectionBuckets, NEAR_MISS_OPTIONS, NEAR_MISS_FIELDS, nearMissRow, validateNearMiss,
  INCIDENT_FORM_TYPES, incidentRow, blankIncident, incidentToForm, validateFieldIncident, filterIncidents, activeFilters,
  incidentGroups, incidentChip, mmddyy, detailLines, MAX_PHOTOS,
} from '../fieldSafety.js';
import { parseFieldQr, observeUrl } from '../qr.js';
import { addDays } from '../dates.js';

const TODAY = '2026-12-10';

describe('meeting agenda (FB-AGENDA)', () => {
  it('formats two subjects as a trailing block under free notes and parses them back', () => {
    const items = [{ covered: true, type: 'Allen Co Safety', subject: 'Caught between' }, { covered: false, type: 'Toolbox Talk', subject: 'Ladders' }];
    const notes = formatAgenda('Crew of 6 on site.', items);
    expect(notes).toBe('Crew of 6 on site.\n\nAgenda:\n[x] Allen Co Safety — Caught between\n[ ] Toolbox Talk — Ladders');
    expect(agendaTopic(items)).toBe('Allen Co Safety — Caught between');
    const back = parseAgenda(notes);
    expect(back.text).toBe('Crew of 6 on site.');
    expect(back.items).toEqual(items);
  });
  it('keeps signature paths (FB-SIG) and handles notes with no block', () => {
    const notes = formatAgenda('', [{ covered: false, type: '', subject: 'Heat' }], { a1: 'meetings/m1/a1.png' });
    expect(parseAgenda(notes).sigs).toEqual({ a1: 'meetings/m1/a1.png' });
    expect(parseAgenda('just notes')).toEqual({ text: 'just notes', items: [], sigs: {} });
    expect(formatAgenda('only text', [])).toBe('only text');
  });
  it('an older meeting with only a topic reads as one subject', () => {
    expect(meetingAgenda({ topic: 'MSHA 2022+ — Lockout', notes: null }).items).toEqual([{ covered: false, type: 'MSHA 2022+', subject: 'Lockout' }]);
  });
});

describe('meeting buckets (FB-MEETSTATE)', () => {
  const ev = (id, date, extra = {}) => ({ id, event: 'meeting', date, repeat: null, schedule_for: 'jobs', targets: ['100800'], meeting_type: 'Allen Co Safety', subjects: ['Caught between'], ...extra });
  it('an occurrence 13 days ago is overdue with 13 days; tomorrow is scheduled; other jobs are left out', () => {
    const b = meetingBuckets({ events: [ev('a', addDays(TODAY, -13)), ev('b', addDays(TODAY, 1)), ev('c', addDays(TODAY, 2), { targets: ['999'] }), ev('d', addDays(TODAY, -20))], today: TODAY, job: '100800' });
    expect(b.overdue.map((o) => [o.id, o.days])).toEqual([['a', 13]]);
    expect(b.scheduled.map((o) => o.id)).toEqual(['b']);
    expect(cardDate(addDays(TODAY, 1), TODAY)).toBe('TOMORROW, DECEMBER 11, 2026');
    expect(cardDate('2026-11-27', TODAY)).toBe('FRIDAY, NOVEMBER 27, 2026');
  });
  it('a held meeting of that type on the day clears the occurrence', () => {
    const held = [{ id: 'm', meeting_date: addDays(TODAY, -13), job_number: '100800', topic: 'Allen Co Safety — Caught between' }];
    expect(meetingBuckets({ events: [ev('a', addDays(TODAY, -13))], meetings: [], held, today: TODAY, job: '100800' }).overdue).toEqual([]);
  });
  it('a meeting with one signed attendee is only under Completed; none signed is In Progress', () => {
    const meetings = [{ id: 'm1', meeting_date: TODAY }, { id: 'm2', meeting_date: TODAY }];
    const attendees = [{ meeting_id: 'm1', signed_at: '2026-12-10T12:00:00Z' }, { meeting_id: 'm1', signed_at: null }, { meeting_id: 'm2', signed_at: null }];
    const b = meetingBuckets({ meetings, attendees, today: TODAY });
    expect(b.completed.map((m) => m.id)).toEqual(['m1']);
    expect(b.inProgress.map((m) => m.id)).toEqual(['m2']);
  });
});

describe('attendees', () => {
  it('Pull In Crew adds each person once and skips people already on the meeting', () => {
    const crew = [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }, { id: 'e2' }];
    expect(newAttendees([], crew).map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(newAttendees([{ employee_id: 'e1' }, { employee_id: 'e2' }, { employee_id: 'e3' }], crew)).toEqual([]);
    expect(newAttendees([{ employee_id: null, name: 'Visitor' }], [{ id: 'e1' }]).length).toBe(1);
  });
  it('search by name or number', () => {
    const l = [{ id: 1, first_name: 'Bill', last_name: 'Hardin', employee_no: '12020' }, { id: 2, first_name: 'Ann', last_name: 'Lee', employee_no: '500' }];
    expect(searchEmployees(l, 'BILL').map((e) => e.id)).toEqual([1]);
    expect(searchEmployees(l, '500').map((e) => e.id)).toEqual([2]);
    expect(searchEmployees(l, '').length).toBe(2);
  });
});

describe('forms', () => {
  it('groups forms by work day, newest day first, with long date headers', () => {
    const g = formsByDate([{ id: 'a', work_date: '2026-11-18' }, { id: 'b', work_date: '2026-12-02' }, { id: 'c', work_date: '2026-11-18' }]);
    expect(g.map((x) => x.label)).toEqual(['December 2, 2026', 'November 18, 2026']);
    expect(g[1].forms.map((f) => f.id)).toEqual(['a', 'c']);
  });
  it('template groups: the office mapping first, else the kind label; search narrows; inactive hidden', () => {
    const t = [
      { id: 1, name: 'Safety Violation', kind: 'other', active: true },
      { id: 2, name: 'Daily Blasting Report', kind: 'other', active: true },
      { id: 3, name: 'Morning JSA', kind: 'jsa', active: true },
      { id: 4, name: 'Old form', kind: 'jsa', active: false },
    ];
    const g = templateGroups(t, { 'Safety Violation': 'Allenco', 'Daily Blasting Report': 'Production Forms' });
    expect(g.map((x) => [x.group, x.templates.map((y) => y.name)])).toEqual([
      ['Allenco', ['Safety Violation']], ['Job safety analysis (JSA)', ['Morning JSA']], ['Production Forms', ['Daily Blasting Report']],
    ]);
    expect(templateGroups(t, {}, { q: 'blast' }).flatMap((x) => x.templates.map((y) => y.id))).toEqual([2]);
    expect(templateGroups(t, {}, { kinds: ['jsa'] }).flatMap((x) => x.templates.map((y) => y.id))).toEqual([3]);
  });
  it('inspection buckets: drafts and unfollowed failed pre-trips are Open; schedule inspections in 14 days', () => {
    const rows = [
      { id: 'd', source: 'form', status: 'draft', counts: { failed: 0 } },
      { id: 's', source: 'form', status: 'submitted', counts: { failed: 1 } },
      { id: 'p', source: 'trip', status: 'submitted', counts: { failed: 2 }, followedUp: false },
      { id: 'q', source: 'trip', status: 'submitted', counts: { failed: 2 }, followedUp: true },
    ];
    const events = [{ id: 'i', event: 'inspection', date: addDays(TODAY, 3) }, { id: 'm', event: 'meeting', date: addDays(TODAY, 3) }, { id: 'far', event: 'inspection', date: addDays(TODAY, 20) }];
    const b = inspectionBuckets({ rows, events, today: TODAY });
    expect(b.open.map((r) => r.id)).toEqual(['d', 'p']);
    expect(b.completed.map((r) => r.id)).toEqual(['s', 'q']);
    expect(b.scheduled.map((r) => r.id)).toEqual(['i']);
  });
});

describe('near miss (FB-NEARMISS)', () => {
  it('has the HeavyJob prompts in three groups, with the typo fixed', () => {
    expect(NEAR_MISS_FIELDS.map((g) => g.map((x) => x.label))).toEqual([['Type'], ['Severity', 'Probability', 'Exposure'], ['Unsafe Act', 'Unsafe Condition', 'Equipment']]);
    const prompts = NEAR_MISS_FIELDS.flat().map((x) => x.prompt);
    expect(prompts).toContain('What are the odds of this occurring?');
    expect(prompts.join(' ')).not.toContain('occuring');
    expect(NEAR_MISS_OPTIONS.severity).toEqual(['Minor first aid', 'Medical treatment', 'Lost time', 'Fatality possible']);
    expect(MAX_PHOTOS).toBe(15);
  });
  it('builds a near_miss incident with mapped severity and the seven categories in details', () => {
    const row = nearMissRow({
      occurred_at: '2026-12-10T09:30', description: ' Loader backed up ', location: 'Pit 2', employees: [{ id: 'e1' }],
      type: 'Struck by', severity: 'Lost time', probability: 'Likely', exposure: '2–5', unsafe_act: 'Rushing', unsafe_condition: 'Bad footing', equipment: 'None',
      action_taken: 'Stopped work', corrective_action: 'Spotter added',
    }, { job: '100800', photoPaths: ['incidents/x/1.jpg'] });
    expect(row).toMatchObject({ incident_type: 'near_miss', severity: 'lost_time', location: 'Pit 2', description: 'Loader backed up', job_number: '100800', photo_paths: ['incidents/x/1.jpg'] });
    expect(row.details.source).toBe('field_near_miss');
    expect(row.details.near_miss).toEqual({
      type: 'Struck by', severity: 'Lost time', probability: 'Likely', exposure: '2–5', unsafe_act: 'Rushing', unsafe_condition: 'Bad footing', equipment: 'None',
      action_taken: 'Stopped work', corrective_action: 'Spotter added', employee_ids: ['e1'],
    });
    expect(validateNearMiss({ occurred_at: 'x', location: 'y' })).toEqual(['Describe what happened.']);
  });
});

describe('incidents (FB-INCIDENT, FB-INCFORMS)', () => {
  it('11 incident form types in HeavyJob order', () => {
    expect(INCIDENT_FORM_TYPES.map((x) => x.label)).toEqual([
      'Company Owned Equipment', 'Employee Injury', 'Employee Involved Form', 'Environment', 'Other Equipment', 'Property',
      'Subcontractor/Visitor', 'Theft Report', 'Utility Strike', 'Vehicle', 'Witness Statement',
    ]);
    expect(INCIDENT_FORM_TYPES.find((x) => x.key === 'utility_strike').fields.map((x) => x.key)).toContain('locate_ticket_no');
    expect(INCIDENT_FORM_TYPES.find((x) => x.key === 'theft').fields.find((x) => x.label === 'Est. value').office).toBe(true);
  });
  it('row: columns plus details; same-as-PIC copies the person in charge', () => {
    const f = { ...blankIncident('2026-12-10T08:00'), description: 'Pipe fell', location: 'Trench', address: { line1: '1 Main', line2: '', city: 'Lexington', state: 'KY', zip: '40505', country: 'USA' },
      person_in_charge: { name: 'Jason Ward', phone: '555', email: '' }, same_as_pic: true, notes: [{ at: 'a', by: 'me', text: 'n1' }] };
    const row = incidentRow(f, { job: '100800', prior: { other_key: 1 } });
    expect(row).toMatchObject({ incident_type: 'other', severity: 'minor', job_number: '100800', injured_employee_id: null });
    expect(row.details).toMatchObject({ source: 'field_incident', other_key: 1, same_as_pic: true });
    expect(row.details.address.city).toBe('Lexington');
    expect(row.details.person_most_familiar).toEqual({ name: 'Jason Ward', phone: '555', email: '' });
    expect(row.photo_paths).toBeUndefined();
    expect(validateFieldIncident(blankIncident(''))).toEqual(['When did the incident happen?', 'What happened?', 'Where on the job site?']);
    const back = incidentToForm({ ...row, occurred_at: '2026-12-10T13:00:00Z' });
    expect(back.address.city).toBe('Lexington');
    expect(back.notes).toEqual([{ at: 'a', by: 'me', text: 'n1' }]);
  });
  it('list: grouped by job, chips, MM/DD/YY, filters and the badge count', () => {
    const l = [
      { id: 1, job_number: '100800', occurred_at: '2026-12-02T15:00:00Z', incident_type: 'injury', status: 'open' },
      { id: 2, job_number: '226436', occurred_at: '2026-12-03T15:00:00Z', incident_type: 'vehicle', status: 'locked' },
      { id: 3, job_number: '100800', occurred_at: '2026-12-04T15:00:00Z', incident_type: 'vehicle', status: 'under_review' },
    ];
    const g = incidentGroups(l, { 100800: 'Allenco Trucking' });
    expect(g.map((x) => [x.label, x.items.map((i) => i.id)])).toEqual([['100800 ALLENCO TRUCKING', [3, 1]], ['226436', [2]]]);
    expect([incidentChip('open'), incidentChip('under_review'), incidentChip('locked'), incidentChip('closed')]).toEqual(['Sent', 'Sent', 'Locked', 'Closed']);
    expect(mmddyy('2026-12-02T15:00:00Z')).toBe('12/02/26');
    expect(filterIncidents(l, { types: ['vehicle'] }).map((i) => i.id)).toEqual([2, 3]);
    expect(filterIncidents(l, { from: '2026-12-03', to: '2026-12-03' }).map((i) => i.id)).toEqual([2]);
    expect(activeFilters({ types: ['vehicle'] })).toBe(1);
    expect(activeFilters({ from: 'x', types: ['a'], statuses: ['open'] })).toBe(3);
  });
  it('desktop Field details lines', () => {
    const lines = detailLines({ address: { city: 'Lexington', state: 'KY', line2: '' }, same_as_pic: true, forms: [{ type: 'utility_strike' }], notes: [] });
    expect(lines).toEqual([['Address', 'city: Lexington; state: KY'], ['Same as pic', 'Yes'], ['Forms', 'Utility Strike']]);
  });
});

describe('parseFieldQr (D9)', () => {
  it.each([
    [observeUrl('https://taccon.netlify.app', '100800'), { kind: 'observe', job: '100800', to: '/field/observations?job=100800' }],
    [observeUrl('https://taccon.netlify.app', ''), { kind: 'observe', job: '', to: '/field/observations' }],
    ['taccon:template:abc-123', { kind: 'template', id: 'abc-123', to: '/field/forms/new?template=abc-123' }],
    ['TACCON:equipment:EX 210', { kind: 'equipment', no: 'EX 210', to: '/field/forms/new?inspect=1&equipment=EX%20210' }],
    ['https://example.com/other', null],
    ['taccon:template:', null],
    ['hello', null],
    ['', null],
  ])('%s', (text, want) => {
    expect(parseFieldQr(text)).toEqual(want);
  });
});
