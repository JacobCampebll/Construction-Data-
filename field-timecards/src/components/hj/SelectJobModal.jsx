import { useEffect, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { today as todayFn } from '../../lib/dates.js';
import PickTableModal from './PickTableModal.jsx';

// Every job in v_jobs, sorted by code, loaded once per page load.
let allJobsCache = null;
export function loadAllJobs() {
  if (!allJobsCache) {
    allJobsCache = db.from('v_jobs').select('job_number,job_name,customer,completion_date').order('job_number').limit(5000)
      .then(({ data, error }) => { if (error) { allJobsCache = null; throw error; } return data || []; });
  }
  return allJobsCache;
}
export const resetAllJobs = () => { allJobsCache = null; };

// v_jobs has no status column: a past completion date reads as Completed.
export const jobStatus = (j, today = todayFn()) => (j?.completion_date && String(j.completion_date).slice(0, 10) < today ? 'Completed' : 'Active');

/*
 * "Select Job" modal. variant 'search' (Daily Digest): Code ▲ | Description.
 * variant 'filters' (Quantities) adds an Active / Completed / All radio over the derived status.
 * onPick({ job_number, job_name }). footLeft: extra link at the footer's left (All jobs).
 */
export default function SelectJobModal({ value, onPick, onClose, variant = 'search', footLeft = null }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('Active');
  useEffect(() => {
    let live = true;
    loadAllJobs().then((r) => live && setRows(r), () => live && setErr("Couldn't load the job list. Check your connection and reopen."));
    return () => { live = false; };
  }, []);
  const list = variant === 'filters' && rows ? rows.filter((j) => status === 'All' || jobStatus(j) === status) : rows;
  const toolbar = variant === 'filters' ? (
    <div className="hj-pick-radios" role="radiogroup" aria-label="Job status">
      {['Active', 'Completed', 'All'].map((s) => (
        <label key={s} className="hj-radio"><input type="radio" name="job-status" checked={status === s} onChange={() => setStatus(s)} />{s}</label>
      ))}
    </div>
  ) : null;
  return (
    <PickTableModal
      title="Select Job" className="hj-select-job"
      columns={[{ key: 'job_number', label: 'Code' }, { key: 'job_name', label: 'Description' }]}
      rows={list || []} loading={!rows && !err} error={err} rowKey={(j) => j.job_number} value={value || null}
      toolbar={toolbar} footLeft={footLeft}
      onCancel={onClose} onOk={(j) => onPick({ job_number: j.job_number, job_name: j.job_name || '' })}
    />
  );
}
