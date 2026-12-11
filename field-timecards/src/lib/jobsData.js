// Shared job-list helpers. PostgREST answers at most 1,000 rows a request whatever .limit()
// asks for, so every full job list is read in pages with .range().

export const PAGE_SIZE = 1000;

/*
 * Read every row of a query in pages of `pageSize` until a page comes back short.
 * make(): builds a fresh query each call (a Supabase builder can only run once).
 * max: safety stop so a misbehaving endpoint can never loop forever.
 */
export async function fetchAllPages(make, { pageSize = PAGE_SIZE, max = 100000 } = {}) {
  const out = [];
  for (let from = 0; from < max; from += pageSize) {
    const { data, error } = await make().range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = data || [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

const norm = (x) => String(x ?? '').toLowerCase();

// Case-insensitive substring match on job code or description (name).
export function matchesJob(job, q) {
  const s = norm(String(q ?? '').trim());
  if (!s) return true;
  return norm(job?.job_number).includes(s) || norm(job?.job_name).includes(s);
}

export const filterJobs = (jobs, q) => (jobs || []).filter((j) => matchesJob(j, q));

// PostgREST .or() filter for a server-side search on code and description.
// Characters that would break the filter syntax (, ( ) " %) and wildcards are dropped.
export function jobSearchOr(q) {
  const s = String(q ?? '').trim().replace(/[%,()"*\\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return `job_number.ilike.%${s}%,job_name.ilike.%${s}%`;
}

// Server-side search over every job (code or description), read in pages.
export async function searchJobs(db, q, { columns = 'job_number,job_name', pageSize = PAGE_SIZE } = {}) {
  const or = jobSearchOr(q);
  return fetchAllPages(() => {
    let query = db.from('v_jobs').select(columns);
    if (or) query = query.or(or);
    return query.order('job_number');
  }, { pageSize });
}

// "CODE: Description", or just "CODE" when the description is blank (no trailing colon).
export function jobHeading(code, description) {
  const c = String(code ?? '').trim();
  const d = String(description ?? '').trim();
  if (!c) return d;
  return d ? `${c}: ${d}` : c;
}

// "CODE — Description", or just "CODE" when the description is blank.
export function jobDashLabel(code, description) {
  const c = String(code ?? '').trim();
  const d = String(description ?? '').trim();
  if (!c) return d;
  return d ? `${c} — ${d}` : c;
}
