import { describe, it, expect } from 'vitest';
import { parseTopic, joinTopic, meetingTypes, MEETING_TYPES } from './safety.js';
import {
  meetingAttendance, attendanceText, inspectionCounts, preTripCounts, preTripAnswer, groupBySection,
  docMeetingId, docsByMeeting, meetingDocNote, filterMeetings,
} from './safetyData.js';
import { meetingReportPdf, inspectionPdf } from './pdf.js';

// jsPDF writes text uncompressed by default, so the page text can be read back.
const pdfText = (doc) => doc.output().replace(/\\([()])/g, '$1');

describe('meeting topics (C5, C13)', () => {
  it('splits type and subject on the first " — "', () => {
    expect(parseTopic('MSHA 2022+ — Lockout/Tagout')).toEqual({ type: 'MSHA 2022+', subject: 'Lockout/Tagout' });
    expect(parseTopic('Other — Heat — hydration')).toEqual({ type: 'Other', subject: 'Heat — hydration' });
    expect(parseTopic('Trench safety')).toEqual({ type: '', subject: 'Trench safety' });
    expect(parseTopic(null)).toEqual({ type: '', subject: '' });
  });
  it('joins them back, and lists the standard types plus any already used', () => {
    expect(joinTopic('MSHA 2022+', 'Lockout/Tagout')).toBe('MSHA 2022+ — Lockout/Tagout');
    expect(joinTopic('', 'Trench safety')).toBe('Trench safety');
    expect(MEETING_TYPES).toEqual(['Allen Co Safety', 'MSHA 2022+', 'Toolbox Talk', 'Other']);
    expect(meetingTypes([{ topic: 'Paving Crew — Rollers' }, { topic: 'Toolbox Talk — Ladders' }, { topic: 'Old' }]))
      .toEqual([...MEETING_TYPES, 'Paving Crew']);
  });
});

describe('meeting attendance (C8)', () => {
  it('counts signed employees over employees, visitors apart', () => {
    const emp = (n, signed) => Array.from({ length: n }, (_, i) => ({ employee_id: `e${i}`, signed_at: i < signed ? '2026-12-10T12:00:00Z' : null }));
    const a = meetingAttendance([...emp(22, 20), { employee_id: null, signed_at: '2026-12-10T12:00:00Z' }, { signed_at: null }]);
    expect(a).toEqual({ employees: 22, employeesSigned: 20, visitors: 2, visitorsSigned: 1, pct: 91 });
    expect(attendanceText(a)).toBe('Attendance: 91%');
    const none = meetingAttendance([{ signed_at: '2026-12-10T12:00:00Z' }]);
    expect(none.pct).toBeNull();
    expect(attendanceText(none)).toBe('Attendance: —');
  });
});

describe('meeting filters and documents (C4, C12)', () => {
  const meetings = [
    { id: 'm1', topic: 'MSHA 2022+ — Lockout/Tagout' },
    { id: 'm2', topic: 'Toolbox Talk — Ladders' },
    { id: 'm3', topic: 'Trench safety' },
  ];
  const att = [
    { meeting_id: 'm1', employee_id: 'e1', signed_at: '2026-12-10T12:00:00Z' },
    { meeting_id: 'm2', employee_id: 'e1', signed_at: null },
  ];
  const ids = (v) => filterMeetings(meetings, att, v, parseTopic).map((m) => m.id);
  it('filters on type, subject, topic and employees', () => {
    expect(ids({ type: 'MSHA 2022+' })).toEqual(['m1']);
    expect(ids({ subjects: ['Ladders', 'Trench safety'] })).toEqual(['m2', 'm3']);
    expect(ids({ topics: ['Trench safety'] })).toEqual(['m3']);
    expect(ids({ employees: ['e1'] })).toEqual(['m1', 'm2']);
    expect(ids({ employees: ['e1'], onsite: '1' })).toEqual(['m1', 'm2']);
    expect(ids({ employees: ['e1'], attended: '1' })).toEqual(['m1']);
  });
  it('ties job documents to meetings by their note', () => {
    expect(meetingDocNote('m1')).toBe('meeting:m1');
    expect(docMeetingId('meeting:m1 sign-in sheet')).toBe('m1');
    expect(docMeetingId('Rev 3')).toBe('');
    const by = docsByMeeting([
      { id: 'd1', category: 'Safety Meeting', note: 'meeting:m1' },
      { id: 'd2', category: 'Plans', note: 'meeting:m1' },
      { id: 'd3', category: 'Safety Meeting', note: 'meeting:m2' },
    ]);
    expect(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.map((d) => d.id)]))).toEqual({ m1: ['d1'], m2: ['d3'] });
  });
});

