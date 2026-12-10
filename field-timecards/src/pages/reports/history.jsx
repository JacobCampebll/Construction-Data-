import { useState } from 'react';
import { db, must } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { niceDate, niceTime } from '../../lib/dates.js';
import { presetRange } from '../../components/hj/FilterPanel.jsx';
import ReportSheet from '../../components/hj/ReportSheet.jsx';
import StatusIcon from '../../components/hj/StatusIcon.jsx';
import { JobPicker } from '../../components/ui.jsx';
import { common, fetchAll, useRows, Loading, Stats, ResultTable, cardLink } from './kit.jsx';
import { CardHistory, fkey } from './detail.jsx';
import { ReportPage, useReportFilter, useForemen, sec } from './panel.jsx';
import { toKit, revisedSincePayroll } from '../../lib/reportCalc.js';
import { STATUS_LINE } from '../../lib/timecards.js';
import { personName } from '../../lib/people.js';

export const HISTORY_PRESETS = [
  ['thisPayWeek', 'This Pay Week'],
  ['lastPayWeek', 'Last Pay Week'],
  ['thisMonth', 'This Month'],
  ['lastMonth', 'Last Month'],
  ['custom', 'Custom'],
];

export const HISTORY_OPTIONS = [
  ['rejected', 'Include rejected time cards'],
  ['drafts', 'Include time cards not yet submitted'],
  ['changed', 'Only time cards changed after approval'],
];

// The History of Changes form -> the filters CardHistory takes.
export function historyFilter(form, jobTagJobs = []) {
  const statuses = ['submitted', 'approved', 'sent_to_payroll'];
  if (form.options.includes('drafts')) statuses.push('draft');
  if (form.options.includes('rejected')) statuses.push('rejected');
  return {
    from: form.from, to: form.to, scope: 'all', statuses, text: '',
    jobs: form.jobMode === 'pick' ? form.jobs.map((j) => j.job_number) : form.jobMode === 'tag' ? jobTagJobs : [],
    foremen: form.foremanMode === 'pick' ? form.foremen : [],
  };
}

