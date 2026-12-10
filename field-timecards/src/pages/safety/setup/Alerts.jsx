import { useState } from 'react';
import { db, friendly } from '../../../lib/supabase.js';
import { useLoad, ErrorNote, Modal } from '../../../components/ui.jsx';
import DataGrid from '../../../components/hj/DataGrid.jsx';
import Icon from '../../../components/hj/Icon.jsx';
import { PickLink } from '../../../components/hj/HistoryFilters.jsx';
import { isRealEmail } from '../../../lib/people.js';
import {
  ALERTS_KEY, ALERT_KINDS, CARRIERS, carrierDomain, formatPhone, recipientErrors, newId, upsertEntry, removeEntry,
} from '../../../lib/safetyAlerts.js';
import { SafetyPage, useEmployees, useJobs } from '../common.jsx';

async function loadRecipients() {
  const { data, error } = await db.from('setting').select('key,value').eq('key', ALERTS_KEY).maybeSingle();
  if (error) throw error;
  return Array.isArray(data?.value) ? data.value : [];
}
// Read the latest list, change it, and write the whole list back (other settings untouched).
async function saveRecipients(change) {
  const next = change(await loadRecipients());
  const { error } = await db.from('setting').upsert({ key: ALERTS_KEY, value: next }, { onConflict: 'key' });
  if (error) throw error;
  return next;
}

const BLANK = {
  first_name: '', last_name: '', email: '', email_on: false, phone: '', sms_on: false, carrier: 'AT&T', sms_domain: '',
  jobs: 'all', alerts: { near_miss: false, incident: false, inspection: false, observation: false },
};
const tick = (on) => (on ? <span className="sf-ok" aria-label="Yes">✔</span> : '');

// Safety › Setup › Alerts (admins). Separate from Project Controls › Alerts.
export default function SafetyAlerts() {
  const list = useLoad(loadRecipients, []);
  const [editing, setEditing] = useState(null);
  const [err, setErr] = useState('');
  async function remove(r) {
    if (!window.confirm(`Delete ${r.first_name} ${r.last_name}?`)) return;
    setErr('');
    try { await saveRecipients((l) => removeEntry(l, r.id)); list.reload(); } catch (e) { setErr(friendly(e)); }
  }
  const cols = [
    { key: 'first_name', label: 'First Name' },
    { key: 'last_name', label: 'Last Name' },
    { key: 'email', label: 'Email', get: (r) => (r.email_on ? r.email : r.email || '') },
    { key: 'phone', label: 'Phone', get: (r) => formatPhone(r.phone) },
    { key: 'incident', label: 'Incident Alerts', get: (r) => (r.alerts?.incident ? 'Yes' : ''), render: (r) => tick(r.alerts?.incident) },
    { key: 'near_miss', label: 'Near Miss Alerts', get: (r) => (r.alerts?.near_miss ? 'Yes' : ''), render: (r) => tick(r.alerts?.near_miss) },
    { key: 'observation', label: 'Observation Alerts', get: (r) => (r.alerts?.observation ? 'Yes' : ''), render: (r) => tick(r.alerts?.observation) },
    { key: 'inspection', label: 'Inspection Alerts', get: (r) => (r.alerts?.inspection ? 'Yes' : ''), render: (r) => tick(r.alerts?.inspection) },
    {
      key: 'actions', label: '', sortable: false, get: () => '',
      render: (r) => (
        <span className="sf-row-actions">
          <button type="button" className="hj-link-btn" onClick={() => setEditing(r)}><Icon name="pencil" size={11} /> Edit</button>
          <button type="button" className="hj-link-btn sf-del" onClick={() => remove(r)}><Icon name="trash" size={11} /> Delete</button>
        </span>
      ),
    },
  ];
  return (
    <SafetyPage title="Alerts">
      <div><button type="button" className="btn hj-btn run" onClick={() => setEditing({ ...BLANK })}><Icon name="plus" size={12} /> New Recipient</button></div>
      <ErrorNote error={err || list.error} />
      <section className="sf-history sf-alerts-card" aria-label="Recipients">
        <DataGrid className="sf-history-grid" columns={cols} rows={list.data || []} loading={list.loading} hideToolbar filterRow={false}
          paging={{ pageSize: 10, sizes: [10, 25, 50, 100], always: true, hcss: true }} initialSort={{ key: 'first_name', dir: 'asc' }}
          emptyText="No data available in table" />
        <p className="small muted sf-card-foot">Recipients are saved. Automatic alert sending is not set up yet.</p>
      </section>
      {editing && (
        <RecipientModal start={editing} onClose={() => setEditing(null)}
          onSave={async (r) => { await saveRecipients((l) => upsertEntry(l, r)); setEditing(null); list.reload(); }} />
      )}
    </SafetyPage>
  );
}

