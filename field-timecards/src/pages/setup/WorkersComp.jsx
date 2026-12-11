import { useEffect, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { toCsv, download } from '../../lib/csv.js';
import SetupList from '../../components/hj/SetupList.jsx';
import RateSaveBar from '../../components/hj/RateSaveBar.jsx';
import { RATE_TABLES, EditRow, ImportCsv } from '../Admin.jsx';
import { numOrNull } from './rateSetData.js';

const COLS = 'id,code,description,rate_per_100,active,source,external_id,synced_at,effective_date';
export const WC_DATE_LABEL = 'These rates are effective';

// The date shown in the footer: the latest effective_date of the active rows.
export function latestEffective(rows = []) {
  return rows.filter((r) => r.active !== false && r.effective_date).map((r) => String(r.effective_date).slice(0, 10)).sort().pop() || '';
}
const pct = (v) => (v == null || v === '' ? '' : `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} %`);

/*
 * Setup › Employees › Workers' Comp (D10, HeavyJob 10): DataTables list, ✎ Edit makes a row's
 * Rate editable in place; the footer reads "These rates are effective [date]" and Save writes the
 * changed rates and that date (workers_comp.effective_date). FB-WC: without the column the date
 * is hidden and only rates are saved.
 */
export default function WorkersComp() {
  const cfg = RATE_TABLES.workers_comp;
  const [editing, setEditing] = useState(() => new Set());
  const [edits, setEdits] = useState({});
  const [date, setDate] = useState('');
  const [modal, setModal] = useState(null);
  const [importing, setImporting] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [saving, setSaving] = useState(false);
  const data = useLoad(async () => {
    const first = await db.from('workers_comp').select(COLS).order('code');
    if (first.error && /effective_date/i.test(String(first.error.message || first.error))) {
      return { rows: must(await db.from('workers_comp').select('*').order('code')), noDate: true };
    }
    return { rows: must(first), noDate: false };
  }, []);
  const rows = data.data?.rows || [];
  const noDate = Boolean(data.data?.noDate);
  useEffect(() => { if (data.data) setDate(latestEffective(data.data.rows)); }, [data.data]);

  const val = (r) => (r.id in edits ? edits[r.id] : r.rate_per_100 ?? '');
  const columns = [
    { key: 'code', label: 'Code', render: (r) => <button type="button" className="hj-link-btn" onClick={() => setModal(r)}>{r.code}</button> },
    { key: 'description', label: 'Description' },
    { key: 'method', label: 'Method of Calculation', get: () => 'Base Wages' },
    {
      key: 'rate_per_100', label: 'Rate', num: true, get: (r) => numOrNull(val(r)),
      render: (r) => (editing.has(r.id) ? (
        <span className="hj-pct-input">
          <input type="number" min="0" step="0.0001" className="hj-rate-input" aria-label={`Rate for ${r.code}`} value={val(r)}
            onChange={(e) => { setOk(''); setEdits((x) => ({ ...x, [r.id]: e.target.value })); }} /> %
        </span>
      ) : pct(r.rate_per_100)),
    },
  ];
  const dirty = Object.entries(edits).some(([id, v]) => numOrNull(v) !== numOrNull(rows.find((r) => r.id === id)?.rate_per_100));

  function cancel() { setEditing(new Set()); setEdits({}); setErr(''); setOk(''); setDate(latestEffective(rows)); }

  async function save() {
    setSaving(true); setErr(''); setOk('');
    const changed = Object.entries(edits).filter(([id, v]) => numOrNull(v) != null && numOrNull(v) !== numOrNull(rows.find((r) => r.id === id)?.rate_per_100));
    const res = await Promise.all(changed.map(([id, v]) => db.from('workers_comp')
      .update(noDate ? { rate_per_100: numOrNull(v) } : { rate_per_100: numOrNull(v), effective_date: date || null }).eq('id', id)));
    setSaving(false);
    const bad = res.find((r) => r.error);
    if (bad) { setErr(friendly(bad.error)); return; }
    setEditing(new Set()); setEdits({}); setOk('Saved.');
    data.reload();
  }

  function template() {
    download('workers_comp_template.csv', toCsv([], [...cfg.fields.map((f) => ({ label: f.csv || f.k })), { label: 'external_id' }]));
  }

  return (
    <SetupList
      noun="Workers' Comp" plural="Workers' Comp" variant="datatables"
      onAdd={() => setModal({})} onImport={() => setImporting(true)} onTemplate={template}
      columns={columns} rows={rows} loading={data.loading} error={data.error}
      rowClassName={(r) => [r.active === false ? 'dim' : '', editing.has(r.id) ? 'editing' : ''].filter(Boolean).join(' ')}
      rowAction={{ label: 'Edit', icon: 'pencil', onClick: (r) => setEditing((s) => new Set(s).add(r.id)) }}
      initialSort={{ key: 'code', dir: 'asc' }}
      help={cfg.help}
    >
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
      <RateSaveBar
        dirty={dirty} date={date} saving={saving} onSave={save} onCancel={cancel}
        onDate={noDate ? undefined : setDate} needDate={!noDate} dateLabel={WC_DATE_LABEL}
      />
      {modal && <EditRow name="workers_comp" cfg={cfg} row={modal} refs={{}} onClose={() => setModal(null)} onSaved={() => { setModal(null); data.reload(); }} />}
      {importing && <ImportCsv name="workers_comp" cfg={cfg} onClose={() => setImporting(false)} onDone={data.reload} />}
    </SetupList>
  );
}