// ---------------------------------------------------------------------------
// Time Card History of Changes: full-page form, then the report
// ---------------------------------------------------------------------------
export function TimeCardHistory({ title = 'Time Card History of Changes' }) {
  const { weekStart, isOffice } = useSession();
  const start = { preset: 'thisPayWeek', ...presetRange('thisPayWeek', undefined, weekStart ?? 1) };
  const [form, setForm] = useState({ ...start, jobMode: 'all', jobs: [], tag: '', foremanMode: 'all', foremen: [], options: ['rejected', 'drafts'] });
  const [ran, setRan] = useState(null);
  const [err, setErr] = useState('');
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
    setRan({ f: historyFilter(form, tagJobs), changed: form.options.includes('changed') });
  }

  return (
    <div className="page hj-report-page hj-history">
      <form className="hj-history-form no-print" onSubmit={(e) => { e.preventDefault(); create(); }} aria-label="Time Card History of Changes">
        <h1 className="hj-page-title">{title}</h1>
        <fieldset>
          <legend>Date</legend>
          <div className="hj-seg" role="group" aria-label="Date range">
            {HISTORY_PRESETS.map(([k, l]) => (
              <button key={k} type="button" className={form.preset === k ? 'on' : ''} aria-pressed={form.preset === k} onClick={() => pick(k)}>{l}</button>
            ))}
          </div>
          <div className="hj-date-pair">
            <label>FROM<input type="date" value={form.from || ''} onChange={(e) => upd({ preset: 'custom', from: e.target.value })} /></label>
            <label>TO<input type="date" value={form.to || ''} onChange={(e) => upd({ preset: 'custom', to: e.target.value })} /></label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Jobs</legend>
          <div className="hj-radio-group" role="radiogroup" aria-label="Jobs">
            {[['all', 'All jobs'], ['pick', 'Select individual jobs'], ['tag', 'Select jobs by tag']].map(([k, l]) => (
              <label key={k} className="hj-radio"><input type="radio" name="hist-jobs" checked={form.jobMode === k} onChange={() => upd({ jobMode: k })} />{l}</label>
            ))}
          </div>
          {form.jobMode === 'pick' && (
            <div className="hj-filter-custom">
              <JobPicker value={null} onChange={(j) => j && !form.jobs.some((x) => x.job_number === j.job_number) && upd({ jobs: [...form.jobs, j] })} placeholder="Add a job" />
              <div className="chips-row">
                {form.jobs.map((j) => (
                  <button key={j.job_number} type="button" className="chip on" title="Remove" onClick={() => upd({ jobs: form.jobs.filter((x) => x.job_number !== j.job_number) })}>{j.job_number} {j.job_name} ×</button>
                ))}
              </div>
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
                <label key={k} className="hj-radio"><input type="radio" name="hist-foremen" checked={form.foremanMode === k} onChange={() => upd({ foremanMode: k })} />{l}</label>
              ))}
            </div>
            {form.foremanMode === 'pick' && (
              <div className="hj-filter-custom hj-check-list">
                {(names.rows || []).map((n) => (
                  <label key={n} className="hj-radio">
                    <input type="checkbox" checked={form.foremen.includes(n)} onChange={(e) => upd({ foremen: e.target.checked ? [...form.foremen, n] : form.foremen.filter((x) => x !== n) })} />{n}
                  </label>
                ))}
                {names.rows && !names.rows.length && <span className="muted small">No foremen with cards in these dates.</span>}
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
        <button type="submit" className="btn hj-btn primary hj-create">CREATE REPORT</button>
      </form>
      {ran && (
        <ReportSheet title={title}>
          <p className="hj-report-filters"><span>{niceDate(ran.f.from)} – {niceDate(ran.f.to)}</span></p>
          <CardHistory key={JSON.stringify(ran)} f={ran.f} onlyChanged={ran.changed} />
        </ReportSheet>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Time Card Status: where each card is (submitted, approved, sent to payroll)
// ---------------------------------------------------------------------------
export function TimeCardStatus({ title = 'Time Card Status' }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { options: [] } });
  const f = { ...toKit(v), scope: 'all' };
  const revisedOnly = (v.options || []).includes('revised');
  const st = useRows(() => fetchAll(() => common(db.from('v_card_summary').select('*'), f)
    .order('work_date', { ascending: false }).order('job_number').order('foreman_name')), [fkey(f)]);
  const rows = (st.rows || []).filter((r) => !revisedOnly || revisedSincePayroll(r));
  const when = (at, by) => (at ? <span title={personName(by)}>{niceTime(at)}</span> : '');
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: (r) => `${r.job_number} ${r.job_name || ''}`.trim() },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'shift', label: 'Shift', num: true },
    { key: 'status', label: 'Status', get: (r) => STATUS_LINE[r.status] || r.status, show: (r) => <span className="hj-status-cell"><StatusIcon status={r.status} size={13} label={false} />{STATUS_LINE[r.status] || r.status}</span> },
    { key: 'submitted_at', label: 'Submitted', show: (r) => when(r.submitted_at, r.submitted_by), csv: (r) => r.submitted_at },
    { key: 'approved_at', label: 'Approved', show: (r) => when(r.approved_at, r.approved_by), csv: (r) => r.approved_at },
    { key: 'sent_to_payroll_at', label: 'Sent to Payroll', show: (r) => when(r.sent_to_payroll_at), csv: (r) => r.sent_to_payroll_at },
    { key: 'revised', label: 'Revised Since Payroll', get: (r) => (revisedSincePayroll(r) ? 'Yes' : ''), show: (r) => (revisedSincePayroll(r) ? <span className="tag warn" title={`Changed ${niceTime(r.updated_at)}`}>Revised</span> : '') },
  ];
  const by = (s) => rows.filter((r) => r.status === s).length;
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit="time-card-status"
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.checks('options', 'Options', [['revised', 'Only time cards revised since being sent to payroll']])]}
    >
      <Loading st={st}>
        <Stats items={[['Time cards', rows.length], ['Pending', by('draft')], ['Submitted', by('submitted')], ['Approved', by('approved')], ['Sent to Payroll', by('sent_to_payroll')], ['Rejected', by('rejected')]]} />
        <ResultTable rows={rows} columns={columns} groupBy={(r) => niceDate(r.work_date)} name={`time_card_status_${f.from}_${f.to}`} empty={revisedOnly ? 'No time cards changed after they were sent to payroll.' : undefined} />
      </Loading>
    </ReportPage>
  );
}
