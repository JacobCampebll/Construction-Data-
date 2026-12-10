import { useEffect, useState } from 'react';
import { loadTemplates, saveTemplate, deleteTemplate, templateValue } from '../../lib/templates.js';
import FilterPanel, { presetRange, DATE_PRESETS } from '../../components/hj/FilterPanel.jsx';
import ReportSheet from '../../components/hj/ReportSheet.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { JobPicker } from '../../components/ui.jsx';
import { useSession } from '../../lib/session.jsx';
import { loadForemen } from '../../lib/foremen.js';
import { niceDate } from '../../lib/dates.js';
import { parseList } from '../../lib/reportCalc.js';

const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

/*
 * Starting filter value for a report page.
 * opts.preset: the Date preset ('last7', 'thisPayWeek', 'today', …); opts.value: extra fields.
 * ?from=, ?to= and ?job= in the URL (More Actions → Analyze Production) override the defaults.
 * ?foreman= (Daily Digest › View Daily Report) narrows to that foreman (Foremen: Custom).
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
    date, jobs: job ? 'custom' : 'all', job: job ? { job_number: job, job_name: '' } : null,
    foremen: 'all', foreman: '', codes: 'all', codeText: '', scope: 'active', ...(opts.value || {}),
  };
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
// Filter panel sections shared by the reports
// ---------------------------------------------------------------------------
const ALL_CUSTOM = [['all', 'All'], ['custom', 'Custom']];

export const sec = {
  date: (o = {}) => ({ key: 'date', label: o.label || 'Date', icon: 'calendar', type: 'date', presets: o.presets || DATE_PRESETS }),
  jobs: (o = {}) => ({
    key: 'jobs', label: o.label || 'Jobs', icon: 'jobs', type: 'radio', options: o.options || ALL_CUSTOM,
    renderCustom: (d, set) => <JobPicker value={d.job} onChange={(j) => set('job', j)} placeholder="Job number or name" />,
  }),
  foremen: (foremen) => (foremen ? {
    key: 'foremen', label: 'Foremen', icon: 'user', type: 'radio', options: ALL_CUSTOM,
    renderCustom: (d, set) => (
      <select aria-label="Foreman" value={d.foreman || ''} onChange={(e) => set('foreman', e.target.value)}>
        <option value="">Choose a foreman…</option>
        {foremen.map((f) => <option key={f.foreman_key} value={f.foreman_name}>{f.foreman_name}</option>)}
      </select>
    ),
  } : null),
  codes: (o = {}) => ({
    key: 'codes', label: 'Cost Codes', icon: 'code', type: 'radio', options: ALL_CUSTOM,
    renderCustom: (d, set) => (
      <>
        <input aria-label="Cost codes" value={d.codeText || ''} onChange={(e) => set('codeText', e.target.value)} placeholder={o.multiple === false ? 'Cost code' : 'Cost codes, comma separated'} />
        <small className="muted">Codes or the start of codes{o.multiple === false ? '' : ', e.g. 572100, 572200.01'}.</small>
      </>
    ),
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

// One line saying what the report is filtered to.
export function summarize(v = {}, foremenOn = true) {
  const out = [];
  if (v.date?.from || v.date?.to) {
    const label = (DATE_PRESETS.find(([k]) => k === v.date.preset) || [])[1];
    const range = v.date.from === v.date.to ? niceDate(v.date.from) : `${niceDate(v.date.from)} – ${niceDate(v.date.to)}`;
    out.push(label && v.date.preset !== 'custom' ? `${label} (${range})` : range);
  }
  out.push(v.jobs === 'custom' && v.job?.job_number ? `Job ${v.job.job_number}${v.job.job_name ? ` ${v.job.job_name}` : ''}` : 'All jobs');
  if (foremenOn && v.foremen === 'custom' && v.foreman) out.push(`Foreman ${v.foreman}`);
  if (v.codes === 'custom' && parseList(v.codeText).length) out.push(`Cost codes ${parseList(v.codeText).join(', ')}`);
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
 * HeavyJob's Template row: pick a saved set of filters, ★ saves the current ones,
 * the gear deletes the picked one. Templates are per user, in this browser.
 * The globe (shared templates) is shown greyed out: sharing needs a table.
 */
