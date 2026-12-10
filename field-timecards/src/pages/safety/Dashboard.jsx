import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { today as todayFn, addDays } from '../../lib/dates.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import Icon from '../../components/hj/Icon.jsx';
import {
  OBSERVATION_KINDS, INCIDENT_TYPES, label, certState,
} from '../../lib/safety.js';
import {
  outstandingItems, inspectionCounts, preTripCounts, sumCounts, inRange, easternDay, shortDate, recorderName, DEFAULT_THRESHOLD,
} from '../../lib/safetyData.js';
import { SafetyPage, useRecorders, useJobs } from './common.jsx';
import { loadOutstanding } from './Outstanding.jsx';
import { loadPreTrips } from './Inspections.jsx';

// Reads that a user may not be allowed (or a table that is missing) count as none.
const safe = async (q) => { const { data, error } = await q; return error ? [] : data || []; };

// /safety/dashboard: Allen's Safety Dashboard (HCSS did not show its own to us).
// Everything is read from existing records; row security decides what each person sees.
export default function SafetyDashboard() {
  const today = todayFn();
  const from7 = addDays(today, -6);
  const from30 = addDays(today, -29);
  const rec = useRecorders();
  const data = useLoad(async () => {
    const [out, meetings, forms, templates, trips, incidents, observations, certs] = await Promise.all([
      loadOutstanding(),
      safe(db.from('safety_meeting').select('*').gte('meeting_date', from30).order('meeting_date', { ascending: false }).limit(1000)),
      safe(db.from('safety_form').select('*').gte('work_date', from30).neq('status', 'draft').limit(2000)),
      safe(db.from('safety_form_template').select('id,name,fields')),
      loadPreTrips(from30, today),
      safe(db.from('safety_incident').select('*').order('occurred_at', { ascending: false }).limit(1000)),
      safe(db.from('safety_observation').select('*').gte('observed_at', `${from30}T00:00:00`).order('observed_at', { ascending: false }).limit(1000)),
      safe(db.from('employee_cert').select('id,expires_on').limit(5000)),
    ]);
    const mids = meetings.map((m) => m.id);
    const attendees = mids.length ? await safe(db.from('safety_meeting_attendee').select('meeting_id,signed_at').in('meeting_id', mids)) : [];
    return { out, meetings, forms, templates, trips, incidents, observations, certs, attendees };
  }, [today]);
  const jobs = useJobs([]);
  const d = data.data;

  const stats = useMemo(() => {
    if (!d) return null;
    const outstanding = outstandingItems({ ...d.out, jobs: jobs.names, names: rec.names, today });
    const m7 = d.meetings.filter((m) => inRange(m.meeting_date, from7, today));
    const att = m7.map((m) => {
      const rows = d.attendees.filter((a) => a.meeting_id === m.id);
      return rows.length ? rows.filter((a) => a.signed_at).length / rows.length : null;
    }).filter((x) => x != null);
    const tById = Object.fromEntries(d.templates.map((t) => [t.id, t]));
    const f30 = d.forms.filter((f) => inRange(f.work_date, from30, today));
    const counts = sumCounts([
      ...f30.map((f) => inspectionCounts(tById[f.template_id]?.fields, f.answers)),
      ...d.trips.trips.map((p) => preTripCounts(p.items)),
    ]);
    const openInc = d.incidents.filter((i) => ['open', 'under_review'].includes(i.status));
    const o7 = d.observations.filter((o) => inRange(o.observed_at, from7, today));
    const byKind = OBSERVATION_KINDS.map(([k, l]) => [l, o7.filter((o) => o.kind === k).length]).filter(([, n]) => n);
    const certsDue = d.certs.filter((c) => certState(c.expires_on, today) === 'soon').length;
    return {
      outstanding: outstanding.length, overdue: outstanding.filter((r) => r.days >= DEFAULT_THRESHOLD).length,
      meetings: m7.length, attendance: att.length ? Math.round((att.reduce((a, b) => a + b, 0) / att.length) * 100) : null,
      inspections: f30.length + d.trips.trips.length, passPct: counts.inspected ? counts.passPct : null,
      openIncidents: openInc.length, observations: o7.length, byKind, certsDue,
    };
  }, [d, jobs.names, rec.names, today, from7, from30]);

  const recent = useMemo(() => {
    if (!d) return [];
    const tById = Object.fromEntries(d.templates.map((t) => [t.id, t]));
    const take = (list, n = 10) => list.slice(0, n);
    return [
      ...take(d.meetings).map((m) => ({ id: `m${m.id}`, when: m.created_at || m.meeting_date, day: m.meeting_date, what: 'Meeting', text: m.topic, job: m.job_number, by: m.created_by, to: `/safety/meetings/${m.id}` })),
      ...take([...d.forms].sort((a, b) => String(b.submitted_at || b.work_date).localeCompare(String(a.submitted_at || a.work_date))))
        .map((f) => ({ id: `f${f.id}`, when: f.submitted_at || f.work_date, day: f.work_date, what: 'Inspection', text: tById[f.template_id]?.name || 'Inspection', job: f.job_number, by: f.submitted_by, to: `/safety/inspections/${f.id}` })),
      ...take(d.incidents).map((i) => ({ id: `i${i.id}`, when: i.occurred_at, day: easternDay(i.occurred_at), what: 'Incident', text: label(INCIDENT_TYPES, i.incident_type), job: i.job_number, by: i.created_by, to: '/safety/incidents' })),
      ...take(d.observations).map((o) => ({ id: `o${o.id}`, when: o.observed_at, day: easternDay(o.observed_at), what: 'Observation', text: o.body, job: o.job_number, by: o.created_by, to: '/safety/observations' })),
    ].sort((a, b) => String(b.when).localeCompare(String(a.when))).slice(0, 10);
  }, [d]);

  const s = stats;
  const tiles = [
    { to: '/safety/outstanding', icon: 'bell', title: 'Outstanding Items', value: s?.outstanding, red: true, note: s ? `${s.overdue} open ${DEFAULT_THRESHOLD}+ days` : '' },
    { to: '/safety/meetings', icon: 'users', title: 'Meetings · Last 7 days', value: s?.meetings, note: s?.attendance != null ? `Average attendance ${s.attendance}%` : 'No sign-in lists yet' },
    { to: '/safety/inspections?range=last30', icon: 'clipboard', title: 'Inspections · Last 30 days', value: s?.inspections, note: s?.passPct != null ? `${s.passPct}% of items passed` : 'No items inspected' },
    { to: '/safety/incidents', icon: 'cone', title: 'Open Incidents', value: s?.openIncidents, note: 'Open or under review' },
    { to: '/safety/observations', icon: 'eye', title: 'Observations · Last 7 days', value: s?.observations, note: s?.byKind.length ? s.byKind.map(([l, n]) => `${l} ${n}`).join(' · ') : 'None posted' },
    { to: '/safety/certs', icon: 'checkcircle', title: 'Certifications expiring in 30 days', value: s?.certsDue, note: 'Due for renewal' },
  ];
  const cols = [
    { key: 'day', label: 'Date', render: (r) => shortDate(r.day), csv: (r) => shortDate(r.day) },
    { key: 'what', label: 'Type' },
    { key: 'text', label: 'Description', render: (r) => <Link to={r.to} className="sf-trunc wide" title={r.text}>{r.text}</Link>, get: (r) => r.text },
    { key: 'job', label: 'Job', get: (r) => jobs.text(r.job) },
    { key: 'by', label: 'Recorder', get: (r) => recorderName(r.by, rec.names) },
  ];
  return (
    <SafetyPage title="Safety Dashboard">
      <ErrorNote error={data.error} />
      <div className="sf-tiles">
        {tiles.map((t) => (
          <Link key={t.title} to={t.to} className="sf-tile">
            <span className="sf-tile-head"><Icon name={t.icon} size={14} /> {t.title}</span>
            <span className={`sf-tile-num${t.red && t.value ? ' sf-red' : ''}`}>{data.loading ? '…' : t.value ?? 0}</span>
            <span className="sf-tile-note">{data.loading ? '' : t.note}</span>
          </Link>
        ))}
      </div>
      <section className="sf-section-card" aria-label="Recent activity">
        <div className="sf-section-head static"><b>Recent activity</b></div>
        <div className="sf-section-body">
          <DataGrid columns={cols} rows={recent} rowKey="id" loading={data.loading} hideToolbar filterRow={false} emptyText="No data available in table" />
        </div>
      </section>
    </SafetyPage>
  );
}
