import { useEffect, useRef, useState } from 'react';
import {
  loadTemplates, saveTemplate, deleteTemplate, renameTemplate, templateValue, defaultTemplate, setDefaultTemplate, syncTemplates,
} from '../../lib/templates.js';
import FilterPanel, { presetRange, DATE_PRESETS, RADIO_ACTIVE_TAGS_CUSTOM } from '../../components/hj/FilterPanel.jsx';
import ReportSheet from '../../components/hj/ReportSheet.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { JobPicker } from '../../components/ui.jsx';
import { useSession } from '../../lib/session.jsx';
import { loadForemen } from '../../lib/foremen.js';
import { niceDate } from '../../lib/dates.js';
import { db } from '../../lib/supabase.js';
import { parseList, toKit, jobListOf, activeJobNumbers } from '../../lib/reportCalc.js';

const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

/*
 * Starting filter value for a report page.
 * opts.preset: the Date preset ('last7', 'thisPayWeek', 'today', …); opts.value: extra fields.
 * Jobs start on Active (HeavyJob's default); reports without a Jobs section pass value.jobs 'all'.
 * ?from=, ?to= and ?job= in the URL (More Actions → Analyze Production) override the defaults.
 * ?foreman= (Daily Digest › View Daily Report) narrows to that foreman (Foremen: Custom).
 * ?code= (a cost code link in a report grid) sets Cost Codes: Custom.
 */
export function initialReportFilter(search = '', opts = {}, weekStart = 1, today) {
  const p = new URLSearchParams(search);
  const preset = opts.preset || 'last7';
  const date = { preset, ...(presetRange(preset, today, weekStart) || { from: opts.from || '', to: opts.to || '' }) };
  const from = iso(p.get('from'));
  const to = iso(p.get('to'));
  if (from || to) Object.assign(date, { preset: 'custom', from: from || date.from, to: to || date.to });
  const job = p.get('job');
  const out = {
    date, jobs: 'active', job: null, jobList: [], jobTags: [],
    foremen: 'all', foreman: '', foremenList: [], codes: 'all', codeText: '', codeTags: [], scope: 'active', ...(opts.value || {}),
  };
  if (job) Object.assign(out, { jobs: 'custom', job: { job_number: job, job_name: '' }, jobList: [{ job_number: job, job_name: '' }] });
  const code = (p.get('code') || '').trim();
  if (code) Object.assign(out, { codes: 'custom', codeText: code });
  const foreman = (p.get('foreman') || '').trim();
  if (foreman) Object.assign(out, { foremen: 'custom', foreman });
  // ?employee= (the card's Weekly Hours names) narrows a report with an Employees section.
  const person = (p.get('employee') || '').trim();
  if (person && 'who' in (opts.value || {})) Object.assign(out, { who: 'custom', whoText: person });
  return out;
}

/*
 * HeavyJob opens a report's filter panel on the first visit, so the defaults are in view.
 * firstVisitOpen: true until the report has been opened once in this browser session
 * (read only, so it is safe in a render); markPanelSeen records the visit.
 */
const seenKey = (slug) => `hj:panel-seen:${slug}`;
const session = () => (typeof sessionStorage === 'undefined' ? null : sessionStorage);
export function firstVisitOpen(slug, storage = session()) {
  if (!slug || !storage) return false;
  try { return !storage.getItem(seenKey(slug)); } catch { return false; }
}
export function markPanelSeen(slug, storage = session()) {
  if (!slug || !storage) return;
  try { storage.setItem(seenKey(slug), '1'); } catch { /* private mode */ }
}

export function useReportFilter(opts = {}) {
  const { weekStart } = useSession();
  return useState(() => initialReportFilter(typeof window === 'undefined' ? '' : window.location.search, opts, weekStart ?? 1));
}

