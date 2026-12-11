import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/hj/Icon.jsx';
import { changedByName, isRealEmail, lastChangedText } from '../../lib/people.js';
import { inspectionCounts, preTripCounts, meetingAttendance, attendanceText } from '../../lib/safetyData.js';
import {
  parseDiary, diaryChangedBy, stamp, timeCardLine, metricRows, contactInfo, uninspectedEquipment,
} from '../../lib/digest.js';
import { inspectionPdf, showPdf } from '../../lib/pdf.js';
import { formReport } from '../safety/InspectionDetail.jsx';
import DigestSection, { DigestBar } from './DigestSection.jsx';

const lower = (s) => String(s || '').trim().toLowerCase();

// Daily Report for one foreman on one job and day (Reports › Daily Report, filters filled in).
export const dailyReportLink = (job, date, foreman) => `/reports/daily-report?${new URLSearchParams({ job, from: date, to: date, foreman }).toString()}`;

/*
 * Safety rows for one foreman on one day: inspections (company forms = Allen, pre-trips =
 * Equipment), meetings, and equipment on their cards with no pre-trip that day.
 */
export function foremanSafety(group, date, extras, nameOf) {
  const ids = new Set(group.cards.map((c) => c.id));
  const email = lower(group.foreman_email);
  const mine = (cardId, by) => (cardId ? ids.has(cardId) : Boolean(email) && lower(by) === email);
  const forms = extras.forms.filter((f) => f.work_date === date && f.job_number === group.job_number && mine(f.card_id, f.submitted_by));
  const trips = extras.trips.filter((t) => t.card_id && ids.has(t.card_id));
  const inspections = [
    ...forms.map((f) => {
      const t = extras.templates[f.template_id];
      const c = inspectionCounts(t?.fields, f.answers);
      return { id: f.id, type: 'Allen', name: t?.name || 'Inspection', to: `/safety/inspections/${f.id}`, inspector: nameOf(f.submitted_by), up: c.passed, down: c.failed };
    }),
    ...trips.map((p) => {
      const c = preTripCounts(p.items);
      return { id: `pt-${p.id}`, type: 'Equipment', name: 'Pre-Trip Inspection', to: `/safety/inspections/pt-${p.id}`, inspector: nameOf(p.inspector), up: c.passed, down: c.failed };
    }),
  ];
  const meetings = extras.meetings.filter((m) => m.meeting_date === date && m.job_number === group.job_number && mine(m.card_id, m.created_by))
    .map((m) => ({ ...m, attendance: meetingAttendance(extras.attendees.filter((a) => a.meeting_id === m.id)) }));
  const seen = new Set();
  const uninspected = [];
  for (const c of group.cards) {
    for (const u of uninspectedEquipment(extras.cardEq.filter((e) => e.card_id === c.id), extras.trips, date)) {
      if (!seen.has(u.equipment_id)) { seen.add(u.equipment_id); uninspected.push(u); }
    }
  }
  return { forms, inspections, meetings, uninspected };
}

