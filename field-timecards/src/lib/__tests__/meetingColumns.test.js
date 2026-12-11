import { describe, it, expect } from 'vitest';
import {
  agendaJson, agendaFromJson, meetingAgenda, meetingRow, attendeeSignatures, legacySignatureUpdates,
  meetingState, sendStatus, meetingBuckets, MEETING_STATUSES, formatAgenda,
} from '../fieldSafety.js';

const TODAY = '2026-12-11';

describe('safety_meeting.agenda column', () => {
  it('agendaJson keeps type, subject and covered; drops blank subjects', () => {
    expect(agendaJson([{ type: 'Toolbox Talk', subject: 'Ladders', covered: 1 }, { type: '', subject: '  ' }, null].filter(Boolean)))
      .toEqual([{ type: 'Toolbox Talk', subject: 'Ladders', covered: true }]);
  });
  it('agendaFromJson reads the column and is null when it is empty or not a list', () => {
    expect(agendaFromJson(null)).toBeNull();
    expect(agendaFromJson({})).toBeNull();
    expect(agendaFromJson([{ type: 'MSHA 2022+', subject: 'Lockout', covered: true }])).toEqual([{ covered: true, type: 'MSHA 2022+', subject: 'Lockout' }]);
    expect(agendaFromJson([{ topic: 'Toolbox Talk — Heat' }])).toEqual([{ covered: false, type: 'Toolbox Talk', subject: 'Heat' }]);
  });
  it('meetingAgenda: the column wins; old packed notes and the topic are the fallbacks', () => {
    const packed = formatAgenda('Wet.', [{ covered: true, type: 'Toolbox Talk', subject: 'Ladders' }], { a1: 'meetings/m1/a1.png' });
    expect(meetingAgenda({ notes: packed })).toEqual({ text: 'Wet.', items: [{ covered: true, type: 'Toolbox Talk', subject: 'Ladders' }], sigs: { a1: 'meetings/m1/a1.png' } });
    const both = meetingAgenda({ notes: packed, agenda: [{ type: 'Toolbox Talk', subject: 'Heat', covered: false }] });
    expect(both.items).toEqual([{ covered: false, type: 'Toolbox Talk', subject: 'Heat' }]);
    expect(both.text).toBe('Wet.');
    expect(meetingAgenda({ topic: 'MSHA 2022+ — Lockout', notes: 'Plain notes' })).toEqual({ text: 'Plain notes', items: [{ covered: false, type: 'MSHA 2022+', subject: 'Lockout' }], sigs: {} });
  });
  it('meetingRow writes topic = first subject, the agenda column and only the free notes', () => {
    const row = meetingRow({ date: TODAY, job: '100800', items: [{ type: 'Allen Co Safety', subject: 'Caught between' }, { type: 'Toolbox Talk', subject: 'Ladders', covered: true }], text: '  Crew of 6. ' });
    expect(row).toEqual({
      meeting_date: TODAY, job_number: '100800', topic: 'Allen Co Safety — Caught between',
      agenda: [{ type: 'Allen Co Safety', subject: 'Caught between', covered: false }, { type: 'Toolbox Talk', subject: 'Ladders', covered: true }],
      notes: 'Crew of 6.',
    });
    expect(row.notes).not.toMatch(/Agenda:|Sig:/);
    expect(meetingRow({ date: TODAY })).toMatchObject({ job_number: null, topic: 'Safety meeting', agenda: [], notes: null });
  });
});

describe('safety_meeting_attendee.signature_path', () => {
  it('attendeeSignatures: the row path wins over an old notes line', () => {
    expect(attendeeSignatures([{ id: 'a1', signature_path: 'new.png' }, { id: 'a2' }], { a1: 'old.png', a2: 'old2.png' })).toEqual({ a1: 'new.png', a2: 'old2.png' });
  });
  it('legacySignatureUpdates: only attendees with an old path and none on the row', () => {
    expect(legacySignatureUpdates([{ id: 'a1', signature_path: 'x' }, { id: 'a2' }, { id: 'a3' }], { a1: 'o1', a2: 'o2' })).toEqual([{ id: 'a2', signature_path: 'o2' }]);
  });
});

describe('safety_meeting.status', () => {
  it('statuses match the database check', () => {
    expect(MEETING_STATUSES).toEqual(['open', 'scheduled', 'completed', 'cancelled']);
  });
  it('meetingState: status first; open / empty status derives from the sign-in list', () => {
    expect(meetingState({ status: 'cancelled' }, true)).toBe('cancelled');
    expect(meetingState({ status: 'scheduled' }, false)).toBe('scheduled');
    expect(meetingState({ status: 'completed' }, false)).toBe('completed');
    expect(meetingState({ status: 'open' }, false)).toBe('open');
    expect(meetingState({ status: 'open' }, true)).toBe('completed');
    expect(meetingState({ status: null }, true)).toBe('completed');
    expect(meetingState({}, false)).toBe('open');
    expect(meetingState({ status: 'junk' }, false)).toBe('open');
  });
  it('sendStatus: completed once someone attended', () => {
    expect(sendStatus([{ signed_at: null }])).toBe('open');
    expect(sendStatus([{ signed_at: '2026-12-11T12:00:00Z' }])).toBe('completed');
  });
  it('meetingBuckets use the status and leave cancelled meetings out', () => {
    const meetings = [
      { id: 'o', meeting_date: TODAY, status: 'open' },
      { id: 'legacy', meeting_date: TODAY },
      { id: 'signed', meeting_date: TODAY, status: 'open' },
      { id: 'done', meeting_date: TODAY, status: 'completed' },
      { id: 'sch', meeting_date: '2026-12-13', status: 'scheduled' },
      { id: 'x', meeting_date: TODAY, status: 'cancelled' },
    ];
    const b = meetingBuckets({ meetings, attendees: [{ meeting_id: 'signed', signed_at: 'now' }, { meeting_id: 'x', signed_at: 'now' }], today: TODAY });
    expect(b.inProgress.map((m) => m.id).sort()).toEqual(['legacy', 'o']);
    expect(b.completed.map((m) => m.id).sort()).toEqual(['done', 'signed']);
    expect(b.scheduledMeetings.map((m) => m.id)).toEqual(['sch']);
    expect([...b.inProgress, ...b.completed, ...b.scheduledMeetings].some((m) => m.id === 'x')).toBe(false);
  });
});
