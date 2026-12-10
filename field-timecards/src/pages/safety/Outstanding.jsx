import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { today as todayFn } from '../../lib/dates.js';
import { useLoad, ErrorNote, Modal } from '../../components/ui.jsx';
import DataGrid, { filterRows, cellValue } from '../../components/hj/DataGrid.jsx';
import FilterPanel, { presetRange } from '../../components/hj/FilterPanel.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { PickLink } from '../../components/hj/HistoryFilters.jsx';
import { toCsv, download } from '../../lib/csv.js';
import { empName } from '../../lib/safety.js';
import {
  outstandingItems, filterOutstanding, isOverdue, applyFollowup, followupChanges, knownAssignees,
  FOLLOWUP_STATUSES, DEFAULT_THRESHOLD, shortDate, shortTime,
} from '../../lib/safetyData.js';
import { SafetyPage, useEmployees, useRecorders, useJobs } from './common.jsx';
import { loadPreTrips } from './Inspections.jsx';

export const OUTSTANDING_PRESETS = [
  ['all', 'All'], ['last7', 'Last 7 days'], ['last30', 'Last 30 days'], ['last60', 'Last 60 days'],
  ['last90', 'Last 90 days'], ['thisYear', 'This Year'], ['custom', 'Custom'],
];
export const OUTSTANDING_DEFAULTS = {
  range: { preset: 'all', from: '', to: '' }, threshold: DEFAULT_THRESHOLD, jobs: [], recorders: [], assignees: [], order: ['inspections'],
};
const EQUIPMENT_TIP = 'Follow up on equipment defects in Repair Requests';

// Everything Outstanding Items needs, in one load.
export async function loadOutstanding() {
  const forms = must(await db.from('safety_form').select('*').in('status', ['submitted', 'locked']).order('submitted_at', { ascending: false }).limit(5000));
  const templates = must(await db.from('safety_form_template').select('id,name,fields'));
  const { trips, equipment } = await loadPreTrips('', '');
  const repIds = [...new Set(trips.map((p) => p.repair_request_id).filter(Boolean))];
  const rep = repIds.length ? await db.from('equipment_repair_request').select('id,status').in('id', repIds) : { data: [] };
  return { forms, templates, preTrips: trips.filter((p) => p.defects_found || Object.values(p.items || {}).some((v) => ['defect', 'fail'].includes(String(v).toLowerCase()))), equipment, repairs: rep.data || [] };
}

function Trunc({ text, className = '' }) {
  return <span className={`sf-trunc ${className}`.trim()} title={text}>{text}</span>;
}

