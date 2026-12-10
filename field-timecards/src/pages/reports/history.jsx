import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { niceTime } from '../../lib/dates.js';
import { presetRange } from '../../components/hj/FilterPanel.jsx';
import ReportSheet from '../../components/hj/ReportSheet.jsx';
import StatusIcon from '../../components/hj/StatusIcon.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import SelectForemanModal from '../../components/hj/SelectForemanModal.jsx';
import { common, fetchAll, useRows, Loading, ResultTable, cardLink } from './kit.jsx';
import { fkey } from './detail.jsx';
import { loadCardAudit, inBatches } from './data.js';
import { ReportPage, useReportFilter, useForemen, useKit, sec } from './panel.jsx';
import { revisedSincePayroll, cardRevisions, isReviseEvent, changeText } from '../../lib/reportCalc.js';
import { STATUS_LINE } from '../../lib/timecards.js';
import { personName, actorName } from '../../lib/people.js';

export const HISTORY_PRESETS = [
  ['thisPayWeek', 'This Pay Week'],
  ['lastPayWeek', 'Last Pay Week'],
  ['thisMonth', 'This Month'],
  ['lastMonth', 'Last Month'],
  ['custom', 'Custom'],
];

// F4: HeavyJob's two options. Rejected and draft cards are always included.
export const HISTORY_OPTIONS = [
  ['revisions', 'Only show time card history for time cards with revisions'],
  ['payroll', 'Only show time cards that have a revision after the time card was sent to payroll'],
];
export const ALL_STATUSES = ['draft', 'submitted', 'approved', 'sent_to_payroll', 'rejected'];

// "12/7/2026" from a date or a timestamp (local day for timestamps).
export function mdy(v) {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, d] = s.split('-').map(Number); return `${m}/${d}/${y}`; }
  const t = new Date(s);
  return Number.isNaN(t.getTime()) ? '' : `${t.getMonth() + 1}/${t.getDate()}/${t.getFullYear()}`;
}

// The History of Changes form -> the filters the change log takes.
export function historyFilter(form, jobTagJobs = []) {
  return {
    from: form.from, to: form.to, scope: 'all', statuses: [...ALL_STATUSES], text: '',
    jobs: form.jobMode === 'pick' ? form.jobs.map((j) => j.job_number) : form.jobMode === 'tag' ? jobTagJobs : [],
    foremen: form.foremanMode === 'pick' ? form.foremen : [],
  };
}

const jobLabel = (r) => `${r.job_number} ${r.job_name || ''}`.trim();
const trail = (r) => [
  `Started ${niceTime(r.created_at)}`,
  r.submitted_at && `Submitted ${niceTime(r.submitted_at)} by ${personName(r.submitted_by) || 'someone'}`,
  r.approved_at && `Approved ${niceTime(r.approved_at)} by ${personName(r.approved_by) || 'someone'}`,
  r.rejected_at && `Rejected ${niceTime(r.rejected_at)} by ${personName(r.rejected_by) || 'someone'}: ${r.reject_reason || ''}`,
  r.sent_to_payroll_at && `Sent to payroll ${niceTime(r.sent_to_payroll_at)}`,
].filter(Boolean);

/*
 * F6: the change log. One row per audit_log change on the matched cards, with the card's
 * revision number at that change (FB-F) and the change in words. Grouped by job, then date.
 */
export function historyRows(cards = [], log = [], names = {}, { revisions = false, payroll = false } = {}) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const rev = cardRevisions(log, cards);
  const keep = (c) => {
    const x = rev.get(c.id) || { revisions: 0, revisedAfterPayroll: false };
    if (revisions && !x.revisions) return false;
    if (payroll && !(x.revisedAfterPayroll || revisedSincePayroll(c))) return false;
    return true;
  };
  const count = new Map();
  const out = [];
  const sorted = [...log].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  for (const r of sorted) {
    const c = byId.get(r.card_id);
    if (!c || !keep(c)) continue;
    if (isReviseEvent(r)) count.set(c.id, (count.get(c.id) || 0) + 1);
    out.push({
      id: r.id ?? `${r.card_id}:${r.at}:${out.length}`, card_id: c.id, work_date: c.work_date, job_number: c.job_number, job_name: c.job_name,
      foreman_name: c.foreman_name, revision: count.get(c.id) || 0, at: r.at, actor: r.actor, change: changeText(r, names), card: c,
    });
  }
  return out;
}