// Crew-schedule foremen for the Foremen section (office only; foremen see their own cards anyway).
export function useForemen() {
  const { isOffice } = useSession();
  const [list, setList] = useState([]);
  useEffect(() => {
    if (!isOffice) return undefined;
    let live = true;
    loadForemen().then((r) => live && setList(r), () => {});
    return () => { live = false; };
  }, [isOffice]);
  return isOffice ? list : null;
}

// ---------------------------------------------------------------------------
// Lists the Jobs and Cost Codes sections resolve against (read only, cached per page load)
// ---------------------------------------------------------------------------
const cache = new Map();
function cached(key, load) {
  if (!cache.has(key)) cache.set(key, load().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}
export function clearReportLookups() { cache.clear(); }

async function readAll(make) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return out;
}

// FB-A7: Active jobs (see activeJobNumbers). null when the lists cannot be read (no filter then).
export function loadActiveJobs() {
  return cached('active-jobs', async () => {
    const [jobs, codes] = await Promise.all([
      readAll(() => db.from('v_jobs').select('job_number,completion_date,last_scheduled')),
      readAll(() => db.from('cost_code').select('job_number').eq('active', true)),
    ]);
    return activeJobNumbers(jobs, codes.map((c) => c.job_number));
  }).catch(() => null);
}

// Active tags for a section: kind 'job' (job tags) or 'cost_code'.
export function useTags(kind, on = true) {
  const [list, setList] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    cached(`tags-${kind}`, async () => {
      const { data, error } = await db.from('tag').select('id,name,applies_to').eq('active', true).order('name');
      if (error) throw error;
      return (data || []).filter((t) => t.applies_to === 'any' || t.applies_to === kind);
    }).then((r) => live && setList(r), () => live && setList([]));
    return () => { live = false; };
  }, [kind, on]);
  return list;
}

async function tagJobs(ids) {
  const { data, error } = await db.from('job_tag').select('job_number').in('tag_id', ids);
  if (error) throw error;
  return [...new Set((data || []).map((r) => r.job_number))];
}
async function tagCodes(ids) {
  const { data, error } = await db.from('cost_code_tag').select('cost_code_id,cost_code(code)').in('tag_id', ids);
  if (error) throw error;
  return [...new Set((data || []).map((r) => r.cost_code?.code).filter(Boolean))];
}

/*
 * The report filters for a panel value, with the Active / tag lists looked up.
 * Until a list arrives the result carries pending: true and the report waits (see fetchAll).
 */
export function useReportCtx(v = {}) {
  const [ctx, setCtx] = useState({});
  const wantActive = v.jobs === 'active';
  const jobTagIds = v.jobs === 'tags' ? (v.jobTags || []) : [];
  const codeTagIds = v.codes === 'tags' ? (v.codeTags || []) : [];
  const jt = jobTagIds.join(',');
  const ct = codeTagIds.join(',');
  useEffect(() => {
    if (!wantActive) return undefined;
    let live = true;
    loadActiveJobs().then((list) => live && setCtx((c) => ({ ...c, activeJobs: list })));
    return () => { live = false; };
  }, [wantActive]);
  useEffect(() => {
    if (!jt) return undefined;
    let live = true;
    setCtx((c) => ({ ...c, tagJobs: undefined }));
    cached(`job-tags:${jt}`, () => tagJobs(jt.split(','))).then((r) => live && setCtx((c) => ({ ...c, tagJobs: r })), () => live && setCtx((c) => ({ ...c, tagJobs: [] })));
    return () => { live = false; };
  }, [jt]);
  useEffect(() => {
    if (!ct) return undefined;
    let live = true;
    setCtx((c) => ({ ...c, tagCodes: undefined }));
    cached(`code-tags:${ct}`, () => tagCodes(ct.split(','))).then((r) => live && setCtx((c) => ({ ...c, tagCodes: r })), () => live && setCtx((c) => ({ ...c, tagCodes: [] })));
    return () => { live = false; };
  }, [ct]);
  // An unreadable Active list (null) means no Active filter rather than an empty report.
  return ctx.activeJobs === null ? { ...ctx, activeJobs: undefined, noActive: true } : ctx;
}