// /safety/outstanding
export default function Outstanding({ me }) {
  const today = todayFn();
  const data = useLoad(loadOutstanding, []);
  const rec = useRecorders();
  const emps = useEmployees();
  const [filters, setFilters] = useState(OUTSTANDING_DEFAULTS);
  const [tab, setTab] = useState('all');
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [hidden, setHidden] = useState(() => new Set());
  const [chooser, setChooser] = useState(false);
  const [editing, setEditing] = useState(null);
  const canEdit = me.isOffice || me.isSafety;
  const jobNums = (data.data?.forms || []).map((f) => f.job_number).concat((data.data?.preTrips || []).map((p) => p.job_number));
  const jobs = useJobs(jobNums);

  const all = useMemo(() => (data.data ? outstandingItems({ ...data.data, jobs: jobs.names, names: rec.names, today }) : []),
    [data.data, jobs.names, rec.names, today]);
  const filtered = filterOutstanding(all, filters);

  const statusCell = (r) => (canEdit && r.editable
    ? <button type="button" className="sf-linkish" onClick={() => setEditing([r])}>{r.status}</button>
    : <span className="sf-linktext" title={r.editable ? undefined : EQUIPMENT_TIP}>{r.status}</span>);
  const columns = [
    { key: 'date', label: 'Date', get: (r) => r.date, render: (r) => <span className="sf-dt">{shortDate(r.date)}<small>{shortTime(r.date)}</small></span>, csv: (r) => `${shortDate(r.date)} ${shortTime(r.date)}`.trim() },
    { key: 'job', label: 'Job', render: (r) => <Trunc text={r.job} /> },
    { key: 'form', label: 'Form', render: (r) => <Trunc text={r.form} /> },
    { key: 'type', label: 'Type' },
    { key: 'item', label: 'Inspection Item', render: (r) => <Trunc text={r.item} className="wide" /> },
    { key: 'view', label: 'Inspection', sortable: false, get: () => '', csv: (r) => r.view, render: (r) => <Link to={r.view} className="sf-view"><Icon name="search" size={11} /> View</Link> },
    { key: 'recorder', label: 'Recorder' },
    { key: 'status', label: 'Status', render: statusCell },
    { key: 'assignee', label: 'Assignee', get: (r) => r.assignee || 'Unassigned', render: (r) => (r.assignee ? <Trunc text={r.assignee} className="sf-link-color" /> : <span className="muted">Unassigned</span>) },
    { key: 'days', label: 'Days Outstanding', num: true, render: (r) => <span className={isOverdue(r.days, filters.threshold) ? 'sf-red' : ''}>{r.days}</span> },
    { key: 'since', label: 'Since Last Update', num: true },
  ];
  const visibleCols = columns.filter((c) => !hidden.has(c.key));
  const rows = filterRows(filtered, visibleCols, {}, search);
  const picked = rows.filter((r) => selected.includes(r.id));
  const blocked = picked.some((r) => !r.editable);

  function exportCsv() {
    download('outstanding_items.csv', toCsv(rows, visibleCols.map((c) => ({ label: c.label, get: (r) => (c.csv ? c.csv(r) : cellValue(c, r)) }))));
  }
  const sections = {
    inspections: (
      <section key="inspections" className="sf-section-card" aria-label="Inspections">
        <button type="button" className="sf-section-head" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
          <Icon name={collapsed ? 'right' : 'down'} size={12} /> <b>Inspections</b>
          <span className="sf-red sf-count" aria-label={`${rows.length} outstanding`}><Icon name="alert" size={13} /> {rows.length}</span>
        </button>
        {!collapsed && (
          <div className="sf-section-body">
            <div className="sf-out-tools">
              {canEdit && (
                <button type="button" className="btn hj-btn outline" disabled={!picked.length || blocked} title={blocked ? EQUIPMENT_TIP : undefined}
                  onClick={() => setEditing(picked)}><Icon name="pencil" size={12} /> Edit</button>
              )}
              <button type="button" className="btn hj-btn outline" onClick={exportCsv}><Icon name="file" size={12} /> Export</button>
              <span className="hj-grow" />
              <input type="search" className="sf-out-search" placeholder="Search..." aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
              <ColumnChooser columns={columns} hidden={hidden} setHidden={setHidden} open={chooser} setOpen={setChooser} />
            </div>
            <div className="sf-out-box">
              <DataGrid
                className="sf-out-grid" columns={columns} rows={rows} rowKey="id" loading={data.loading} hideToolbar filterRow={false}
                hiddenKeys={hidden} onHiddenKeys={setHidden} selectable selected={selected} onSelect={setSelected}
                initialSort={{ key: 'date', dir: 'desc' }} groupBy={tab === 'item' ? 'item' : undefined}
                emptyText="No outstanding items" keepTest
              />
            </div>
            <div className="sf-out-foot">Showing {rows.length} entries</div>
            {blocked && <p className="small muted">{EQUIPMENT_TIP}: <Link to="/requests/repairs">Repair Requests</Link>.</p>}
          </div>
        )}
      </section>
    ),
  };

  const assigneeOpts = [
    ...(emps.data || []).map((e) => [empName(e), empName(e)]),
    ...knownAssignees(all).filter((n) => !(emps.data || []).some((e) => empName(e) === n)).map((n) => [n, n]),
  ];
  const drawer = [
    { key: 'range', label: 'Date', icon: 'calendar', type: 'custom', render: (d, set) => <RangeField value={d.range} onChange={(v) => set('range', v)} today={today} /> },
    {
      key: 'threshold', label: 'Days Outstanding Threshold', icon: 'alert', type: 'custom', render: (d, set) => (
        <label className="sf-inline-num">Days Outstanding Threshold:
          <input type="number" min={0} aria-label="Days Outstanding Threshold" value={d.threshold}
            onChange={(e) => set('threshold', e.target.value === '' ? '' : Number(e.target.value))} />
        </label>
      ),
    },
    {
      key: 'people', label: 'Jobs/Recorders', icon: 'user', type: 'custom', render: (d, set) => (
        <div className="sf-drawer-picks">
          <PickLink label="Jobs" options={jobs.options} value={d.jobs} onChange={(v) => set('jobs', v)} />
          <PickLink label="Recorders" options={rec.options} value={d.recorders} onChange={(v) => set('recorders', v)} />
          <PickLink label="Assignees" options={assigneeOpts} value={d.assignees} onChange={(v) => set('assignees', v)} />
        </div>
      ),
    },
    { key: 'order', label: 'Order', icon: 'menu', type: 'custom', render: (d, set) => <OrderList value={d.order} onChange={(v) => set('order', v)} /> },
  ];

  return (
    <SafetyPage title="Outstanding Items" className={open ? 'sf-drawer-open' : ''}>
      <ErrorNote error={data.error} />
      {filters.order.map((k) => sections[k])}
      <FilterPanel
        title="Filters" header live tabs={[['all', 'All Items'], ['item', 'By Item']]} tab={tab} onTab={setTab}
        sections={drawer} value={filters} onApply={setFilters} open={open} onOpenChange={setOpen}
        onClear={() => { setFilters(OUTSTANDING_DEFAULTS); return OUTSTANDING_DEFAULTS; }}
      />
      {editing && (
        <EditInspections rows={editing} employees={emps.data || []} me={me} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setSelected([]); data.reload(); }} />
      )}
    </SafetyPage>
  );
}