export function ChangeLog({ f, options = [] }) {
  const st = useRows(async () => {
    const cards = await fetchAll(() => common(db.from('v_card_summary').select('*'), f).order('work_date', { ascending: false }).order('job_number'));
    const ids = cards.map((c) => c.id);
    const [log, hours] = await Promise.all([
      loadCardAudit(ids),
      inBatches(ids, (part) => db.from('v_hours_detail').select('id,card_id,row_type,employee_name,equipment_no,cost_code').in('card_id', part)),
    ]);
    const names = Object.fromEntries(hours.map((h) => [h.id, `for ${h.row_type === 'employee' ? h.employee_name : h.equipment_no} on ${h.cost_code}`]));
    return historyRows(cards, log, names, { revisions: options.includes('revisions'), payroll: options.includes('payroll') });
  }, [fkey(f), options.join()]);
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r, mdy(r.work_date)), csv: (r) => r.work_date, groupLabel: (r) => mdy(r.work_date) },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'revision', label: 'Revision #', num: true, kind: 'int' },
    { key: 'at', label: 'Changed At', show: (r) => niceTime(r.at), csv: (r) => r.at },
    { key: 'changed_by', label: 'Changed By', get: (r) => actorName(r.actor) },
    { key: 'change', label: 'Change', cls: 'small' },
    { key: 'open', label: 'Card', sortable: false, get: () => '', show: (r) => <Link to={`/card/${r.card_id}#activity`} className="small">Open card</Link>, csv: (r) => r.card_id },
    { key: 'trail', label: 'Status trail', hidden: true, cls: 'small', get: (r) => trail(r.card).join('; '), show: (r) => trail(r.card).map((t, i) => <div key={i}>{t}</div>) },
  ];
  return (
    <Loading st={st}>
      <ResultTable rows={st.rows || []} columns={columns} initialGroups={['job', 'work_date']} initialSort={{ key: 'at', dir: 'asc' }}
        name={`time_card_history_${f.from}_${f.to}`} title="Time Card History of Changes"
        empty={options.length ? 'No time cards with revisions for these filters.' : 'No changes recorded on time cards for these filters.'} />
    </Loading>
  );
}