describe('inspection counts and sections (D5, D9, D12)', () => {
  it('counts 97 passed, 1 failed, 1 N/A', () => {
    const fields = Array.from({ length: 99 }, (_, i) => ({ key: `q${i}`, type: 'yesno' }));
    const answers = Object.fromEntries(fields.map((f, i) => [f.key, i < 97 ? 'yes' : i === 97 ? 'no' : 'na']));
    expect(inspectionCounts(fields, answers)).toMatchObject({ total: 99, inspected: 98, passed: 97, failed: 1, na: 1, passPct: 99, failPct: 1 });
  });
  it('reads pre-trip items as pass, fail and N/A', () => {
    expect(preTripCounts({ lights: 'ok', brakes: 'defect', tires: 'fail', horn: 'na' })).toMatchObject({ total: 4, inspected: 3, passed: 1, failed: 2, na: 1 });
    expect([preTripAnswer('ok'), preTripAnswer('DEFECT'), preTripAnswer('n/a'), preTripAnswer('')]).toEqual(['yes', 'no', 'na', '']);
  });
  it('groups questions by section in template order, General by default', () => {
    const g = groupBySection([
      { key: 'a', section: 'Electrical' }, { key: 'b' }, { key: 'c', section: 'Electrical' }, { key: '_followups' }, { key: 'd', section: ' ' },
    ]);
    expect(g.map((s) => [s.section, s.fields.map((f) => f.key)])).toEqual([['Electrical', ['a', 'c']], ['General', ['b', 'd']]]);
  });
});

describe('Safety report PDFs (C10, D13)', () => {
  it('prints a Safety Meeting Report with attendance, documents and signatures', () => {
    const doc = meetingReportPdf([{
      meeting: { meeting_date: '2026-12-08', created_at: '2026-12-08T13:00:00Z', topic: 'MSHA 2022+ — Lockout/Tagout' },
      job: '226436: US 60', recorder: '101: SAM SAFETY', type: 'MSHA 2022+', subject: 'Lockout/Tagout',
      attendees: [
        { code: '101', name: 'Reed, Tom', employee: true, onsite: true, attended: true, signed_at: '2026-12-08T13:05:00Z' },
        { code: '', name: 'Visitor Vic', employee: false, onsite: true, attended: false },
      ],
      docs: [{ name: 'sign-in.pdf', url: 'https://files.example/sign-in.pdf' }],
    }]);
    const t = pdfText(doc);
    for (const s of ['Safety Meeting Report', 'Allen Company', 'Recorder:', '101: SAM SAFETY', 'Meeting Type:', 'Scheduled For:', 'ATTENDANCE',
      'Employees: 100% (1 on site, 1 attended)', 'On-site', 'DOCUMENTS', 'sign-in.pdf', 'SIGNATURES', 'Reed, Tom']) {
      expect(t).toContain(s);
    }
    expect(t).toContain('https://files.example/sign-in.pdf');
  });
  it('prints an inspection with its general information, summary and failed follow-ups', () => {
    const doc = inspectionPdf([{
      name: 'Shop Inspection', date: '12/4/2026', job: '226436', location: '38.1, -84.5', type: 'Facility', inspector: 'Sam', recordedBy: 'Sam',
      notes: '', counts: { total: 3, failed: 1 },
      sections: [{ section: 'Electrical', items: [
        { label: 'Panel clear', answer: 'no', status: 'In Progress' },
        { label: 'Exits marked', answer: 'yes' },
      ] }],
    }], { passed: false });
    const t = pdfText(doc);
    for (const s of ['ALLEN COMPANY', 'SHOP INSPECTION', 'GENERAL INFORMATION', 'Inspection Date', 'Location', '38.1, -84.5', 'Inspection Received',
      'Summary: Total Items: 3', '! 1 Failed', 'ELECTRICAL', 'Panel clear', '! Failed', 'Status: In Progress', '(no notes)']) {
      expect(t).toContain(s);
    }
    expect(t).not.toContain('Exits marked');
  });
});