function ColumnChooser({ columns, hidden, setHidden, open, setOpen }) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, setOpen]);
  return (
    <div className="hj-chooser" ref={ref}>
      <button type="button" className="btn hj-btn outline sf-eye" aria-label="Show or hide columns" title="Show or hide columns" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="eye" size={13} />
      </button>
      {open && (
        <div className="hj-chooser-menu right" role="menu">
          {columns.map((c) => (
            <label key={c.key} className="hj-radio">
              <input type="checkbox" checked={!hidden.has(c.key)}
                onChange={() => setHidden((h) => { const n = new Set(h); n.has(c.key) ? n.delete(c.key) : n.add(c.key); return n; })} />{c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// Date: preset select over two stacked dates, gray unless Custom.
function RangeField({ value, onChange, today }) {
  const v = value || OUTSTANDING_DEFAULTS.range;
  const custom = v.preset === 'custom';
  return (
    <>
      <select aria-label="Date range" value={v.preset} onChange={(e) => onChange({ preset: e.target.value, ...(presetRange(e.target.value, today) || { from: v.from, to: v.to }) })}>
        {OUTSTANDING_PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <div className="sf-date-stack">
        <input type="date" aria-label="From" value={v.from || ''} disabled={!custom} onChange={(e) => onChange({ ...v, from: e.target.value })} />
        <span aria-hidden="true">-</span>
        <input type="date" aria-label="To" value={v.to || ''} disabled={!custom} onChange={(e) => onChange({ ...v, to: e.target.value })} />
      </div>
    </>
  );
}

// Order of the section cards on the page. Drag, or Alt + ↑/↓ on a focused entry.
const SECTION_LABEL = { inspections: 'Inspections' };
export function OrderList({ value = [], onChange }) {
  const [drag, setDrag] = useState(null);
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const n = [...value]; [n[i], n[j]] = [n[j], n[i]]; onChange(n);
  };
  return (
    <ol className="sf-order" aria-label="Section order">
      {value.map((k, i) => (
        <li key={k} tabIndex={0} draggable aria-label={`${SECTION_LABEL[k] || k}, position ${i + 1} of ${value.length}`}
          onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (drag != null && drag !== i) { const n = [...value]; const [x] = n.splice(drag, 1); n.splice(i, 0, x); onChange(n); } setDrag(null); }}
          onKeyDown={(e) => { if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); move(i, -1); } if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); move(i, 1); } }}>
          <Icon name="grip" size={12} /> {SECTION_LABEL[k] || k}
        </li>
      ))}
    </ol>
  );
}

// Assigned to: employees picked from the list, or any name or email typed in.
function toAssignee(text, employees) {
  const t = text.trim();
  if (!t) return null;
  const e = employees.find((x) => empName(x).toLowerCase() === t.toLowerCase());
  if (e) return { employee_id: e.id, name: empName(e) };
  if (t.includes('@')) return { name: t.split('@')[0], email: t };
  return { name: t };
}

// Edit Inspections: one change saved on every selected item.
export function EditInspections({ rows, employees, me, onClose, onSaved }) {
  const [status, setStatus] = useState('');
  const [tokens, setTokens] = useState([]);
  const [cleared, setCleared] = useState(false);
  const [typed, setTyped] = useState('');
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const change = { status: status || undefined, assignees: tokens.length ? tokens : cleared ? null : undefined, comment };
  const dirty = followupChanges(change);
  const add = (text) => {
    const a = toAssignee(text, employees);
    if (a && !tokens.some((x) => (x.name || '').toLowerCase() === a.name.toLowerCase())) setTokens([...tokens, a]);
    setTyped('');
  };

  async function save() {
    if (!dirty || busy) return;
    setBusy(true); setErr('');
    const byForm = new Map();
    for (const r of rows.filter((x) => x.editable)) byForm.set(r.formId, [...(byForm.get(r.formId) || []), r.fieldKey]);
    try {
      for (const [formId, keys] of byForm) {
        // Read the latest answers first so other answers and follow-ups are kept.
        const fresh = must(await db.from('safety_form').select('id,answers').eq('id', formId).single());
        const answers = applyFollowup(fresh?.answers || {}, keys, change, me.email);
        const { error } = await db.from('safety_form').update({ answers }).eq('id', formId);
        if (error) throw error;
      }
      onSaved();
    } catch (e) {
      setErr(friendly(e)); setBusy(false);
    }
  }

  return (
    <Modal title="Edit Inspections" onClose={onClose} className="sf-modal">
      <p className="sf-notice" role="note"><Icon name="alert" size={13} /> Changes will affect all selected Inspections</p>
      <label>Status
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="" />
          {FOLLOWUP_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <div className="sf-field">
        <span className="sf-field-label">Assigned to</span>
        <div className="sf-tokens">
          {tokens.map((t) => (
            <span key={t.name} className="sf-token">{t.name}
              <button type="button" aria-label={`Remove ${t.name}`} onClick={() => setTokens(tokens.filter((x) => x !== t))}>×</button>
            </span>
          ))}
          {cleared && !tokens.length && <span className="sf-token muted">Unassigned</span>}
          <input list="sf-emp-list" aria-label="Assigned to" placeholder="Select employee or add recipient..." value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(typed); } }}
            onBlur={() => typed.trim() && add(typed)} />
          <button type="button" className="sf-token-clear" aria-label="Clear assignee" title="Clear assignee" onClick={() => { setTokens([]); setCleared(true); }}>×</button>
          <datalist id="sf-emp-list">{employees.map((e) => <option key={e.id} value={empName(e)} />)}</datalist>
        </div>
      </div>
      <label>Follow-up Comments
        <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <div className="sf-field">
        <span className="sf-field-label">Selected Inspections</span>
        <ul className="sf-selected">
          {rows.map((r) => (
            <li key={r.id}>
              <div className="sf-selected-job">{r.job || 'No job'}</div>
              <div className="small">Current Status: {r.status} - {r.item} - Assignee: {r.assignee}</div>
            </li>
          ))}
        </ul>
      </div>
      <ErrorNote error={err} />
      <div className="sf-modal-foot">
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
        <button type="button" className="btn hj-btn run" onClick={save} disabled={!dirty || busy}><Icon name="check" size={12} /> Save</button>
      </div>
    </Modal>
  );
}
