import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceTime, longDateTime } from '../../lib/dates.js';
import { describe, changes } from '../../lib/audit.js';
import { toCsv, download } from '../../lib/csv.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { initials, actorName } from '../../lib/people.js';
import { cardTimeline } from '../../lib/timecards.js';
import HistoryTab from './HistoryTab.jsx';

/*
 * White panel with a plain bold heading (HeavyJob has no icon bars). With
 * `collapsible`, the body is only mounted after the user opens it: a closed
 * section is a white bar with a centered "▾ Click to load".
 * `icon` is accepted for older callers and not drawn.
 */
export function Section({ title, collapsible = false, defaultOpen = true, actions, badge, children, className = '' }) {
  const [open, setOpen] = useState(collapsible ? defaultOpen : true);
  return (
    <section className={`tc-panel ${className}${collapsible && !open ? ' closed' : ''}`} aria-label={title}>
      <div className="tc-bar">
        {collapsible ? (
          <button type="button" className="tc-bar-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? 'down' : 'right'} size={11} />{title}
          </button>
        ) : <h2 className="tc-bar-title">{title}</h2>}
        {badge && <span className="tc-bar-badge">{badge}</span>}
        {collapsible && !open && <button type="button" className="tc-bar-load" onClick={() => setOpen(true)}>▾ Click to load</button>}
        {actions && <span className="tc-bar-actions">{actions}</span>}
      </div>
      {open && <div className="tc-panel-body">{children}</div>}
    </section>
  );
}

const ICON_CLASS = { approved: 'st-approved', submitted: 'st-submitted', sent: 'st-sent', rejected: 'st-rejected', created: 'st-draft' };

// HeavyJob's vertical activity timeline: icon on a line, "Approved by Name", long date underneath.
export function Timeline({ card, names = {} }) {
  const ev = cardTimeline(card, names);
  if (!ev.length) return <p className="muted small">No activity yet.</p>;
  return (
    <ol className="tc-timeline">
      {ev.map((e) => (
        <li key={`${e.kind}-${e.at}`}>
          <span className={`hj-status-icon ${ICON_CLASS[e.kind] || ''}`}><Icon name={e.icon} size={13} /></span>
          <span className="tc-tl-body">
            <span className="tc-tl-text"><b>{e.text}</b>{e.note && <span className="tc-tl-note">: {e.note}</span>}</span>
            <span className="tc-tl-time">{longDateTime(e.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ActivitySection({ full, names = {} }) {
  const [showAll, setShowAll] = useState(false);
  const [err, setErr] = useState('');
  async function downloadHistory() {
    setErr('');
    try {
      const rows = must(await db.from('audit_log').select('*').eq('card_id', full.card.id).order('at', { ascending: false }).limit(5000));
      download(`revision_history_${full.card.job_number}_${full.card.work_date}.csv`, toCsv(rows, [
        { label: 'When', get: (r) => niceTime(r.at) },
        { label: 'Who', get: (r) => actorName(r.actor) },
        { label: 'What', get: (r) => describe(r) },
        { label: 'Change', get: (r) => changes(r).join('; ') },
      ]));
    } catch (e) { setErr(friendly(e)); }
  }
  return (
    <Section
      title="Activity"
      icon="refresh"
      actions={<button type="button" className="hj-link-btn" onClick={downloadHistory}><Icon name="download" size={12} />Download Revision History</button>}
    >
      <Timeline card={full.card} names={names} />
      <ErrorNote error={err} />
      <button type="button" className="hj-link-btn" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
        <Icon name={showAll ? 'down' : 'right'} size={11} />{showAll ? 'Hide every change' : 'Show every change'}
      </button>
      {showAll && <HistoryTab full={full} />}
    </Section>
  );
}

// Foreman's phone numbers from Setup → Employees, matched by email, then by name.
async function findForemanEmployee(card) {
  const cols = 'id,employee_no,first_name,last_name,phone,email';
  if (card.foreman_email) {
    const { data } = await db.from('employee').select(cols).ilike('email', card.foreman_email).limit(1);
    if (data?.length) return data[0];
  }
  const parts = String(card.foreman_name || '').replace(/,/g, ' ').trim().split(/\s+/);
  if (parts.length < 2) return null;
  const [first, last] = card.foreman_name.includes(',') ? [parts[parts.length - 1], parts[0]] : [parts[0], parts[parts.length - 1]];
  const { data } = await db.from('employee').select(cols).ilike('first_name', first).ilike('last_name', last).limit(1);
  return data?.[0] || null;
}

export function ContactCard({ card }) {
  const emp = useLoad(() => findForemanEmployee(card), [card.id]);
  const e = emp.data;
  const phones = e?.phone ? String(e.phone).split(/[;,/]+/).map((x) => x.trim()).filter(Boolean) : [];
  return (
    <Section title="Contact" icon="phone">
      <div className="tc-contact">
        <span className="hj-avatar big" aria-hidden="true">{initials(card.foreman_name)}</span>
        <div>
          <b>{card.foreman_name}</b>
          <div className="muted small">Foreman{e?.employee_no ? ` · #${e.employee_no}` : ''}</div>
          {emp.loading ? <Spinner inline /> : phones.length
            ? phones.map((p) => <div key={p}><a href={`tel:${p.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={12} /> {p}</a></div>)
            : <div className="muted small">No phone number in Setup → Employees.</div>}
          {(e?.email || card.foreman_email) && <div className="small"><a href={`mailto:${e?.email || card.foreman_email}`}>Send email</a></div>}
        </div>
      </div>
    </Section>
  );
}
