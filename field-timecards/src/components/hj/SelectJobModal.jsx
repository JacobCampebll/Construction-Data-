import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { today as todayFn } from '../../lib/dates.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import PickTableModal from './PickTableModal.jsx';

// Every job in v_jobs, sorted by code, loaded once per page load. Read 1,000 rows a page
// (the PostgREST cap) until a short page, so jobs past row 1,000 are listed too.
let allJobsCache = null;
export function loadAllJobs() {
  if (!allJobsCache) {
    allJobsCache = fetchAllPages(() => db.from('v_jobs').select('job_number,job_name,customer,completion_date').order('job_number'))
      .catch((e) => { allJobsCache = null; throw e; });
  }
  return allJobsCache;
}
export const resetAllJobs = () => { allJobsCache = null; };

// v_jobs has no status column: a past completion date reads as Completed.
export const jobStatus = (j, today = todayFn()) => (j?.completion_date && String(j.completion_date).slice(0, 10) < today ? 'Completed' : 'Active');

/*
 * "Select Job" modal. variant 'search' (Daily Digest): Code ▲ | Description with a Search box.
 * variant 'filters' (Quantities): Code ▲ | Description | Status with a Filter... row under the
 * headers and a numbered pager. Status is derived from completion_date (Active / Completed).
 * onPick({ job_number, job_name }). footLeft: extra link at the footer's left (All jobs).
 */
// multi: tick several jobs; onPick gets the list. values: job numbers ticked at the start.
// only: job numbers to list (Field App: the foreman's own jobs); null lists every job.
export default function SelectJobModal({ value, onPick, onClose, variant = 'search', footLeft = null, multi = false, values = [], only = null }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    loadAllJobs().then((r) => live && setRows(r), () => live && setErr("Couldn't load the job list. Check your connection and reopen."));
    return () => { live = false; };
  }, []);
  const filters = variant === 'filters';
  const onlyKey = only ? only.join('|') : null;
  const list = useMemo(() => (only ? (rows || []).filter((j) => only.includes(j.job_number)) : rows || []), [rows, onlyKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = [{ key: 'job_number', label: 'Code' }, { key: 'job_name', label: 'Description' }];
  if (filters) columns.push({ key: 'status', label: 'Status', text: (j) => jobStatus(j), render: (j) => jobStatus(j) });
  return (
    <PickTableModal
      title="Select Job" className={`hj-select-job${filters ? ' hj-select-job-filters' : ''}`}
      columns={columns} columnFilters={filters} pager={filters ? 'numbers' : 'input'}
      rows={list} loading={!rows && !err} error={err} rowKey={(j) => j.job_number} value={value || null}
      footLeft={footLeft}
      multi={multi} values={values}
      onCancel={onClose} onOk={(j) => onPick(multi ? j.map((x) => ({ job_number: x.job_number, job_name: x.job_name || '' })) : { job_number: j.job_number, job_name: j.job_name || '' })}
    />
  );
}
