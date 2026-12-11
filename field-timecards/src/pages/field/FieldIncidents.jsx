import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { INCIDENT_TYPES, INCIDENT_STATUS } from '../../lib/safety.js';
import { namesByEmail, recorderName } from '../../lib/safetyData.js';
import { FIELD_RANGES, fieldRange } from '../../lib/fieldApp.js';
import { filterIncidents, activeFilters, incidentGroups, incidentChip, mmddyy } from '../../lib/fieldSafety.js';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import { soft } from './safetyCommon.js';

const RANGES = [['any', 'Any time'], ...FIELD_RANGES.filter(([k]) => !['custom', 'toDate'].includes(k))];
const EMPTY = { range: 'any', from: '', to: '', types: [], statuses: [] };

/*
 * Incidents (HeavyJob): the reports you can see (the database decides), grouped by job under
 * collapsible bars; each row the date, ✓ Sent / Locked / Closed, who recorded it and the start
 * of the description. Filters: date range, type and status.
 */
export default function FieldIncidents() {
  const f = useField();
  const nav = useNavigate();
  const { weekStart } = useSession();
  const [list, setList] = useState(null);
  const [names, setNames] = useState({});
  const [jobs, setJobs] = useState({});
  const [filter, setFilter] = useState(EMPTY);
  const [closed, setClosed] = useState(() => new Set());
  const [sheet, setSheet] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      const [rows, users] = await Promise.all([
        soft(db.from('safety_incident').select('*').order('occurred_at', { ascending: false }).limit(1000)),
        soft(db.from('app_user').select('email,display_name').limit(2000)),
      ]);
      const nums = [...new Set(rows.map((r) => r.job_number).filter(Boolean))];
      const js = nums.length ? await soft(db.from('v_jobs').select('job_number,job_name').in('job_number', nums)) : [];
      if (!live) return;
      setList(rows); setNames(namesByEmail(users)); setJobs(Object.fromEntries(js.map((j) => [j.job_number, j.job_name])));
    })();
    return () => { live = false; };
  }, [tick, f.refreshKey]);

  const shown = filterIncidents(list || [], filter);
  const groups = incidentGroups(shown, jobs);
  const n = activeFilters(filter);
  const allClosed = groups.length > 0 && groups.every((g) => closed.has(g.job));
  const toggle = (k) => setClosed((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  const setRange = (key) => {
    if (key === 'any') { setFilter({ ...filter, range: key, from: '', to: '' }); return; }
    const r = fieldRange(key, f.date || todayFn(), weekStart);
    setFilter({ ...filter, range: key, from: r.from, to: r.to });
  };
  const flip = (k, v) => setFilter({ ...filter, [k]: filter[k].includes(v) ? filter[k].filter((x) => x !== v) : [...filter[k], v] });

  return (
    <div className="fa-page fa-incidents">
      <FieldPageHeader title="Incidents" actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } }]} />
      <div className="fa-body">
        <div className="fa-list-tools">
          <button type="button" className="fa-link" onClick={() => nav('/field/incidents/new')}><Icon name="plus" size={16} /> Add Incident</button>
          <span className="fa-grow" />
          <button type="button" className="fa-link" onClick={() => setSheet(true)} aria-label={n ? `Filters, ${n} in use` : 'Filters'}>
            <Icon name="funnel" size={16} /> Filters{n ? <span className="fa-badge" data-testid="filter-badge">{n}</span> : null}
          </button>
          <button type="button" className="fa-link" onClick={() => setClosed(allClosed ? new Set() : new Set(groups.map((g) => g.job)))}>{allClosed ? 'Expand All' : 'Collapse All'}</button>
        </div>
        {list === null ? <p className="fa-muted">Loading…</p> : !groups.length ? <p className="fa-empty">No Incidents</p> : groups.map((g) => (
          <section key={g.job || 'none'} className="fa-inc-group" aria-label={g.label}>
            <button type="button" className="fa-group-bar" aria-expanded={!closed.has(g.job)} onClick={() => toggle(g.job)}>
              <Icon name={closed.has(g.job) ? 'right' : 'down'} size={16} /> {g.label} <span className="fa-muted">({g.items.length})</span>
            </button>
            {!closed.has(g.job) && (
              <ul className="fa-list fa-inc-list">
                {g.items.map((i) => (
                  <li key={i.id}>
                    <button type="button" className="fa-row fa-inc-row" onClick={() => nav(`/field/incidents/${i.id}`)}>
                      <span className="fa-inc-left">
                        <span><b>{mmddyy(i.occurred_at)}</b> <span className={`fa-inc-chip ${i.status}`}>{incidentChip(i.status) === 'Sent' && <Icon name="check" size={14} />} {incidentChip(i.status)}</span></span>
                        <span className="fa-muted">Recorded by: {recorderName(i.created_by, names)}</span>
                      </span>
                      <span className="fa-inc-desc">{i.description}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {sheet && (
        <FieldSheet title="Filters" onClose={() => setSheet(false)} actions={<button type="button" className="fa-link" onClick={() => setFilter(EMPTY)}>Clear</button>}>
          <h3 className="fa-master-label">DATE RANGE</h3>
          <ul className="fa-list" aria-label="Date Range">
            {RANGES.map(([k, l]) => <li key={k}><Opt on={filter.range === k} onClick={() => setRange(k)}>{l}</Opt></li>)}
          </ul>
          <h3 className="fa-master-label">TYPE</h3>
          <ul className="fa-list" aria-label="Type">
            {INCIDENT_TYPES.map(([k, l]) => <li key={k}><Opt on={filter.types.includes(k)} onClick={() => flip('types', k)}>{l}</Opt></li>)}
          </ul>
          <h3 className="fa-master-label">STATUS</h3>
          <ul className="fa-list" aria-label="Status">
            {Object.entries(INCIDENT_STATUS).map(([k, l]) => <li key={k}><Opt on={filter.statuses.includes(k)} onClick={() => flip('statuses', k)}>{l}</Opt></li>)}
          </ul>
        </FieldSheet>
      )}
    </div>
  );
}

function Opt({ on, onClick, children }) {
  return (
    <button type="button" className={`fa-row${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="fa-row-label">{children}</span>{on && <Icon name="check" size={18} />}
    </button>
  );
}
