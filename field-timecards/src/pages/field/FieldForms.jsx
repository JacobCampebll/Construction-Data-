import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { niceDate } from '../../lib/dates.js';
import { recorderName, namesByEmail, easternDay } from '../../lib/safetyData.js';
import { formsByDate, formSent } from '../../lib/fieldSafety.js';
import { label } from '../../lib/safety.js';
import { FORM_KINDS } from '../../lib/fieldOps.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import { FormFill } from '../safety/forms.jsx';
import { Segmented } from './FieldPhotos.jsx';
import { NoJob } from './FieldCommon.jsx';
import { soft } from './safetyCommon.js';

const sameEmail = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const STATUS = [['all', 'All'], ['draft', 'Draft'], ['sent', 'Sent']];
const EMPTY = { status: 'all', template: '', from: '', to: '' };
export const filterCount = (v) => (v.status !== 'all' ? 1 : 0) + (v.template ? 1 : 0) + (v.from || v.to ? 1 : 0);

// The job's filled forms (not Project Controls items), with template names and recorder names.
export async function loadJobForms(job) {
  const [forms, templates, users] = await Promise.all([
    soft(db.from('safety_form').select('*').eq('job_number', job).order('work_date', { ascending: false }).limit(1000)),
    soft(db.from('safety_form_template').select('id,name,kind,version,fields,active')),
    soft(db.from('app_user').select('email,display_name').limit(2000)),
  ]);
  return { forms: forms.filter((r) => !r.answers?._pc), templates, names: namesByEmail(users) };
}

/*
 * Forms (HeavyJob): the job's forms grouped by day, newest first; each row the form's name,
 * "Last modified … by …" and ✓ Sent or Draft. Filter by status, form and dates; Edit deletes
 * your own drafts. + Add Form opens the grouped form list.
 */