export function RecipientModal({ start, onClose, onSave }) {
  const [r, setR] = useState(() => ({ ...BLANK, ...start, alerts: { ...BLANK.alerts, ...(start.alerts || {}) } }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const emps = useEmployees();
  const jobs = useJobs(Array.isArray(r.jobs) ? r.jobs : []);
  const set = (patch) => setR((x) => ({ ...x, ...patch }));
  const editing = Boolean(start.id);
  const named = r.first_name.trim() && r.last_name.trim();
  const q = r.first_name.trim().toLowerCase();
  const matches = q.length >= 1 ? (emps.data || []).filter((e) => `${e.first_name || ''} ${e.last_name || ''}`.toLowerCase().includes(q)).slice(0, 8) : [];
  const smsDomain = r.carrier === 'Other' ? r.sms_domain : carrierDomain(r.carrier);

  function pickEmployee(e) {
    set({
      first_name: e.first_name || '', last_name: e.last_name || '',
      ...(isRealEmail(e.email) ? { email: e.email } : {}), ...(e.phone ? { phone: formatPhone(e.phone) } : {}),
    });
    setSuggest(false);
  }
  async function save() {
    const errs = recipientErrors(r);
    if (errs.length) { setErr(errs[0]); return; }
    setErr(''); setBusy(true);
    try {
      await onSave({
        ...r, id: r.id || newId(), first_name: r.first_name.trim(), last_name: r.last_name.trim(), email: r.email.trim(),
        phone: formatPhone(r.phone), sms_domain: smsDomain, updated_at: new Date().toISOString(),
      });
    } catch (e) { setErr(friendly(e)); setBusy(false); }
  }

  return (
    <Modal title={editing ? 'Edit Recipient' : 'Add New Recipient'} onClose={onClose} className="sf-modal sf-recipient">
      <div className="sf-form-grid">
        <label className="sf-suggest">First Name <span className="sf-req">*</span>
          <input aria-label="First Name" value={r.first_name} autoComplete="off"
            onChange={(e) => { set({ first_name: e.target.value }); setSuggest(true); }} onBlur={() => setTimeout(() => setSuggest(false), 150)} />
          {suggest && matches.length > 0 && (
            <ul className="sf-suggest-list" role="listbox" aria-label="Employees">
              {matches.map((e) => (
                <li key={e.id} role="option" aria-selected="false"><button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => pickEmployee(e)}>{e.first_name} {e.last_name}</button></li>
              ))}
            </ul>
          )}
        </label>
        <label>Last Name <span className="sf-req">*</span><input aria-label="Last Name" value={r.last_name} onChange={(e) => set({ last_name: e.target.value })} /></label>
      </div>
      <h3 className="sf-modal-section"><Icon name="bell" size={13} /> Alert by</h3>
      <div className="sf-alert-by">
        <label className="hj-radio"><input type="checkbox" checked={r.email_on} onChange={(e) => set({ email_on: e.target.checked })} />E-mail</label>
        <input type="email" aria-label="E-mail" placeholder="name@theallen.com" value={r.email} disabled={!r.email_on} onChange={(e) => set({ email: e.target.value })} />
        <label className="hj-radio"><input type="checkbox" checked={r.sms_on} onChange={(e) => set({ sms_on: e.target.checked })} />Text (SMS)</label>
        <input type="tel" aria-label="Text (SMS)" placeholder="(859) 555-0100" value={r.phone} disabled={!r.sms_on} onChange={(e) => set({ phone: e.target.value })} onBlur={() => set({ phone: formatPhone(r.phone) })} />
      </div>
      <div className="sf-form-grid sf-carrier">
        <label>Carrier
          <select aria-label="Carrier" value={r.carrier} disabled={!r.sms_on} onChange={(e) => set({ carrier: e.target.value })}>
            {CARRIERS.map(([c]) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <span className="sf-at">@</span>
        <label>E-mail-to-SMS Address
          <input aria-label="E-mail-to-SMS Address" value={smsDomain} readOnly={r.carrier !== 'Other'} disabled={!r.sms_on}
            placeholder={r.carrier === 'Other' ? 'carrier address' : ''} onChange={(e) => set({ sms_domain: e.target.value })} />
        </label>
      </div>
      <h3 className="sf-modal-section"><Icon name="setup" size={13} /> Alert Settings</h3>
      <div className="sf-kvrow">Set alerts for:
        <select aria-label="Set alerts for" className="sf-link-select" value={r.jobs === 'all' ? 'all' : 'some'} onChange={(e) => set({ jobs: e.target.value === 'all' ? 'all' : [] })}>
          <option value="all">All Jobs</option><option value="some">Selected jobs…</option>
        </select>
        {r.jobs !== 'all' && <PickLink label="Jobs" options={jobs.options} value={r.jobs} onChange={(v) => set({ jobs: v })} />}
      </div>
      <div className="sf-kvrow">Alert me for:
        {ALERT_KINDS.map(([k, l]) => (
          <label key={k} className="hj-radio"><input type="checkbox" checked={!!r.alerts[k]} onChange={(e) => set({ alerts: { ...r.alerts, [k]: e.target.checked } })} />{l}</label>
        ))}
      </div>
      <ErrorNote error={err} />
      <div className="sf-modal-foot">
        <button type="button" className="hj-link-btn sf-test-alert" disabled title="Alert sending isn't set up yet.">Send Test Alert</button>
        <span className="hj-grow" />
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
        <button type="button" className="btn hj-btn run" disabled={!named || busy} onClick={save}><Icon name="check" size={12} /> Save</button>
      </div>
    </Modal>
  );
}