export function useKit(v) {
  const ctx = useReportCtx(v);
  if (ctx.noActive && v?.jobs === 'active') return toKit({ ...v, jobs: 'all' }, ctx);
  return toKit(v, ctx);
}

// ---------------------------------------------------------------------------
// Filter panel sections shared by the reports
// ---------------------------------------------------------------------------
const ALL_CUSTOM = [['all', 'All'], ['custom', 'Custom']];

// Jobs › Custom: one or more jobs as removable chips (same chips as Time Card History).
export function JobChips({ value = [], onChange }) {
  const [n, setN] = useState(0);
  return (
    <div className="hj-job-chips">
      <JobPicker key={n} value={null} placeholder="Add a job (number or name)"
        onChange={(j) => { if (j && !value.some((x) => x.job_number === j.job_number)) onChange([...value, j]); setN((x) => x + 1); }} />
      {value.length > 0 && (
        <div className="chips-row" aria-label="Chosen jobs">
          {value.map((j) => (
            <button key={j.job_number} type="button" className="chip on" title="Remove" aria-label={`Remove job ${j.job_number}`}
              onClick={() => onChange(value.filter((x) => x.job_number !== j.job_number))}>{j.job_number} {j.job_name} ×</button>
          ))}
        </div>
      )}
    </div>
  );
}

