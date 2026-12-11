import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceTime, longDateTime } from '../../lib/dates.js';
import { describe, changes } from '../../lib/audit.js';
import { toCsv, download } from '../../lib/csv.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { actorName, isRealEmail } from '../../lib/people.js';
import { cardTimeline } from '../../lib/timecards.js';
import HistoryTab from './HistoryTab.jsx';

/*
 * HeavyJob's section: a plain bold heading on the page background, then a white box.
 * `actions` sit at the right of the heading line. With `collapsible`, the body is only
 * mounted once opened: a closed section is a short white box with a centered
 * "▾ Click to load" (and an optional gray `summary` line).
 * `icon` is accepted for older callers and not drawn.
 */
export function Section({ title, collapsible = false, defaultOpen = true, actions, badge, summary, children, className = '' }) {
  const [open, setOpen] = useState(collapsible ? defaultOpen : true);
  const closed = collapsible && !open;
  return (
    <section className={`tc-sec ${className}${closed ? ' closed' : ''}`} aria-label={title}>
      <div className="tc-sec-head">
        <h2 className="tc-sec-title">{title}</h2>
        {badge && <span className="tc-sec-badge">{badge}</span>}
        {actions && <span className="tc-sec-actions">{actions}</span>}
        {collapsible && open && (
          <button type="button" className="hj-link-btn tc-sec-hide" aria-expanded="true" onClick={() => setOpen(false)}>▴ Hide</button>
        )}
      </div>
      {closed ? (
        <div className="tc-panel tc-panel-closed">
          <button type="button" className="tc-bar-load" aria-expanded="false" onClick={() => setOpen(true)}>▾ Click to load</button>
          {summary && <span className="tc-sec-summary">{summary}</span>}
        </div>
      ) : <div className="tc-panel"><div className="tc-panel-body">{children}</div></div>}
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
            <span className="tc-tl-text"><b>{e.verb || e.text}</b>{e.who && <small className="tc-tl-by"> by {e.who}</small>}{e.note && <span className="tc-tl-note">: {e.note}</span>}</span>
            <span className="tc-tl-time">{longDateTime(e.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ActivitySection({ full, names = {}, isOffice = false }) {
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
      actions={<button type="button" className="hj-link-btn" onClick={downloadHistory}>Download Revision History</button>}
    >
      <Timeline card={full.card} names={names} />
      <ErrorNote error={err} />
      {/* The raw change log is an office tool; foremen see the timeline only. */}
      {isOffice && (
        <button type="button" className="hj-link-btn tc-all-changes" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          <Icon name={showAll ? 'down' : 'right'} size={11} />{showAll ? 'Hide all changes' : 'Show all changes'}
        </button>
      )}
      {isOffice && showAll && <HistoryTab full={full} />}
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

// HeavyJob's Contact box: dark people avatar, the name in caps, then Mobile, Phone and
// E-mail rows. An empty row shows a gray em dash (never a bracketed placeholder); only a real
// address becomes a mailto: link.
export const EMPTY = '—';
export function ContactCard({ card }) {
  const emp = useLoad(() => findForemanEmployee(card), [card.id]);
  const e = emp.data;
  const phones = e?.phone ? String(e.phone).split(/[;,/]+/).map((x) => x.trim()).filter(Boolean) : [];
  // Setup → Employees has one phone column: the first number is the mobile, any second the phone.
  const mobile = e?.mobile_phone || phones[0] || '';
  const phone = e?.mobile_phone ? phones[0] || '' : phones[1] || phones[0] || '';
  const email = [e?.email, card.foreman_email].find((x) => isRealEmail(x)) || '';
  const tel = (p) => <a href={`tel:${p.replace(/[^\d+]/g, '')}`}>{p}</a>;
  return (
    <Section title="Contact" icon="phone">
      <div className="tc-contact">
        <span className="tc-foreman-avatar tc-contact-avatar" aria-hidden="true"><Icon name="people" size={34} /></span>
        <div className="tc-contact-lines">
          <div className="tc-contact-name">{String(card.foreman_name || '').toUpperCase()}</div>
          {emp.loading ? <Spinner inline /> : (<>
            <div className="tc-contact-row"><Icon name="mobile" size={14} />{mobile ? tel(mobile) : <span className="tc-ph" aria-label="No mobile phone">{EMPTY}</span>}</div>
            <div className="tc-contact-row"><Icon name="phone" size={14} />{phone ? tel(phone) : <span className="tc-ph" aria-label="No phone">{EMPTY}</span>}</div>
            <div className="tc-contact-row"><Icon name="mail" size={14} />{email ? <a href={`mailto:${email}`}>{email}</a> : <span className="tc-ph" aria-label="No e-mail">{EMPTY}</span>}</div>
          </>)}
        </div>
      </div>
    </Section>
  );
}
