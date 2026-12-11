import { useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { today as todayFn, niceDate } from '../../lib/dates.js';
import { callFn, fileSize } from '../../lib/files.js';
import { STATUS_TEXT } from '../../lib/status.js';
import { seesManagerRow } from '../../lib/fieldApp.js';
import {
  PC_SECTIONS, pcSection, pcTemplates, pcReady, pcTemplateRows, pcItems, pcStatus, pcClosed, pcRow, pcNewRow, pcMissing, pcFilter,
} from '../../lib/projectControls.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import { coTotals, money } from '../ChangeOrders.jsx';
import { AddDocs } from '../Files.jsx';
import { markLeftField } from './WorkPlan.jsx';
import { NoJob } from './FieldCommon.jsx';

export const RAIL_KEY = 'taccon.field.pcRail';
const CHIPS = [['open', 'Open'], ['all', 'All'], ['closed', 'Closed']];
const soft = (q) => Promise.resolve(q).then((r) => (r?.error ? [] : r?.data || []), () => []);
const readRail = () => { try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; } };
const CO_OPEN = ['draft', 'pending', 'submitted', 'open', 'pricing'];

/*
 * Project Controls (HeavyJob iPad): a sidebar (collapsible to an icon rail) with Issues,
 * Potential Change Orders, RFIs, Submittals and Dig Permits; the section's list on the right
 * with + Add, Search and Open / All / Closed. Issues, RFIs and Dig Permits are safety_form rows
 * on three office-made templates (FB-PC); change orders and submittals read what exists.
 */
