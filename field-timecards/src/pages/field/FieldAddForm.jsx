import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { FORM_KINDS } from '../../lib/fieldOps.js';
import { getSetupValue, putSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';
import { isPcTemplate } from '../../lib/projectControls.js';
import { templateGroups, INSPECTION_KINDS, FORM_GROUPS_KEY } from '../../lib/fieldSafety.js';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import { FormFill } from '../safety/forms.jsx';
import { useFormMe } from './FieldForms.jsx';
import { soft } from './safetyCommon.js';

/*
 * Add Form (HeavyJob): search, Filter by kind, and the active forms grouped by the office's
 * group names (Allenco, Production Forms, Quarry …), else by kind (FB-FORMGROUP).
 * ?template=id opens that form new for the job and day; ?inspect=1 lists inspection kinds only;
 * ?equipment=no (from a scanned QR) notes the unit on the new form.
 */
export default function FieldAddForm() {
  const f = useField();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { isOffice, settings } = useSession();
  const me = useFormMe();
  const [templates, setTemplates] = useState(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [sheet, setSheet] = useState(null);
  const [groups, setGroups] = useState(() => getSetupValue(settings, FORM_GROUPS_KEY, {}) || {});
  const inspect = sp.get('inspect') === '1';
  const equipment = sp.get('equipment') || '';
  const tplId = sp.get('template');
  const back = inspect ? { label: 'Inspections', to: '/field/inspections' } : { label: 'Forms', to: '/field/forms' };

  useEffect(() => {
    let live = true;
    soft(db.from('safety_form_template').select('*').order('name')).then((r) => live && setTemplates(r.filter((t) => !isPcTemplate(t))));
    return () => { live = false; };
  }, []);
  const list = useMemo(() => templateGroups(templates || [], groups, { q, kinds: kind ? [kind] : inspect ? INSPECTION_KINDS : null }), [templates, groups, q, kind, inspect]);

  if (tplId) {
    const t = (templates || []).find((x) => x.id === tplId);
    return (
      <div className="fa-page fa-formfill">
        <FieldPageHeader back={back} title={t?.name || 'New Form'} />
        <div className="fa-body">
          {equipment && <p className="fa-note">Equipment {equipment}</p>}
          {templates === null ? <p className="fa-muted">Loading…</p>
            : <FormFill template={t} form={null} job={f.job} me={me} initialAnswers={equipment ? { _equipment: equipment } : undefined}
              onBack={() => nav(back.to)} />}
        </div>
      </div>
    );
  }

  const open = (t) => { const n = new URLSearchParams(sp); n.set('template', t.id); setSp(n); };
  return (
    <div className="fa-page fa-addform">
      <FieldPageHeader back={back} title={inspect ? 'Add Inspection' : 'Add Form'} actions={[
        isOffice && { key: 'groups', label: 'Groups', icon: 'pencil', onClick: () => setSheet('groups') },
        { key: 'filter', label: kind ? 'Filter (1)' : 'Filter', icon: 'funnel', onClick: () => setSheet('filter') },
      ]} />
      <div className="fa-body">
        {equipment && <p className="fa-note">Pick the inspection for equipment {equipment}.</p>}
        <input type="search" className="fa-search" placeholder="Search" aria-label="Search forms" value={q} onChange={(e) => setQ(e.target.value)} />
        {templates === null ? <p className="fa-muted">Loading…</p> : !list.length ? (
          <p className="fa-empty">{templates.length ? 'No forms match' : 'No forms set up yet. The office or safety sets them up.'}</p>
        ) : list.map((g) => (
          <section key={g.group} className="fa-mgroup" aria-label={g.group}>
            <h2 className="fa-section-label">{g.group}</h2>
            <ul className="fa-list">
              {g.templates.map((t) => (
                <li key={t.id}>
                  <button type="button" className="fa-row" onClick={() => open(t)}>
                    <Icon name="file" size={20} /><span className="fa-row-label">{t.name}</span><Icon name="right" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {sheet === 'filter' && (
        <FieldSheet title="Filter" onClose={() => setSheet(null)}>
          <ul className="fa-list" aria-label="Kind">
            {[['', 'All kinds'], ...FORM_KINDS.filter(([k]) => !inspect || INSPECTION_KINDS.includes(k))].map(([k, l]) => (
              <li key={k || 'all'}>
                <button type="button" className={`fa-row${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setSheet(null); }}>
                  <span className="fa-row-label">{l}</span>{kind === k && <Icon name="check" size={18} />}
                </button>
              </li>
            ))}
          </ul>
        </FieldSheet>
      )}
      {sheet === 'groups' && <GroupsSheet templates={templates || []} groups={groups} onClose={() => setSheet(null)} onSaved={(g, local) => { setGroups(g); setSheet(null); f.notify(local ? LOCAL_NOTE : 'Form groups saved'); }} />}
    </div>
  );
}

// Office: name the group each form lists under (setting form_template_groups).
function GroupsSheet({ templates, groups, onSaved, onClose }) {
  const [v, setV] = useState({ ...groups });
  async function save() {
    const clean = Object.fromEntries(Object.entries(v).map(([k, g]) => [k, String(g || '').trim()]).filter(([, g]) => g));
    const putMany = async (values) => {
      const { error } = await db.from('setting').upsert(Object.entries(values).map(([key, value]) => ({ key, value })), { onConflict: 'key' });
      return !error;
    };
    const r = await putSetupValue(putMany, FORM_GROUPS_KEY, clean);
    onSaved(clean, r.local);
  }
  return (
    <FieldSheet title="Form Groups" onClose={onClose} actions={<button type="button" className="fa-link" onClick={save}>Save</button>}>
      <p className="fa-muted">Forms with no group list under their kind.</p>
      <datalist id="fa-group-names">{[...new Set(['Allenco', 'Production Forms', 'Quarry', ...Object.values(v).filter(Boolean)])].map((g) => <option key={g} value={g} />)}</datalist>
      <div className="fa-group">
        {templates.filter((t) => t.active !== false).map((t) => (
          <label key={t.id} className="fa-group-col"><span>{t.name}</span>
            <input list="fa-group-names" value={v[t.name] || ''} onChange={(e) => setV({ ...v, [t.name]: e.target.value })} placeholder="Group" />
          </label>
        ))}
      </div>
    </FieldSheet>
  );
}