export function TemplateBar({ report, value, onApply, weekStart = 1 }) {
  const [all, setAll] = useState(() => loadTemplates(report));
  const [picked, setPicked] = useState('');
  const [naming, setNaming] = useState(null);
  const names = Object.keys(all).sort((a, b) => a.localeCompare(b));
  const pick = (name) => {
    setPicked(name);
    if (name && all[name]) onApply?.(templateValue(all[name], undefined, weekStart));
  };
  const save = () => {
    const n = (naming || '').trim();
    if (!n) return;
    setAll(saveTemplate(report, n, value));
    setPicked(n);
    setNaming(null);
  };
  return (
    <div className="hj-template-bar no-print">
      <span className="hj-template-label">Template</span>
      <select className="hj-template-select" aria-label="Template" value={picked} onChange={(e) => pick(e.target.value)}>
        <option value="">{names.length ? 'Default filters' : 'Default filters (no saved templates yet)'}</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      {naming == null ? (
        <button type="button" className={`hj-icon-btn ${picked ? 'on' : ''}`} title="Save these filters as a template" aria-label="Save template" onClick={() => setNaming(picked || '')}><Icon name="star" /></button>
      ) : (
        <span className="hj-template-save">
          <input aria-label="Template name" placeholder="Template name" value={naming} autoFocus onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setNaming(null); }} />
          <button type="button" className="btn small primary" onClick={save} disabled={!naming.trim()}>Save</button>
          <button type="button" className="btn small" onClick={() => setNaming(null)}>Cancel</button>
        </span>
      )}
      <button type="button" className="hj-icon-btn" disabled title="Shared templates are not available yet" aria-label="Shared template"><Icon name="globe" /></button>
      <button
        type="button" className="hj-icon-btn" disabled={!picked} aria-label="Delete template"
        title={picked ? `Delete "${picked}"` : 'Pick a saved template to delete it'}
        onClick={() => { if (picked && window.confirm(`Delete the template "${picked}"?`)) { setAll(deleteTemplate(report, picked)); setPicked(''); } }}
      ><Icon name="setup" /></button>
    </div>
  );
}

/*
 * A report page: orange-handled filter panel on the right, then the white report sheet.
 * sections / value / onApply go to the FilterPanel; children render inside the sheet.
 */
export function ReportPage({
  title, sections = [], value, onApply, canApply, defaultOpen = false, firstVisit = '', open: openProp, onOpenChange,
  strip, banner, toolbar, onPrint, children, summary = true, className = '', templates = true, titleRow,
}) {
  const { weekStart } = useSession();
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
          variant="report" title="Report Filters" sections={list} value={value} onApply={onApply}
          canApply={canApply} open={open} onOpenChange={setOpen} weekStart={weekStart ?? 1}
        />
      )}
      {templates && list.length > 0 && onApply && (
        <TemplateBar report={firstVisit || title} value={value} onApply={onApply} weekStart={weekStart ?? 1} />
      )}
      {titleRow}
      {strip}
      <ReportSheet title={titleRow ? null : title} onPrint={onPrint} toolbar={toolbar}>
        {summary && value && (
          <div className="hj-report-filters">
            <span>{summarize(value, list.some((s) => s.key === 'foremen')).join(' · ')}</span>
            {list.length > 0 && (
              <button type="button" className="hj-link-btn no-print" onClick={() => setOpen(true)}><Icon name="funnel" size={12} />Change filters</button>
            )}
          </div>
        )}
        {banner}
        {children}
      </ReportSheet>
    </div>
  );
}