export default function FieldProjectControls() {
  const f = useField();
  const { section: key = 'issues' } = useParams();
  const section = pcSection(key);
  const { isOffice, profile } = useSession();
  const me = useMyCapabilities();
  const [rail, setRail] = useState(readRail);
  const [tick, setTick] = useState(0);
  const [templates, setTemplates] = useState(null);
  const [forms, setForms] = useState(null);
  const [cos, setCos] = useState(null);
  const [docs, setDocs] = useState(null);
  const [q, setQ] = useState('');
  const [chip, setChip] = useState('open');
  const [sheet, setSheet] = useState(null);
  const [err, setErr] = useState('');
  const jobNo = f.job?.job_number || '';
  const canEdit = isOffice || me.isSafety;

  const toggleRail = () => setRail((r) => { try { localStorage.setItem(RAIL_KEY, r ? '0' : '1'); } catch { /* private mode */ } return !r; });

  useEffect(() => {
    let live = true;
    if (!jobNo) return undefined;
    setErr('');
    (async () => {
      const [tpl, fs] = await Promise.all([
        soft(db.from('safety_form_template').select('id,kind,name,version,fields,active').ilike('name', 'Project Controls%')),
        soft(db.from('safety_form').select('*').eq('job_number', jobNo).order('created_at', { ascending: false }).limit(2000)),
      ]);
      if (live) { setTemplates(tpl); setForms(fs.filter((r) => r.answers?._pc)); }
    })().catch((e) => live && setErr(friendly(e)));
    return () => { live = false; };
  }, [jobNo, tick, f.refreshKey]);

  useEffect(() => {
    let live = true;
    if (!jobNo || section.key !== 'pcos') return undefined;
    (async () => {
      const rows = await soft(db.from('change_order').select('id,job_number,co_number,title,status,tm_sheet_id,created_at').eq('job_number', jobNo).order('co_number'));
      if (!isOffice) { if (live) setCos(rows); return; }
      const ids = rows.map((c) => c.id);
      const [lines, sheets] = await Promise.all([
        ids.length ? soft(db.from('v_co_lines').select('change_order_id,line_type,amount,price_missing').in('change_order_id', ids).limit(20000)) : [],
        soft(db.from('tm_rate_sheet').select('*')),
      ]);
      const sheetOf = (c) => sheets.find((s) => s.id === c.tm_sheet_id) || sheets.find((s) => s.is_default) || null;
      if (live) setCos(rows.map((c) => ({ ...c, total: coTotals(lines.filter((l) => l.change_order_id === c.id), sheetOf(c)).total })));
    })();
    return () => { live = false; };
  }, [jobNo, section.key, isOffice, tick, f.refreshKey]);

  useEffect(() => {
    let live = true;
    if (!jobNo || !['submittals', 'dig-permits'].includes(section.key)) return undefined;
    setDocs(null);
    callFn('docs', 'GET', `?job_number=${encodeURIComponent(jobNo)}`)
      .then((r) => live && setDocs(Array.isArray(r?.docs) ? r.docs : []), () => live && setDocs([]));
    return () => { live = false; };
  }, [jobNo, section.key, tick]);

  const tpl = useMemo(() => pcTemplates(templates || []), [templates]);

  if (!jobNo) return <NoJob title="Project Controls" />;
  if (!me.loading && !seesManagerRow({ isOffice, caps: me.caps })) {
    return (
      <div className="fa-page">
        <FieldPageHeader title="Project Controls" />
        <div className="fa-body fa-bridge"><p>Project Controls is for the office, project managers and superintendents.</p></div>
      </div>
    );
  }

  async function setup() {
    setErr('');
    try { must(await db.from('safety_form_template').insert(pcTemplateRows(tpl))); f.notify('Project Controls is set up'); setTick((n) => n + 1); } catch (e) { setErr(friendly(e)); }
  }

  const ready = templates !== null && pcReady(tpl);
  const kind = section.kind;
  let rows = [];
  let body = null;
  if (kind) {
    const items = pcItems(forms || [], kind, jobNo);
    rows = pcFilter(items, { q, chip, text: (r) => `${JSON.stringify(r.answers)} ${pcRow(r).title}` });
    const permits = kind === 'dig_permit' ? (docs || []).filter((d) => d.category === 'Permits') : [];
    body = templates === null ? <p className="fa-muted">Loading…</p> : !ready ? (
      <div className="fa-pc-empty">
        <Icon name={section.icon} size={48} />
        {isOffice
          ? <><p>Project Controls keeps Issues, RFIs and Dig Permits for each job.</p><button type="button" className="fa-btn primary" onClick={setup}>Set up Project Controls</button></>
          : <p>Ask the office to set up Project Controls.</p>}
      </div>
    ) : (
      <>
        {rows.length === 0 ? <div className="fa-pc-empty"><Icon name={section.icon} size={48} /><p>No {section.label}</p></div> : (
          <ul className="fa-group fa-pc-list" aria-label={section.label}>
            {rows.map((r) => {
              const x = pcRow(r);
              return (
                <li key={r.id}>
                  <button type="button" className="fa-pc-row" onClick={() => setSheet({ mode: 'view', item: r })}>
                    <span className="fa-pc-main"><b>{x.title}</b>{x.number && <span className="fa-muted"> · {x.number}</span>}</span>
                    <span className={`fa-chip${pcClosed(r) ? '' : ' on'}`}>{pcStatus(r)}</span>
                    <span className="fa-muted">{x.due ? `Due ${niceDate(x.due)}` : ''}</span>
                    <span className="fa-muted">{x.who}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {kind === 'dig_permit' && permits.length > 0 && (
          <section aria-label="Permit documents">
            <h3 className="fa-master-label">PERMIT DOCUMENTS</h3>
            <DocList docs={permits} />
          </section>
        )}
      </>
    );
  } else if (section.key === 'pcos') {
    rows = pcFilter(cos || [], { q, chip, text: (c) => `${c.co_number} ${c.title} ${c.status}`, closed: (c) => !CO_OPEN.includes(String(c.status || '').toLowerCase()) });
    body = cos === null ? <p className="fa-muted">Loading…</p> : rows.length === 0 ? <div className="fa-pc-empty"><Icon name="dollar" size={48} /><p>No Potential Change Orders</p></div> : (
      <ul className="fa-group fa-pc-list" aria-label={section.label}>
        {rows.map((c) => (
          <li key={c.id}>
            <PcoRow co={c} isOffice={isOffice} onOpen={() => setSheet({ mode: 'pco', item: c })} />
          </li>
        ))}
      </ul>
    );
  } else {
    const subs = (docs || []).filter((d) => d.category === 'Submittals');
    rows = pcFilter(subs, { q, chip: 'all', text: (d) => `${d.name} ${d.note || ''}` });
    body = docs === null ? <p className="fa-muted">Loading…</p> : rows.length === 0 ? <div className="fa-pc-empty"><Icon name="file" size={48} /><p>No Submittals</p></div> : <DocList docs={rows} />;
  }

  const addLabel = kind ? `Add ${section.one}` : section.key === 'submittals' ? 'Add Submittal' : null;
  const showAdd = kind ? ready : section.key === 'submittals' && isOffice;

  return (
    <div className="fa-page fa-pc">
      <FieldPageHeader title="Project Controls" onToggleMaster={toggleRail} toggleLabel={rail ? 'Expand sidebar' : 'Collapse sidebar'} actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((n) => n + 1); f.refresh(); } }]} />
      <div className={`fa-pc-split${rail ? ' is-rail' : ''}`}>
        <nav className="fa-pc-side" aria-label="Project Controls sections">
          {!rail && (
            <div className="fa-pc-job">
              <h2>Project Controls</h2>
              <b>{String(f.job?.job_name || '').toUpperCase()}</b>
              <span className="fa-muted">{jobNo}</span>
            </div>
          )}
          <ul>
            {PC_SECTIONS.map((s) => (
              <li key={s.key} className={s.key === 'dig-permits' ? 'fa-pc-gap' : ''}>
                <NavLink to={`/field/project-controls/${s.key}`} className={({ isActive }) => `fa-pc-link${isActive || (s.key === 'issues' && key === 'issues') ? ' on' : ''}`}
                  aria-label={s.label} title={s.label}>
                  <Icon name={s.icon} size={20} />{!rail && <span>{s.label}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <section className="fa-pc-main-pane" aria-label={section.label}>
          <div className="fa-pc-head">
            <h2><Icon name={section.icon} size={20} /> {section.label}</h2>
            {showAdd && addLabel && (
              <button type="button" className="fa-btn primary" onClick={() => setSheet({ mode: kind ? 'add' : 'doc' })}><Icon name="plus" size={16} />{addLabel}</button>
            )}
          </div>
          <input type="search" className="fa-search" placeholder="Search" aria-label={`Search ${section.label}`} value={q} onChange={(e) => setQ(e.target.value)} />
          {section.key !== 'submittals' && (
            <div className="fa-chips" role="group" aria-label="Show">
              {CHIPS.map(([k, l]) => <button key={k} type="button" className={`fa-chip${chip === k ? ' on' : ''}`} aria-pressed={chip === k} onClick={() => setChip(k)}>{l}</button>)}
            </div>
          )}
          <ErrorNote error={err} />
          {body}
        </section>
      </div>
      {sheet?.mode === 'add' && <ItemSheet kind={kind} template={tpl[kind]} job={jobNo} email={profile?.email} title={`Add ${section.one}`} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); f.notify(`${section.one} added`); setTick((n) => n + 1); }} />}
      {sheet?.mode === 'view' && <ItemSheet kind={kind} template={tpl[kind]} job={jobNo} item={sheet.item} canEdit={canEdit} title={section.one} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); f.notify('Saved'); setTick((n) => n + 1); }} />}
      {sheet?.mode === 'pco' && <PcoSheet co={sheet.item} isOffice={isOffice} onClose={() => setSheet(null)} />}
      {sheet?.mode === 'doc' && <AddDocs job={f.job} category="Submittals" onClose={() => setSheet(null)} onDone={() => { setSheet(null); setTick((n) => n + 1); }} />}
    </div>
  );
}

