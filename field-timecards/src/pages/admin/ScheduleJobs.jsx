import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';

const STATE = {
  confirmed: ['Confirmed', 'tag ok-tag'],
  suggested: ['One match', 'tag'],
  choose: ['Pick one', 'tag warn'],
  no_match: ['No match', 'tag bad-tag'],
  not_a_job: ['Not a job', 'tag'],
};

// Match the crew schedule's job names to MMR job numbers. Confirm once; it applies to every day.
export default function ScheduleJobs() {
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [show, setShow] = useState('open');
  const [err, setErr] = useState('');
  const list = useLoad(async () => must(await db.from('v_crew_job_suggest').select('*').order('last_scheduled', { ascending: false }).order('crew_job_text')), []);

  async function save(row, patch) {
    setErr('');
    try {
      if (patch === null) must(await db.from('crew_job_link').delete().eq('crew_job', row.crew_job));
      else must(await db.from('crew_job_link').upsert({ crew_job: row.crew_job, job_number: null, not_a_job: false, ...patch }));
      list.reload();
    } catch (e) { setErr(friendly(e)); }
  }

  const s = q.trim().toLowerCase();
  const rows = (list.data || []).filter((r) => (s ? String(r.crew_job_text || r.crew_job).toLowerCase().includes(s) : show === 'all' || !['confirmed', 'not_a_job'].includes(r.match_state)));

  return (
    <section className="panel stack">
      <p className="muted small">
        The crew schedule names jobs in shorthand. Each name is matched to MMR jobs by its words. Confirm the right job once and it is used for
        every day that name appears: the Time card status report, and the job choices when a card is started.
      </p>
      <div className="filter-row">
        <div className="seg">
          <button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>Needs a look</button>
          <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>All</button>
        </div>
        <input type="search" className="grow" placeholder="Find a schedule name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorNote error={err || list.error} />
      {list.loading ? <Spinner /> : rows.length === 0 ? <p className="muted">{s ? 'No schedule name matches that search.' : 'Every schedule name is matched.'}</p> : (
        <div className="grid-scroll">
          <table className="data">
            <thead><tr><th>Schedule name</th><th>Last on schedule</th><th>State</th><th>Job</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => <LinkRow key={r.crew_job} row={r} onSave={(p) => save(r, p)} />)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LinkRow({ row, onSave }) {
  const [other, setOther] = useState(false);
  const [label, cls] = STATE[row.match_state] || [row.match_state, 'tag'];
  const current = row.linked_job_number || (row.match_state === 'suggested' ? row.job_number : '');
  return (
    <tr>
      <td><b>{row.crew_job_text}</b>{row.superintendent_codes?.length ? <span className="muted small"> · {row.superintendent_codes.join(', ')}</span> : null}</td>
      <td className="nowrap small">{niceDate(row.last_scheduled)} <span className="muted">({row.times_scheduled}×)</span></td>
      <td><span className={cls}>{label}</span></td>
      <td style={{ minWidth: 260 }}>
        {other ? (
          <JobPicker value={null} onChange={(j) => { setOther(false); onSave({ job_number: j.job_number }); }} placeholder="Any job number or name" autoFocus />
        ) : row.not_a_job ? <span className="muted">Shop, PTO or other non-job day</span> : (
          <select value={current || ''} onChange={(e) => {
            const v = e.target.value;
            if (v === '__other') setOther(true);
            else if (v === '__none') onSave({ not_a_job: true });
            else if (v) onSave({ job_number: v });
          }}>
            <option value="">{(row.suggestions || []).length ? 'Choose the job…' : 'No suggestions'}</option>
            {(row.suggestions || []).map((s) => <option key={s.job_number} value={s.job_number}>{s.job_number} · {s.job_name}{s.customer ? ` (${s.customer})` : ''}</option>)}
            {row.linked_job_number && !(row.suggestions || []).some((s) => s.job_number === row.linked_job_number) && (
              <option value={row.linked_job_number}>{row.linked_job_number} · {row.linked_job_name}</option>
            )}
            <option value="__other">Other job…</option>
            <option value="__none">Not a job (shop, PTO…)</option>
          </select>
        )}
      </td>
      <td className="nowrap">
        {row.match_state === 'suggested' && <button className="btn small" onClick={() => onSave({ job_number: row.job_number })}>Confirm</button>}
        {(row.linked_job_number || row.not_a_job) && <button className="btn small ghost" onClick={() => onSave(null)}>Undo</button>}
      </td>
    </tr>
  );
}