export default function FieldForms() {
  const f = useField();
  const nav = useNavigate();
  const { profile, isOffice } = useSession();
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState(EMPTY);
  const [sheet, setSheet] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [err, setErr] = useState('');
  const jobNo = f.job?.job_number || '';
  useEffect(() => {
    let live = true;
    if (!jobNo) return undefined;
    loadJobForms(jobNo).then((d) => live && setData(d));
    return () => { live = false; };
  }, [jobNo, tick, f.refreshKey]);
  if (!jobNo) return <NoJob title="Forms" />;

  const me = profile?.email;
  const tById = Object.fromEntries((data?.templates || []).map((t) => [t.id, t]));
  const nameOf = (r) => tById[r.template_id]?.name || label(FORM_KINDS, r.kind);
  const visible = (data?.forms || []).filter((r) => r.status !== 'draft' || isOffice || sameEmail(r.submitted_by, me));
  const rows = visible.filter((r) => (filter.status === 'all' || (filter.status === 'sent' ? formSent(r) : r.status === 'draft'))
    && (!filter.template || r.template_id === filter.template)
    && (!filter.from || r.work_date >= filter.from) && (!filter.to || r.work_date <= filter.to));
  const mineDraft = (r) => r.status === 'draft' && (sameEmail(r.submitted_by, me) || isOffice);
  const n = filterCount(filter);

  async function removePicked() {
    const ids = rows.filter((r) => picked.has(r.id) && mineDraft(r)).map((r) => r.id);
    if (!ids.length || !window.confirm(`Delete ${ids.length} draft form${ids.length === 1 ? '' : 's'}?`)) return;
    setErr('');
    const { error } = await db.from('safety_form').delete().in('id', ids);
    if (error) setErr(friendly(error));
    setPicked(new Set()); setEditing(false); setTick((x) => x + 1);
  }

  return (
    <div className="fa-page fa-forms">
      <FieldPageHeader title={`Forms (${jobNo})`} actions={[
        { key: 'edit', label: editing ? 'Done' : 'Edit', onClick: () => { setEditing(!editing); setPicked(new Set()); } },
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
      ]} />
      <div className="fa-body">
        <div className="fa-list-tools">
          <button type="button" className="fa-link" onClick={() => nav('/field/forms/new')}><Icon name="plus" size={16} /> Add Form</button>
          <span className="fa-grow" />
          {editing && <button type="button" className="fa-link danger" disabled={!picked.size} onClick={removePicked}><Icon name="trash" size={16} /> Delete</button>}
          <button type="button" className="fa-link" onClick={() => setSheet(true)} aria-label={n ? `Filter, ${n} in use` : 'Filter'}>
            <Icon name="funnel" size={16} /> Filter{n ? <span className="fa-badge">{n}</span> : null}
          </button>
        </div>
        <ErrorNote error={err} />
        {!data ? <p className="fa-muted">Loading…</p> : !rows.length ? <p className="fa-empty">No Forms</p> : formsByDate(rows).map((g) => (
          <section key={g.date} className="fa-mgroup" aria-label={g.label}>
            <h2 className="fa-section-label">{g.label}</h2>
            <ul className="fa-list">
              {g.forms.map((r) => {
                const when = easternDay(r.updated_at || r.submitted_at || r.created_at) || r.work_date;
                const sel = picked.has(r.id);
                return (
                  <li key={r.id}>
                    <button type="button" className={`fa-row${sel ? ' on' : ''}`} aria-pressed={editing ? sel : undefined}
                      disabled={editing && !mineDraft(r)}
                      onClick={() => (editing ? setPicked((s) => { const x = new Set(s); if (x.has(r.id)) x.delete(r.id); else x.add(r.id); return x; }) : nav(`/field/forms/${r.id}`))}>
                      {editing && <span className={`fa-round-check${sel ? ' on' : ''}`} aria-hidden="true">{sel && <Icon name="check" size={16} />}</span>}
                      <span className="fa-row-label"><b>{nameOf(r)}</b><span className="fa-muted">Last modified {niceDate(when)} by {recorderName(r.submitted_by, data.names)}</span></span>
                      {formSent(r) ? <span className="fa-ok"><Icon name="check" size={16} /> Sent</span> : <span className="fa-draft">Draft</span>}
                      {!editing && <Icon name="right" size={18} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {sheet && (
        <FieldSheet title="Filter" onClose={() => setSheet(false)} actions={<button type="button" className="fa-link" onClick={() => setFilter(EMPTY)}>Clear</button>}>
          <div className="fa-group">
            <div className="fa-group-col"><span>Status</span><Segmented label="Status" options={STATUS} value={filter.status} onChange={(status) => setFilter({ ...filter, status })} /></div>
            <label className="fa-group-col"><span>Template</span>
              <select value={filter.template} onChange={(e) => setFilter({ ...filter, template: e.target.value })}>
                <option value="">All forms</option>
                {(data?.templates || []).filter((t) => visible.some((r) => r.template_id === t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <label className="fa-group-col"><span>From</span><input type="date" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} /></label>
            <label className="fa-group-col"><span>To</span><input type="date" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} /></label>
          </div>
        </FieldSheet>
      )}
    </div>
  );
}

// The signed-in person, as FormFill wants it.
export function useFormMe() {
  const { profile, isOffice } = useSession();
  const caps = useMyCapabilities();
  return { isOffice, isSafety: caps.isSafety, email: profile?.email || '' };
}

// One filled form (/field/forms/:id): the existing FormFill under a "< Forms" header.
export function FieldFormView() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const me = useFormMe();
  const [data, setData] = useState(null);
  const backTo = sp.get('from') === 'inspections' ? '/field/inspections' : '/field/forms';
  useEffect(() => {
    let live = true;
    (async () => {
      const { data: form } = await db.from('safety_form').select('*').eq('id', id).maybeSingle();
      const { data: t } = form ? await db.from('safety_form_template').select('*').eq('id', form.template_id).maybeSingle() : { data: null };
      if (live) setData({ form: form || null, template: t || null });
    })().catch(() => live && setData({ form: null, template: null }));
    return () => { live = false; };
  }, [id]);
  const title = data?.template?.name || 'Form';
  return (
    <div className="fa-page fa-formfill">
      <FieldPageHeader back={{ label: backTo.endsWith('inspections') ? 'Inspections' : 'Forms', to: backTo }} title={title} />
      <div className="fa-body">
        {!data ? <p className="fa-muted">Loading…</p> : !data.form ? <p className="fa-muted">This form was not found.</p>
          : <FormFill template={data.template} form={data.form} me={me} onBack={() => nav(backTo)} />}
      </div>
    </div>
  );
}