function DocList({ docs }) {
  return (
    <ul className="fa-group fa-pc-list" aria-label="Documents">
      {docs.map((d) => (
        <li key={d.id}>
          <a className="fa-pc-row" href={d.url} target="_blank" rel="noreferrer">
            <span className="fa-pc-main"><Icon name="file" size={16} /> <b>{d.name}</b></span>
            <span className="fa-muted">{d.created_at ? niceDate(String(d.created_at).slice(0, 10)) : ''}</span>
            <span className="fa-muted">{fileSize(d.size_bytes)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

// One change order: number, title, status; the total only for the office (dollar rule).
function PcoRow({ co, isOffice, onOpen }) {
  const nav = useNavigate();
  const open = () => { if (isOffice) { markLeftField(); nav(`/change-orders/${co.id}`); } else onOpen(); };
  return (
    <button type="button" className="fa-pc-row" onClick={open}>
      <span className="fa-pc-main"><b>{co.co_number ? `CO ${co.co_number}` : 'CO'}</b> <span>{co.title}</span></span>
      <span className="fa-chip">{STATUS_TEXT[co.status] || co.status}</span>
      {isOffice && co.total != null && <span className="fa-pc-total">{money(co.total)}</span>}
    </button>
  );
}

function PcoSheet({ co, onClose }) {
  return (
    <FieldSheet title={co.co_number ? `Change Order ${co.co_number}` : 'Change Order'} onClose={onClose}>
      <div className="fa-group">
        <div className="fa-group-row"><span>Title</span><b>{co.title}</b></div>
        <div className="fa-group-row"><span>Status</span><b>{STATUS_TEXT[co.status] || co.status}</b></div>
        {co.created_at && <div className="fa-group-row"><span>Created</span><b>{niceDate(String(co.created_at).slice(0, 10))}</b></div>}
      </div>
      <p className="fa-muted">Amounts are kept by the office.</p>
    </FieldSheet>
  );
}

/*
 * Add or view an Issue / RFI / Dig Permit: the template's fields. New items save for anyone;
 * after that only the office (or safety) can change them.
 */
function ItemSheet({ kind, template, job, item = null, canEdit = true, email, title, onClose, onSaved }) {
  const [answers, setAnswers] = useState(() => ({ ...(item?.answers || {}) }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const editable = !item || canEdit;
  const set = (k, v) => setAnswers((a) => ({ ...a, [k]: v }));
  async function save() {
    const missing = pcMissing(template, answers);
    if (missing.length) { setErr(`Fill in ${missing.join(', ')}.`); return; }
    setBusy(true); setErr('');
    try {
      if (item) must(await db.from('safety_form').update({ answers: { ...answers, _pc: kind } }).eq('id', item.id));
      else must(await db.from('safety_form').insert(pcNewRow(kind, template, job, answers, { date: todayFn(), email })));
      onSaved();
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }
  return (
    <FieldSheet title={title} onClose={onClose} actions={editable ? <button type="button" className="fa-link" disabled={busy} onClick={save}>Save</button> : null}>
      <div className="fa-group">
        {(template?.fields || []).map((x) => (
          <label key={x.key} className="fa-group-col">
            <span>{x.label}{x.required ? ' *' : ''}</span>
            {!editable ? <b>{answers[x.key] || '—'}</b>
              : x.type === 'choice' ? (
                <select value={answers[x.key] || ''} onChange={(e) => set(x.key, e.target.value)}>
                  <option value="">Pick…</option>
                  {(x.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : x.type === 'date' ? <input type="date" value={answers[x.key] || ''} onChange={(e) => set(x.key, e.target.value)} />
                : ['description', 'question', 'answer', 'locations'].includes(x.key)
                  ? <textarea rows={3} value={answers[x.key] || ''} onChange={(e) => set(x.key, e.target.value)} />
                  : <input value={answers[x.key] || ''} onChange={(e) => set(x.key, e.target.value)} />}
          </label>
        ))}
      </div>
      {item && !editable && <p className="fa-muted">The office can change this after it is sent.</p>}
      <ErrorNote error={err} />
    </FieldSheet>
  );
}
