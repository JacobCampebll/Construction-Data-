import { describe, it, expect } from 'vitest';
import {
  incidentActions, canEditIncident, validateIncident, certState, bannerNotes, validateLocation, mapsLink, locationRow, empName, label, INCIDENT_TYPES,
} from './safety.js';

describe('incident rules', () => {
  it('offers lock, unlock and close only to safety or admin', () => {
    expect(incidentActions('open', { canEdit: true }).map((a) => a[1])).toEqual(['Send for review']);
    expect(incidentActions('open', { canEdit: true, canLock: true }).map((a) => a[1])).toEqual(['Send for review', 'Lock']);
    expect(incidentActions('locked', { canEdit: false })).toEqual([]);
    expect(incidentActions('locked', { canLock: true }).map((a) => a[1])).toEqual(['Unlock', 'Close']);
    expect(incidentActions('closed', { canLock: true }).map((a) => a[0])).toEqual(['under_review']);
  });

  it('matches the database edit rule', () => {
    const inc = { id: 'i1', status: 'open', created_by: 'Tom@x.com' };
    expect(canEditIncident(inc, { email: 'tom@x.com' })).toBe(true);
    expect(canEditIncident(inc, { email: 'ann@x.com' })).toBe(false);
    expect(canEditIncident(inc, { email: 'ann@x.com', collaborators: [{ incident_id: 'i1', email: 'ann@x.com', can_edit: true }] })).toBe(true);
    expect(canEditIncident(inc, { email: 'ann@x.com', collaborators: [{ incident_id: 'i1', email: 'ann@x.com', can_edit: false }] })).toBe(false);
    expect(canEditIncident({ ...inc, status: 'locked' }, { email: 'tom@x.com' })).toBe(false);
    expect(canEditIncident({ ...inc, status: 'locked' }, { email: 'sam@x.com', isSafety: true })).toBe(true);
  });

  it('requires when, what and a type', () => {
    expect(validateIncident({})).toHaveLength(3);
    expect(validateIncident({ occurred_at: '2026-12-10T08:00', description: 'Slipped', incident_type: 'injury' })).toEqual([]);
    expect(label(INCIDENT_TYPES, 'near_miss')).toBe('Near miss');
  });
});

describe('certifications', () => {
  it('flags expired and due-soon dates', () => {
    expect(certState('2026-12-01', '2026-12-10')).toBe('expired');
    expect(certState('2026-12-30', '2026-12-10')).toBe('soon');
    expect(certState('2027-06-01', '2026-12-10')).toBe('ok');
    expect(certState(null, '2026-12-10')).toBe('none');
  });
  it('names employees last, first', () => {
    expect(empName({ first_name: 'Tom', last_name: 'Reed' })).toBe('Reed, Tom');
    expect(empName({ employee_no: '12' })).toBe('12');
  });
});

describe('job notes on cards', () => {
  const notes = [
    { id: 1, title: 'B', severity: 'info', show_banner: true, active: true },
    { id: 2, title: 'Power lines', severity: 'danger', show_banner: true, active: true, starts_on: '2026-12-01' },
    { id: 3, title: 'Old', severity: 'danger', show_banner: true, active: true, ends_on: '2026-11-30' },
    { id: 4, title: 'Hidden', severity: 'danger', show_banner: false, active: true },
    { id: 5, title: 'Off', severity: 'danger', show_banner: true, active: false },
  ];
  it('shows active banner notes in date range, danger first', () => {
    expect(bannerNotes(notes, '2026-12-10').map((n) => n.id)).toEqual([2, 1]);
    expect(bannerNotes(notes, '2026-11-15').map((n) => n.id)).toEqual([3, 1]);
  });
});

describe('job locations', () => {
  it('checks coordinates, milepoints and links', () => {
    expect(validateLocation({ name: 'KY 9' })).toEqual([]);
    expect(validateLocation({ name: '' })).toContain('Give the location a name.');
    expect(validateLocation({ name: 'x', kind: 'phase' })).toContain('A phase location needs a phase code.');
    expect(validateLocation({ name: 'x', latitude: '95', longitude: '-84' })).toContain('Latitude must be between -90 and 90.');
    expect(validateLocation({ name: 'x', latitude: '38' })).toContain('Enter both latitude and longitude, or neither.');
    expect(validateLocation({ name: 'x', begin_mp: '5', end_mp: '2' })).toContain('End milepoint is before the begin milepoint.');
    expect(validateLocation({ name: 'x', maps_url: 'javascript:alert(1)' })).toHaveLength(1);
  });
  it('builds a map link and a clean row', () => {
    expect(mapsLink({ latitude: 38.1, longitude: -84.5 })).toBe('https://www.google.com/maps?q=38.1,-84.5');
    expect(mapsLink({ maps_url: 'https://maps.app/x', latitude: 1, longitude: 2 })).toBe('https://maps.app/x');
    expect(mapsLink({})).toBeNull();
    const row = locationRow({ kind: 'job', phase_code: '2', name: ' KY 9 ', begin_mp: '1.5', latitude: '' }, '226436');
    expect(row).toMatchObject({ job_number: '226436', kind: 'job', phase_code: null, name: 'KY 9', begin_mp: 1.5, latitude: null });
  });
});