// ---------------------------------------------------------------------------
// Time Card History of Changes (F5): HeavyJob's form card, then the change log
// ---------------------------------------------------------------------------
export function TimeCardHistory({ title = 'Time Card History of Changes' }) {
  const { weekStart, isOffice } = useSession();
  const start = { preset: 'lastPayWeek', ...presetRange('lastPayWeek', undefined, weekStart ?? 1) };
  const [form, setForm] = useState({ ...start, jobMode: 'all', jobs: [], tag: '', foremanMode: 'all', foremen: [], options: [] });
  const [ran, setRan] = useState(null);
  const [err, setErr] = useState('');
  const [modal, setModal] = useState('');
  const upd = (patch) => setForm((x) => ({ ...x, ...patch }));
  const tags = useRows(async () => must(await db.from('tag').select('id,name,applies_to').eq('active', true).neq('applies_to', 'cost_code').order('name')), []);
  const names = useRows(async () => {
    const rows = must(await db.from('time_card').select('foreman_name').gte('work_date', form.from).lte('work_date', form.to).limit(5000));
    return [...new Set(rows.map((r) => r.foreman_name).filter(Boolean))].sort();
  }, [form.from, form.to]);

  function pick(preset) {
    const r = presetRange(preset, undefined, weekStart ?? 1);
    upd({ preset, ...(r || {}) });
  }

  async function create() {
    setErr('');
    if (!form.from || !form.to) { setErr('Enter a FROM and TO date.'); return; }
    if (form.from > form.to) { setErr('FROM must be on or before TO.'); return; }
    let tagJobs = [];
    if (form.jobMode === 'pick' && !form.jobs.length) { setErr('Pick at least one job.'); return; }
    if (form.jobMode === 'tag') {
      if (!form.tag) { setErr('Choose a job tag.'); return; }
      tagJobs = must(await db.from('job_tag').select('job_number').eq('tag_id', form.tag)).map((r) => r.job_number);
      if (!tagJobs.length) tagJobs = ['(none)'];
    }
    if (form.foremanMode === 'pick' && !form.foremen.length) { setErr('Pick at least one foreman.'); return; }
    setRan({ f: historyFilter(form, tagJobs), options: form.options });
  }

  const chips = (list, label, remove) => (list.length > 0 && (
    <div className="chips-row" aria-label={label}>
      {list.map((x) => <button key={x.key} type="button" className="chip on" title="Remove" onClick={() => remove(x.key)}>{x.text} ×</button>)}
    </div>
  ));

  return (
    <div className="page hj-report-page hj-history">
      <h1 className="hj-page-title no-print">{title}</h1>
      <form className="hj-card hj-history-form no-print" onSubmit={(e) => { e.preventDefault(); create(); }} aria-label="Time Card History of Changes">
        <h2 className="hj-card-title">Filters</h2>
        <fieldset>
          <legend>Time Card Date</legend>
          <div className="hj-seg" role="group" aria-label="Date range">
            {HISTORY_PRESETS.map(([k, l]) => (
              <button key={k} type="button" className={form.preset === k ? 'on' : ''} aria-pressed={form.preset === k} onClick={() => pick(k)}>
                {form.preset === k && <Icon name="check" size={11} />}{l}
              </button>
            ))}
          </div>
          <div className="hj-date-pair hj-float-pair">
            <label className="hj-float"><input type="date" value={form.from || ''} onChange={(e) => upd({ preset: 'custom', from: e.target.value })} /><span>FROM</span><Icon name="calendar" size={13} /></label>
            <label className="hj-float"><input type="date" value={form.to || ''} onChange={(e) => upd({ preset: 'custom', to: e.target.value })} /><span>TO</span><Icon name="calendar" size={13} /></label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Jobs</legend>
          <div className="hj-radio-group" role="radiogroup" aria-label="Jobs">
            {[['all', 'All jobs'], ['pick', 'Select individual jobs'], ['tag', 'Select jobs by tag']].map(([k, l]) => (
              <label key={k} className="hj-radio"><input type="radio" name="hist-jobs" checked={form.jobMode === k} onChange={() => { upd({ jobMode: k }); if (k === 'pick') setModal('jobs'); }} />{l}</label>
            ))}
          </div>
          {form.jobMode === 'pick' && (
            <div className="hj-filter-custom">
              <button type="button" className="hj-link-btn" onClick={() => setModal('jobs')}>{form.jobs.length ? 'Change jobs…' : 'Select jobs…'}</button>
              {chips(form.jobs.map((j) => ({ key: j.job_number, text: `${j.job_number} ${j.job_name || ''}`.trim() })), 'Chosen jobs', (k) => upd({ jobs: form.jobs.filter((x) => x.job_number !== k) }))}
            </div>
          )}
          {form.jobMode === 'tag' && (
            <div className="hj-filter-custom">
              <select aria-label="Job tag" value={form.tag} onChange={(e) => upd({ tag: e.target.value })}>
                <option value="">Choose a tag…</option>
                {(tags.rows || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          )}
        </fieldset>
        {isOffice && (
          <fieldset>
            <legend>Foremen</legend>
            <div className="hj-radio-group" role="radiogroup" aria-label="Foremen">
              {[['all', 'All foremen'], ['pick', 'Select individual foremen']].map(([k, l]) => (
                <label key={k} className="hj-radio"><input type="radio" name="hist-foremen" checked={form.foremanMode === k} onChange={() => { upd({ foremanMode: k }); if (k === 'pick') setModal('foremen'); }} />{l}</label>
              ))}
            </div>
            {form.foremanMode === 'pick' && (
              <div className="hj-filter-custom">
                <button type="button" className="hj-link-btn" onClick={() => setModal('foremen')}>{form.foremen.length ? 'Change foremen…' : 'Select foremen…'}</button>
                {chips(form.foremen.map((n) => ({ key: n, text: n })), 'Chosen foremen', (k) => upd({ foremen: form.foremen.filter((x) => x !== k) }))}
              </div>
            )}
          </fieldset>
        )}
        <fieldset>
          <legend>Options</legend>
          <div className="hj-check-group">
            {HISTORY_OPTIONS.map(([k, l]) => (
              <label key={k} className="hj-radio">
                <input type="checkbox" checked={form.options.includes(k)} onChange={(e) => upd({ options: e.target.checked ? [...form.options, k] : form.options.filter((x) => x !== k) })} />{l}
              </label>
            ))}
          </div>
        </fieldset>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="hj-card-foot">
          <button type="submit" className="btn hj-btn primary hj-create">CREATE REPORT</button>
        </div>
      </form>
      {modal === 'jobs' && (
        <SelectJobModal multi values={form.jobs.map((j) => j.job_number)} onClose={() => setModal('')}
          onPick={(list) => { upd({ jobs: list }); setModal(''); }} />
      )}
      {modal === 'foremen' && (
        <SelectForemanModal multi scheduleNames={names.rows || []} onClose={() => setModal('')}
          onPick={(list) => { upd({ foremen: [...new Set(list.map((x) => x.name).filter(Boolean))] }); setModal(''); }} />
      )}
      {ran && (
        <ReportSheet title={title}>
          <p className="hj-report-filters"><span>{mdy(ran.f.from)} - {mdy(ran.f.to)}</span></p>
          <ChangeLog key={JSON.stringify(ran)} f={ran.f} options={ran.options} />
        </ReportSheet>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Time Card Status (F1–F3): HeavyJob's columns. Revision and Last Changed come from the change
// log (FB-F); Status and Shift are in Show/Hide Columns.
// ---------------------------------------------------------------------------
export function statusRows(cards = [], log = []) {
  const rev = cardRevisions(log, cards);
  return cards.map((c) => {
    const x = rev.get(c.id) || {};
    return {
      ...c, revision: x.revisions || 0, revised_after_payroll: Boolean(x.revisedAfterPayroll) || revisedSincePayroll(c),
      last_at: x.lastAt || c.updated_at || null, last_by: x.lastAt ? x.lastBy : (c.submitted_by || null),
    };
  });
}

export function TimeCardStatus({ title = 'Time Card Status' }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { options: [] } });
  const f = { ...useKit(v), scope: 'all' };
  const revisedOnly = (v.options || []).includes('revised');
  const st = useRows(async () => {
    const cards = await fetchAll(() => common(db.from('v_card_summary').select('*'), f)
      .order('work_date', { ascending: false }).order('job_number').order('foreman_name'));
    // Slim read: only the status on each side, not the whole before / after rows.
    const log = await loadCardAudit(cards.map((c) => c.id), 'card_id,at,actor,before_status:before->>status,after_status:after->>status').catch(() => []);
    return statusRows(cards, log);
  }, [fkey(f)]);
  const rows = (st.rows || []).filter((r) => !revisedOnly || r.revised_after_payroll);
  const user = (k) => (r) => personName(r[k]);
  const date = (k) => ({ get: (r) => r[k] || '', show: (r) => mdy(r[k]), csv: (r) => r[k] || '', title: undefined });
  const columns = [
    { key: 'job_number', label: 'Code', band: 'Job' },
    { key: 'job_name', label: 'Description', band: 'Job' },
    { key: 'foreman_name', label: 'Name', band: 'Foreman' },
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r, mdy(r.work_date)), csv: (r) => r.work_date, groupLabel: (r) => mdy(r.work_date) },
    { key: 'revision', label: 'Revision', num: true, kind: 'int', show: (r) => <Link to={`/card/${r.id}#activity`} title="Open the card's activity">{r.revision}</Link>, csv: (r) => r.revision },
    { key: 'sent_to_payroll_at', label: 'Date', band: 'Payroll Sent', ...date('sent_to_payroll_at') },
    { key: 'last_by', label: 'User', band: 'Last Changed', get: user('last_by') },
    { key: 'last_at', label: 'Date', band: 'Last Changed', ...date('last_at') },
    { key: 'approved_by', label: 'User', band: 'Approved', get: user('approved_by') },
    { key: 'approved_at', label: 'Date', band: 'Approved', ...date('approved_at') },
    { key: 'rejected_by', label: 'User', band: 'Rejected', get: user('rejected_by') },
    { key: 'rejected_at', label: 'Date', band: 'Rejected', ...date('rejected_at') },
    { key: 'status', label: 'Status', hidden: true, get: (r) => STATUS_LINE[r.status] || r.status, show: (r) => <span className="hj-status-cell"><StatusIcon status={r.status} size={13} label={false} />{STATUS_LINE[r.status] || r.status}</span> },
    { key: 'shift', label: 'Shift', num: true, kind: 'int', hidden: true },
  ];
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit="time-card-status"
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.checks('options', 'Options', [['revised', 'Only time cards revised since being sent to payroll']])]}
    >
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns} title="Time Card Status"
          initialSort={[{ key: 'job_name', dir: 'asc' }, { key: 'foreman_name', dir: 'asc' }, { key: 'work_date', dir: 'desc' }]} name={`time_card_status_${f.from}_${f.to}`} empty={revisedOnly ? 'No time cards changed after they were sent to payroll.' : undefined} />
      </Loading>
    </ReportPage>
  );
}
