import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { niceDate, today } from '../../lib/dates.js';
import { useLoad } from '../../components/ui.jsx';
import SetupList from '../../components/hj/SetupList.jsx';
import FilterStrip from '../../components/hj/FilterStrip.jsx';
import { jobTagsText } from '../Admin.jsx';
import { loadFilterGroups, filterGroupValues, jobsForFilter } from '../../lib/setupFilters.js';
import { jobExtras, readJobView, saveJobView, soft, jobSetupMap, JOB_SETUP_KEY, JOB_SETUP_TABLE } from './jobData.js';

const day = (v) => (v ? niceDate(v) : '');

// Beta columns (HeavyJob 02): Code, Created Date, Description, Address band, Rate Set band,
// Accounting band. The Monday Morning Report columns stay under Show/Hide Columns.
export function betaColumns(ex) {
  const x = (j) => ex.of(j.job_number);
  return [
    { key: 'job_number', label: 'Code', keyCol: true, render: (j) => <b>{j.job_number}</b> },
    { key: 'created', label: 'Created Date', get: (j) => x(j).created, render: (j) => day(x(j).created) },
    { key: 'job_name', label: 'Description' },
    { key: 'address1', label: 'Address 1', band: 'Address', get: (j) => x(j).address1 },
    { key: 'address2', label: 'Address 2', band: 'Address', get: () => '', title: 'Not stored in TACCon yet' },
    { key: 'city', label: 'City', band: 'Address', get: (j) => x(j).city },
    { key: 'state', label: 'State', band: 'Address', get: () => '', title: 'Not stored in TACCon yet' },
    { key: 'zip', label: 'Zip', band: 'Address', get: () => '', title: 'Not stored in TACCon yet' },
    { key: 'equipment_set', label: 'Equipment Rate Set', band: 'Rate Set', filterSelect: true, get: (j) => x(j).equipmentSet },
    { key: 'employee_set', label: 'Employee Rate Set', band: 'Rate Set', filterSelect: true, get: (j) => x(j).employeeSet },
    { key: 'tm_equipment_set', label: 'Equipment T&M Rate Set', band: 'Rate Set', filterSelect: true, get: (j) => x(j).tmEquipment },
    { key: 'tm_employee_set', label: 'Employee T&M Rate Set', band: 'Rate Set', filterSelect: true, get: (j) => x(j).tmLabor },
    { key: 'accounting_code', label: 'Accounting Code', band: 'Accounting', get: (j) => j.job_number, render: (j) => <span title="Viewpoint job number">{j.job_number}</span> },
    ...classicColumns().slice(2).map((c) => ({ ...c, hidden: true })),
  ];
}

// Classic: today's Monday Morning Report columns.
export function classicColumns() {
  return [
    { key: 'job_number', label: 'Job', keyCol: true, render: (j) => <b>{j.job_number}</b> },
    { key: 'job_name', label: 'Name' },
    { key: 'customer', label: 'Customer' },
    { key: 'superintendent', label: 'Superintendent' },
    { key: 'pm', label: 'PM' },
    { key: 'last_scheduled', label: 'Last Scheduled', get: (j) => j.last_scheduled || '', render: (j) => day(j.last_scheduled) },
    { key: 'completion_date', label: 'Completion', get: (j) => j.completion_date || '', render: (j) => day(j.completion_date) },
  ];
}