// A searchable list of checkboxes (job tags, cost code tags, foremen).
export function CheckList({ label, items, value = [], onChange, empty = 'Nothing to pick.' }) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const shown = (items || []).filter(([, l]) => !s || String(l).toLowerCase().includes(s));
  const on = new Set(value);
  return (
    <div className="hj-checklist">
      {(items || []).length > 6 && <input type="search" aria-label={`Search ${label}`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="hj-checklist-items" role="group" aria-label={label}>
        {items == null && <span className="muted small">Loading…</span>}
        {items && !items.length && <span className="muted small">{empty}</span>}
        {shown.map(([k, l]) => (
          <label key={k} className="hj-radio">
            <input type="checkbox" checked={on.has(k)} onChange={() => onChange(on.has(k) ? value.filter((x) => x !== k) : [...value, k])} />{l}
          </label>
        ))}
      </div>
    </div>
  );
}

function TagChecks({ kind, field, label, draft, set }) {
  const tags = useTags(kind);
  return (
    <CheckList label={label} items={tags && tags.map((t) => [t.id, t.name])} value={draft[field] || []} onChange={(x) => set(field, x)}
      empty={kind === 'job' ? 'No job tags yet (Setup → Tags).' : 'No cost code tags yet (Setup → Tags).'} />
  );
}

function ForemanChecks({ foremen, draft, set }) {
  const current = (draft.foremenList || []).length ? draft.foremenList : (draft.foreman ? [draft.foreman] : []);
  const names = [...new Set([...current, ...foremen.map((f) => f.foreman_name)])].filter(Boolean);
  return (
    <CheckList label="Foremen" items={names.map((n) => [n, n])} value={current}
      onChange={(x) => { set('foremenList', x); set('foreman', ''); }} empty="No foremen on the crew schedule." />
  );
}

export const sec = {
  date: (o = {}) => ({ key: 'date', label: o.label || 'Date', icon: 'calendar', type: 'date', presets: o.presets || DATE_PRESETS, stacked: Boolean(o.stacked) }),
  // HeavyJob: Active / By Job Tags / Custom, Active by default.
  jobs: (o = {}) => ({
    key: 'jobs', label: o.label || 'Jobs', icon: 'jobs', type: 'radio', options: o.options || RADIO_ACTIVE_TAGS_CUSTOM,
    renderTags: (d, set) => <TagChecks kind="job" field="jobTags" label="Job tags" draft={d} set={set} />,
    renderCustom: (d, set) => <JobChips value={jobListOf(d)} onChange={(list) => { set('jobList', list); set('job', list.length === 1 ? list[0] : null); }} />,
  }),
  foremen: (foremen) => (foremen ? {
    key: 'foremen', label: 'Foremen', icon: 'user', type: 'radio', options: ALL_CUSTOM,
    renderCustom: (d, set) => <ForemanChecks foremen={foremen} draft={d} set={set} />,
  } : null),
  // o.tags adds By Cost Code Tags; o.includeAll the "Include all active cost codes" box.
  codes: (o = {}) => ({
    key: 'codes', label: 'Cost Codes', icon: 'code', type: 'radio',
    options: o.tags ? [['all', 'All'], ['tags', 'By Cost Code Tags'], ['custom', 'Custom']] : ALL_CUSTOM,
    renderTags: o.tags ? (d, set) => <TagChecks kind="cost_code" field="codeTags" label="Cost code tags" draft={d} set={set} /> : undefined,
    renderCustom: (d, set) => (
      <>
        <input aria-label="Cost codes" value={d.codeText || ''} onChange={(e) => set('codeText', e.target.value)} placeholder={o.multiple === false ? 'Cost code' : 'Cost codes, comma separated'} />
        <small className="muted">Codes or the start of codes{o.multiple === false ? '' : ', e.g. 572100, 572200.01'}.</small>
      </>
    ),
    after: o.includeAll ? (d, set) => (
      <label className="hj-radio">
        <input type="checkbox" checked={Boolean(d.includeAll)} onChange={(e) => set('includeAll', e.target.checked)} />Include all active cost codes
      </label>
    ) : undefined,
  }),
  // Employees / Equipment: options such as All / Active / Custom / None; Custom filters by name or number.
  people: (key, label, options, o = {}) => ({
    key, label, icon: o.icon || 'users', type: 'radio', options,
    renderCustom: (d, set) => (
      <input aria-label={`${label} names`} value={d[`${key}Text`] || ''} onChange={(e) => set(`${key}Text`, e.target.value)} placeholder="Names or numbers, comma separated" />
    ),
  }),
  scope: () => ({ key: 'scope', label: 'Time Cards', icon: 'timecard', type: 'radio', options: [['active', 'All but rejected'], ['approved', 'Approved only'], ['all', 'Everything']] }),
  radio: (key, label, options, icon = 'options') => ({ key, label, icon, type: 'radio', options }),
  checks: (key, label, options, icon = 'options') => ({ key, label, icon, type: 'checks', options }),
  tri: (key, label, items, icon = 'status') => ({ key, label, icon, type: 'tristate', items }),
};

// Does a row's name / number match a Custom people filter?
export function matchesPeople(text, ...values) {
  const want = parseList(text).map((s) => s.toLowerCase());
  if (!want.length) return true;
  const hay = values.filter(Boolean).map((v) => String(v).toLowerCase());
  return want.some((w) => hay.some((h) => h.includes(w)));
}

function jobsLine(v) {
  if (v.jobs === 'custom') {
    const list = jobListOf(v);
    if (list.length === 1) return `Job ${list[0].job_number}${list[0].job_name ? ` ${list[0].job_name}` : ''}`;
    if (list.length > 1) return `Jobs ${list.map((j) => j.job_number).join(', ')}`;
  }
  if (v.jobs === 'active') return 'Active jobs';
  if (v.jobs === 'tags') return (v.jobTags || []).length ? `Jobs by tag (${v.jobTags.length})` : 'All jobs';
  return 'All jobs';
}

// One line saying what the report is filtered to.
export function summarize(v = {}, foremenOn = true) {
  const out = [];
  if (v.date?.from || v.date?.to) {
    const label = (DATE_PRESETS.find(([k]) => k === v.date.preset) || [])[1];
    const range = v.date.from === v.date.to ? niceDate(v.date.from) : `${niceDate(v.date.from)} – ${niceDate(v.date.to)}`;
    out.push(label && v.date.preset !== 'custom' ? `${label} (${range})` : range);
  }
  out.push(jobsLine(v));
  const fl = (v.foremenList || []).length ? v.foremenList : (v.foreman ? [v.foreman] : []);
  if (foremenOn && v.foremen === 'custom' && fl.length) out.push(fl.length === 1 ? `Foreman ${fl[0]}` : `Foremen ${fl.join(', ')}`);
  if (v.codes === 'custom' && parseList(v.codeText).length) out.push(`Cost codes ${parseList(v.codeText).join(', ')}`);
  if (v.codes === 'tags' && (v.codeTags || []).length) out.push(`Cost codes by tag (${v.codeTags.length})`);
  return out;
}

export function UnitWarning() {
  return (
    <div className="hj-warn-banner" role="note">
      <span aria-hidden="true">▲</span> Quantity totals and subtotals may be incorrect if units of measure are different.
    </div>
  );
}

/*
 * HeavyJob's Template row (A5): the label "Template" above a ~360px select showing the current
 * template in italic (Default when none), then one joined ☆ / 🌐 / ⚙ button group.
 *   ☆ saves the current filters (into the picked template, or as a new one); it is filled orange
 *     when the picked template is the user's default.
 *   🌐 shared templates: disabled, sharing needs a table.
 *   ⚙ menu: Save as…, Rename, Set as my default, Delete.
 * Templates and the default are per user, in report_template with a copy in this browser (lib/templates.js). The default is
 * applied when the report opens, unless the link already carries filters (?from, ?job, …).
 */
const URL_FILTERS = ['from', 'to', 'job', 'foreman', 'employee', 'code'];
export function TemplateBar({ report, value, onApply, weekStart = 1 }) {
  const [all, setAll] = useState(() => loadTemplates(report));
  const [def, setDef] = useState(() => defaultTemplate(report));
  const [picked, setPicked] = useState('');
  const [naming, setNaming] = useState(null); // { mode: 'save' | 'rename', name }
  const [menu, setMenu] = useState(false);
  const menuRef = useRef();
  const names = Object.keys(all).sort((a, b) => a.localeCompare(b));
  const pick = (name) => {
    setPicked(name);
    if (name && all[name]) onApply?.(templateValue(all[name], undefined, weekStart));
  };
  // Open with the default template, once.
  const opened = useRef(false);
  const openDefault = (d, list) => {
    const search = typeof window === 'undefined' ? '' : window.location.search;
    const p = new URLSearchParams(search);
    if (d && list[d] && !URL_FILTERS.some((k) => p.get(k))) {
      opened.current = true;
      setPicked(d);
      onApply?.(templateValue(list[d], undefined, weekStart));
    }
  };
  useEffect(() => { openDefault(def, all); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The saved templates in report_template (they follow the user across devices).
  useEffect(() => {
    let live = true;
    syncTemplates(report).then((r) => {
      if (!live) return;
      setAll(r.all); setDef(r.def);
      if (!opened.current) openDefault(r.def, r.all);
    }, () => {});
    return () => { live = false; };
  }, [report]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  const finish = () => {
    const n = (naming?.name || '').trim();
    if (!n) return;
    if (naming.mode === 'rename' && picked) {
      setAll(renameTemplate(report, picked, n));
      if (def === picked) setDef(n);
    } else setAll(saveTemplate(report, n, value));
    setPicked(n);
    setNaming(null);
  };
  const star = () => {
    if (picked) { setAll(saveTemplate(report, picked, value)); return; }
    setNaming({ mode: 'save', name: '' });
  };
  const isDef = Boolean(picked) && picked === def;
  const doMenu = (what) => {
    setMenu(false);
    if (what === 'saveas') setNaming({ mode: 'save', name: '' });
    if (what === 'rename' && picked) setNaming({ mode: 'rename', name: picked });
    if (what === 'default' && picked) { const next = isDef ? '' : picked; setDefaultTemplate(report, next); setDef(next); }
    if (what === 'delete' && picked && window.confirm(`Delete the template "${picked}"?`)) {
      setAll(deleteTemplate(report, picked));
      if (def === picked) setDef('');
      setPicked('');
    }
  };
  return (
    <div className="hj-template-bar no-print">
      <label className="hj-template-label" htmlFor={`hj-tpl-${report}`}>Template</label>
      <div className="hj-template-row">
        <select id={`hj-tpl-${report}`} className="hj-template-select" aria-label="Template" value={picked} onChange={(e) => pick(e.target.value)}>
          <option value="">Default</option>
          {names.map((n) => <option key={n} value={n}>{n}{n === def ? ' (my default)' : ''}</option>)}
        </select>
        <span className="hj-btn-group" role="group" aria-label="Template actions">
          <button type="button" className={`hj-icon-btn ${isDef ? 'on' : ''}`} aria-pressed={isDef}
            title={picked ? `Save these filters into "${picked}"${isDef ? ' (your default)' : ''}` : 'Save these filters as a template'}
            aria-label="Save template" onClick={star}><Icon name="star" /></button>
          <button type="button" className="hj-icon-btn" disabled title="Shared templates are not available yet" aria-label="Shared template"><Icon name="globe" /></button>
          <span className="hj-menu-wrap" ref={menuRef}>
            <button type="button" className="hj-icon-btn" aria-label="Template options" aria-haspopup="menu" aria-expanded={menu} title="Template options" onClick={() => setMenu((x) => !x)}><Icon name="setup" /></button>
            {menu && (
              <span className="hj-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => doMenu('saveas')}>Save as…</button>
                <button type="button" role="menuitem" disabled={!picked} onClick={() => doMenu('rename')}>Rename</button>
                <button type="button" role="menuitem" disabled={!picked} onClick={() => doMenu('default')}>{isDef ? 'Remove as my default' : 'Set as my default'}</button>
                <button type="button" role="menuitem" disabled={!picked} onClick={() => doMenu('delete')}>Delete</button>
              </span>
            )}
          </span>
        </span>
        {naming && (
          <span className="hj-template-save">
            <input aria-label="Template name" placeholder="Template name" value={naming.name} autoFocus
              onChange={(e) => setNaming({ ...naming, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') finish(); if (e.key === 'Escape') setNaming(null); }} />
            <button type="button" className="btn small primary" onClick={finish} disabled={!naming.name.trim()}>{naming.mode === 'rename' ? 'Rename' : 'Save'}</button>
            <button type="button" className="btn small" onClick={() => setNaming(null)}>Cancel</button>
          </span>
        )}
      </div>
    </div>
  );
}

/*
 * A report page: orange-handled filter panel on the right, then the white report sheet.
 * sections / value / onApply go to the FilterPanel; children render inside the sheet.
 * templates={false}: no Template row (HeavyJob has none on Production Analysis, End-Of-Job Review,
 *   Daily Report, Weekly and Time Card History).
 * printTab: the green print tab under the funnel (Daily / Weekly); it calls onPrint.
 * panelHeader: the solid "Filters" title bar with a white × (End-Of-Job Review).
 */
/*
 * D5: the Print tab's small panel. Print Options (Landscape / Portrait, Page break per job), then
 * Print to PDF (when the report makes one: onPrintPdf(options)) and Print (the browser's print, with
 * the chosen orientation and page breaks).
 */
export function PrintPanel({ onPrintPdf, onClose }) {
  const [o, setO] = useState({ orientation: 'landscape', pageBreak: true });
  function browserPrint() {
    const style = document.createElement('style');
    style.setAttribute('data-hj-print', '');
    style.textContent = `@page { size: letter ${o.orientation}; }`;
    document.head.appendChild(style);
    document.body.classList.toggle('hj-print-nobreaks', !o.pageBreak);
    const done = () => { style.remove(); document.body.classList.remove('hj-print-nobreaks'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    onClose?.();
    try { window.print(); } finally { setTimeout(done, 1000); }
  }
  return (
    <div className="hj-print-panel no-print" role="dialog" aria-label="Print Options">
      <div className="hj-section-bar"><Icon name="print" size={12} />Print Options</div>
      <div className="hj-print-body">
        <div className="hj-radio-group" role="radiogroup" aria-label="Orientation">
          {[['landscape', 'Landscape'], ['portrait', 'Portrait']].map(([k, l]) => (
            <label key={k} className="hj-radio"><input type="radio" name="hj-print-orient" checked={o.orientation === k} onChange={() => setO({ ...o, orientation: k })} />{l}</label>
          ))}
        </div>
        <label className="hj-radio"><input type="checkbox" checked={o.pageBreak} onChange={(e) => setO({ ...o, pageBreak: e.target.checked })} />Page break per job</label>
      </div>
      <div className="hj-filter-foot">
        {onPrintPdf && <button type="button" className="btn hj-btn" onClick={() => { onClose?.(); onPrintPdf(o); }}><Icon name="file" size={13} /> Print to PDF</button>}
        <button type="button" className="btn hj-btn run" onClick={browserPrint}><Icon name="print" size={13} /> Print</button>
      </div>
    </div>
  );
}

export function ReportPage({
  title, sections = [], value, onApply, canApply, defaultOpen = false, firstVisit = '', open: openProp, onOpenChange,
  strip, banner, toolbar, onPrint, onPrintPdf, children, summary = true, className = '', templates = true, titleRow,
  printTab = false, panelHeader = false,
}) {
  const { weekStart } = useSession();
  const [printOpen, setPrintOpen] = useState(false);
  const [openState, setOpenState] = useState(() => firstVisitOpen(firstVisit) || defaultOpen);
  useEffect(() => { markPanelSeen(firstVisit); }, [firstVisit]);
  const open = openProp ?? openState;
  const setOpen = (v) => { if (openProp == null) setOpenState(v); onOpenChange?.(v); };
  const list = sections.filter(Boolean);
  return (
    // While the filter panel is open the page makes room for it (.hj-filter-open), so the
    // rightmost report columns stay visible instead of sitting under the panel.
    <div className={`page hj-report-page ${className}${open && list.length > 0 ? ' hj-filter-open' : ''}`}>
      {list.length > 0 && (
        <FilterPanel
          variant="report" title={panelHeader ? 'Filters' : 'Report Filters'} sections={list} value={value} onApply={onApply}
          canApply={canApply} open={open} onOpenChange={setOpen} weekStart={weekStart ?? 1}
          header={panelHeader} onPrint={printTab ? () => setPrintOpen((x) => !x) : undefined} printOpen={printOpen}
        />
      )}
      {printTab && printOpen && <PrintPanel onPrintPdf={onPrintPdf} onClose={() => setPrintOpen(false)} />}
      {templates && list.length > 0 && onApply && (
        <TemplateBar report={firstVisit || title} value={value} onApply={onApply} weekStart={weekStart ?? 1} />
      )}
      {titleRow}
      {strip}
      {/* C6: HeavyJob shows the unit warning between the Template row and the grid card, outside it. */}
      {banner && <div className="hj-report-banner">{banner}</div>}
      <ReportSheet title={titleRow ? null : title} onPrint={onPrint} toolbar={toolbar} printButton={!printTab}>
        {summary && value && (
          // A18: one quiet line saying what the report shows, with a link back to the filters.
          <div className="hj-report-filters">
            <span>{summarize(value, list.some((s) => s.key === 'foremen')).join(' · ')}</span>
            {list.length > 0 && (
              <button type="button" className="hj-text-link no-print" onClick={() => setOpen(true)}>Change filters</button>
            )}
          </div>
        )}
        {children}
      </ReportSheet>
    </div>
  );
}