function ContactBar({ info }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="dg-tl-row dg-contact">
      <span className="dg-tl-icon" aria-hidden="true"><Icon name="user" size={14} /></span>
      <div className="dg-contact-main">
        {info.mobile && <span><b>Mobile:</b> {info.mobile}</span>}
        {info.other && <span><b>Other:</b> {info.other}</span>}
        {info.email && <a href={`mailto:${info.email}`}>{info.email}</a>}
        <span className="dg-more-wrap" ref={ref}>
          <button type="button" className="hj-link-btn dg-contact-more" aria-expanded={open} onClick={() => setOpen(!open)}>More</button>
          {open && (
            <span className="dg-tip" role="tooltip">
              {info.mobile && <span>Mobile: {info.mobile}</span>}
              {info.other && <span>Other: {info.other}</span>}
              {info.email && <a href={`mailto:${info.email}`}>{info.email}</a>}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function Metric({ row }) {
  return (
    <div className={`dg-metric dg-m-${row.key}`}>
      <Icon name={row.icon} size={13} />
      <div>
        <b>{row.value}</b>
        <small>{row.caption}</small>
      </div>
      {row.variance && (
        <span className={`dg-var ${row.variance.dir}`} title={row.variance.dir === 'up' ? 'Over expected' : 'Under expected'}>
          {row.variance.value.toLocaleString('en-US', { maximumFractionDigits: 1 })} {row.variance.dir === 'up' ? '↑' : '↓'}
        </span>
      )}
    </div>
  );
}

/*
 * One foreman on one day: the green ribbon (name, View Daily Report), then a timeline of
 * contact, per card Diary / Time Card / Cost Codes, then Photos & Docs and Safety.
 */
export default function DigestEntry({ group, date, day, extras, ccOptions, isOffice, showJob, onEditDiary, onPdf }) {
  // A raw database role (postgres, service_role …) reads "System", never the role name.
  const nameOf = (who) => changedByName(who, extras.names);
  const contact = contactInfo(extras.contacts[lower(group.foreman_email)], isRealEmail);
  const safety = foremanSafety(group, date, extras, nameOf);
  const photos = group.cards.flatMap((c) => extras.photos[c.id] || []);
  const docCount = photos.length + safety.forms.length;
  const [big, setBig] = useState(null);
  const hasSafety = safety.inspections.length || safety.meetings.length || safety.uninspected.length;

  function formPdf(f) {
    const r = formReport({ form: f, template: extras.templates[f.template_id], job: `${group.job_number} ${group.job_name || ''}`.trim(), location: null, names: extras.names });
    onPdf?.(showPdf(inspectionPdf([r]), `RecordedInspectionReport_${f.id}.pdf`));
  }

  return (
    <div className="dg-fm" data-foreman={group.foreman_name}>
      <div className="dg-ribbon-row">
        <span className="dg-ribbon">{showJob && <>JOB {group.job_number}: {group.job_name} · </>}{group.foreman_name}</span>
        <Link className="dg-viewdr" to={dailyReportLink(group.job_number, date, group.foreman_name)}>View Daily Report</Link>
      </div>
      <div className="dg-tl">
        {contact && <ContactBar info={contact} />}
        {group.cards.map((card) => {
          const full = { ...card, ...(extras.full[card.id] || {}) };
          const text = extras.full[card.id] ? full.diary : card.diary;
          const d = parseDiary(text);
          const changed = diaryChangedBy(full, extras.audit, nameOf);
          const line = timeCardLine(full, nameOf);
          const codes = (day?.prod || []).filter((p) => p.card_id === card.id
            && (p.quantity != null || Number(p.labor_hours) > 0 || Number(p.equipment_hours) > 0));
          const canEdit = isOffice || card.status !== 'sent_to_payroll';
          return (
            <Fragment key={card.id}>
              {(d.conditions || d.notes || d.tags.length > 0) && (
                <DigestSection type="diary" icon="book" title="Diary"
                  extra={lastChangedText(changed.who, changed.at ? stamp(changed.at) : '')}>
                  <div className="dg-diary-body">
                    <div className="dg-diary-text">
                      {d.conditions && <p className="dg-conditions">{d.conditions}</p>}
                      {d.notes && <p className="dg-diary">{d.notes}</p>}
                    </div>
                    {d.tags.length > 0 && (
                      <ul className="dg-tags">
                        {d.tags.map((t) => {
                          const desc = extras.tags?.[lower(t)];
                          return <li key={t}><Icon name="tag" size={12} /><b>{t}{desc ? `: ${desc}` : ''}</b></li>;
                        })}
                      </ul>
                    )}
                  </div>
                  {canEdit && <button type="button" className="dg-edit" onClick={() => onEditDiary?.(full)}><Icon name="pencil" size={10} /> EDIT</button>}
                </DigestSection>
              )}
              <DigestBar icon="timecard" className="dg-tcbar">
                <span className="dg-sec-title">Time Card: Shift {card.shift || 1}</span>
                <span className={`dg-tc-status st-${line.kind}`}><Icon name={line.icon} size={12} />{line.text}</span>
                <Link className="dg-view" to={`/card/${card.id}`}>View</Link>
              </DigestBar>
              {codes.map((p) => {
                const rows = metricRows(ccOptions, {
                  prod: p, budget: extras.budgets[p.cost_code_id] || null,
                  costs: extras.costs.filter((c) => c.card_cost_code_id === p.id),
                  mats: (day.mats || []).filter((m) => m.card_id === card.id && m.cost_code === p.code),
                  subs: (day.subs || []).filter((s) => s.card_id === card.id && s.cost_code === p.code),
                }, { showCost: isOffice });
                return (
                  <DigestSection key={p.id || p.code} type="costcode" icon="dollar" title={`Cost Code ${p.code}: ${p.description || ''}`.trim()}>
                    <div className="dg-cc">
                      {rows.length > 0 && <div className="dg-metrics">{rows.map((r) => <Metric key={r.key} row={r} />)}</div>}
                      <div className="dg-cc-notes">
                        {p.internal_note && <p>{p.internal_note}</p>}
                        {p.inspector_note && <p><b>INSPECTOR NOTE:</b> {p.inspector_note}</p>}
                      </div>
                    </div>
                  </DigestSection>
                );
              })}
            </Fragment>
          );
        })}
        {docCount > 0 && (
          <DigestSection type="photos" icon="camera" title={`Photos & Docs (${docCount})`}>
            <div className="dg-files">
              {photos.map((p) => (
                <button key={p.id || p.url} type="button" className="dg-thumb" onClick={() => setBig(p)} title={p.caption || 'Open photo'}>
                  <img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" />
                </button>
              ))}
              {safety.forms.map((f) => (
                <button key={f.id} type="button" className="dg-pdf" onClick={() => formPdf(f)} title="Download the inspection PDF">
                  <span className="dg-pdf-icon">PDF</span><span>RecordedInspectionReport_{f.id}.pdf</span>
                </button>
              ))}
            </div>
            {big && (
              <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setBig(null)}>
                <div className="modal wide" role="dialog" aria-label="Photo">
                  <div className="modal-head"><h2>{big.caption || 'Photo'}</h2><button className="btn ghost small" onClick={() => setBig(null)} aria-label="Close">✕</button></div>
                  <div className="modal-body"><img src={big.url} alt={big.caption || 'Job photo'} className="photo-big" /></div>
                </div>
              </div>
            )}
          </DigestSection>
        )}
        {hasSafety ? (
          <DigestSection type="safety" icon="cone" title="Safety">
            {safety.inspections.length > 0 && (
              <>
                <h4 className="dg-sub">Inspections</h4>
                <table className="dg-table">
                  <thead><tr><th>Type</th><th>Name</th><th>Inspector</th><th aria-label="Passed"><Icon name="thumbup" size={12} className="dg-up" /></th><th aria-label="Failed"><Icon name="thumbdown" size={12} className="dg-down" /></th></tr></thead>
                  <tbody>{safety.inspections.map((r) => (
                    <tr key={r.id}><td>{r.type}</td><td><Link to={r.to}>{r.name}</Link></td><td>{r.inspector}</td><td>{r.up}</td><td>{r.down}</td></tr>
                  ))}</tbody>
                </table>
              </>
            )}
            {safety.meetings.length > 0 && (
              <>
                <h4 className="dg-sub">Meetings</h4>
                <table className="dg-table">
                  <thead><tr><th>Topic</th><th>Leader</th><th>Attendance</th></tr></thead>
                  <tbody>{safety.meetings.map((m) => (
                    <tr key={m.id}><td><Link to={`/safety/meetings/${m.id}`}>{m.topic}</Link></td><td>{m.leader || nameOf(m.created_by)}</td>
                      <td><span className="dg-attend">{attendanceText(m.attendance)}</span></td></tr>
                  ))}</tbody>
                </table>
              </>
            )}
            {safety.uninspected.length > 0 && (
              <div className="dg-uninspected">
                <b>Time Card Equipment Without An Inspection</b>
                {safety.uninspected.map((u) => <div key={u.equipment_id}>{u.text}</div>)}
              </div>
            )}
          </DigestSection>
        ) : (
          <DigestBar icon="cone" className="dg-nosafety"><span>No Safety data available</span></DigestBar>
        )}
      </div>
    </div>
  );
}