// The setup-filter cell: pick a group, then one of its values (C4).
function SetupFilterPop({ groups, sel, onPick, close }) {
  const [gid, setGid] = useState(sel?.group || groups[0]?.id || '');
  const g = groups.find((x) => x.id === gid);
  return (
    <fieldset className="hj-pop-checks" aria-label="Setup filters">
      {groups.length === 0 ? <p className="muted small">No setup filters yet. Add them in Setup › Jobs › Setup Filters.</p> : (
        <>
          <label>Filter
            <select aria-label="Setup filter group" value={gid} onChange={(e) => setGid(e.target.value)}>
              {groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          {g && filterGroupValues(g.items).map((v) => (
            <label key={v.label} className="check">
              <input type="radio" name="setup-filter-value" checked={sel?.group === g.id && sel?.label === v.label} onChange={() => { onPick({ group: g.id, label: v.label }); close(); }} />
              {v.label} <span className="muted small">({v.values.length})</span>
            </label>
          ))}
        </>
      )}
      {sel && <button type="button" className="hj-link-btn" onClick={() => { onPick(null); close(); }}>All jobs</button>}
    </fieldset>
  );
}

// Setup → Jobs → Job List. Jobs are read only here: the Monday Morning Report jobs (updated weekly).
export default function JobList() {
  const nav = useNavigate();
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [status, setStatus] = useState('active');
  const [tagIds, setTagIds] = useState([]);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState(readJobView);
  const [filterSel, setFilterSel] = useState(null);
  const tags = useLoad(async () => must(await db.from('tag').select('id,name').eq('active', true).in('applies_to', ['any', 'job']).order('name')), []);
  const groups = useLoad(() => loadFilterGroups(db, 'job'), []);
  const extras = useLoad(async () => {
    const [codes, locs, rsj, sets, sheets, settingRows, setupRows] = await Promise.all([
      soft(db.from('cost_code').select('job_number,created_at').order('created_at').limit(20000)),
      soft(db.from('job_location').select('job_number,kind,road_name,route_number,city,sort').eq('kind', 'job').order('sort')),
      soft(db.from('rate_set_job').select('job_number,rate_set_id,effective_from').order('effective_from')),
      soft(db.from('rate_set').select('id,name')),
      soft(db.from('tm_rate_sheet').select('id,name')),
      soft(db.from('setting').select('key,value').in('key', [JOB_SETUP_KEY, 'default_labor_rate_set', 'default_equipment_rate_set'])),
      soft(db.from(JOB_SETUP_TABLE).select('*').limit(20000)),
    ]);
    const settings = Object.fromEntries((settingRows || []).map((r) => [r.key, r.value]));
    // Per-job setup from field.job_setup; the old setting only fills jobs with no row yet.
    const setups = jobSetupMap(setupRows || [], settings[JOB_SETUP_KEY]);
    return jobExtras({ codes, locs, rsj, sets, sheets, settings, setups }, today());
  }, []);
  useEffect(() => {
    const t = setTimeout(async () => {
      setErr('');
      try {
        const tagged = tagIds.length ? [...new Set(must(await db.from('job_tag').select('job_number').in('tag_id', tagIds)).map((r) => r.job_number))] : null;
        const s = q.trim().replace(/[%,()]/g, ' ');
        setRows(await fetchAllPages(() => {
          let qq = db.from('v_jobs').select('*').eq('on_monday_report', true).order('job_number');
          if (s) qq = qq.or(`job_number.ilike.%${s}%,job_name.ilike.%${s}%,customer.ilike.%${s}%`);
          if (status === 'scheduled') qq = qq.not('last_scheduled', 'is', null);
          if (tagged) qq = qq.in('job_number', tagged.length ? tagged : ['(none)']);
          return qq;
        }));
      } catch (e) { setErr(friendly(e)); setRows([]); }
    }, 200);
    return () => clearTimeout(t);
  }, [q, status, tagIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const ex = extras.data || jobExtras({}, today());
  const columns = useMemo(() => (view === 'beta' ? betaColumns(ex) : classicColumns()), [view, ex]);
  const groupList = groups.data;
  const pickedGroup = filterSel && (groupList || []).find((g) => g.id === filterSel.group);
  const allowed = pickedGroup ? new Set(jobsForFilter(pickedGroup, filterSel.label)) : null;
  const shown = (rows || []).filter((j) => !allowed || allowed.has(j.job_number));
  const tagName = jobTagsText(tags.data || [], tagIds, '');
  const toggleTag = (id) => setTagIds(tagIds.includes(id) ? tagIds.filter((x) => x !== id) : [...tagIds, id]);
  const flip = (beta) => { const v = beta ? 'beta' : 'classic'; setView(v); saveJobView(v); };
  const cells = [
    { key: 'status', label: 'JOB STATUS', value: (
      <select aria-label="Job status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="active">Active</option><option value="scheduled">On the crew schedule</option>
      </select>
    ) },
    { key: 'tags', label: 'JOB TAGS', value: jobTagsText(tags.data || [], tagIds), title: 'Pick job tags', popover: (
      <fieldset className="hj-pop-checks" aria-label="Job tags">
        {(tags.data || []).length === 0 && <p className="muted small">No job tags yet.</p>}
        {(tags.data || []).map((t) => (
          <label key={t.id} className="check"><input type="checkbox" checked={tagIds.includes(t.id)} onChange={() => toggleTag(t.id)} /> {t.name}</label>
        ))}
        {tagIds.length > 0 && <button type="button" className="hj-link-btn" onClick={() => setTagIds([])}>Clear tags</button>}
      </fieldset>
    ) },
  ];
  // Hidden when the filter tables are missing or refused (groups.data === null).
  if (Array.isArray(groupList)) {
    cells.push({
      key: 'setup-filters', label: 'SETUP FILTERS', title: 'Pick a setup filter',
      value: pickedGroup ? `${pickedGroup.name}: ${filterSel.label}` : 'All',
      popover: (close) => <SetupFilterPop groups={groupList} sel={filterSel} onPick={setFilterSel} close={close} />,
    });
  }
  return (
    <SetupList
      key={view}
      variant="grid" noun="Job" plural="Jobs" activeFilter={false} columns={columns} rows={shown} loading={rows === null}
      error={err || tags.error} rowKey="job_number" exportName="jobs"
      onDetails={(j) => nav(`/setup/jobs/${encodeURIComponent(j.job_number)}`)}
      initialSort={{ key: 'job_number', dir: 'asc' }}
      headRight={(
        <label className="hj-view-switch">
          <span className={view === 'classic' ? 'on' : ''}>Classic</span>
          <input type="checkbox" role="switch" aria-label="Beta view" aria-checked={view === 'beta'} checked={view === 'beta'} onChange={(e) => flip(e.target.checked)} />
          <span className="hj-switch-track" aria-hidden="true" />
          <span className={view === 'beta' ? 'on' : ''}>Beta</span>
        </label>
      )}
      head={<FilterStrip className="hj-setup-strip" cells={cells} />}
      toolbar={<input className="hj-grid-search" type="search" aria-label="Search jobs" placeholder="Search job number or name" value={q} onChange={(e) => setQ(e.target.value)} />}
      notes={<p className="muted small">These are the Monday Morning Report jobs, updated weekly, so they are read only here. They are the jobs you can pick anywhere in the site{tagName ? `; showing jobs tagged ${tagName}` : ''}{pickedGroup ? `; showing ${pickedGroup.name}: ${filterSel.label}` : ''}. Open a job with the magnifier to set its rate sets, cost codes and tags.</p>}
    />
  );
}
