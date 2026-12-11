import Icon from '../../components/hj/Icon.jsx';
import { q3, h2 } from '../reports/kit.jsx';
import { pushPref, pullPrefs } from '../../lib/userPrefs.js';

/*
 * The cost code table (HeavyJob's Progress and Planning grid). Order = the Show/Hide list:
 * the default columns first, then the hours and rate columns that start hidden.
 * Quantities print 3 decimals, hours 2, % Complete 2 with no % sign; rates 3.
 */
const txt = (key, label, extra = {}) => ({ key, label, filterOps: 'text', ...extra });
const num = (key, label, fmt, extra = {}) => ({ key, label, num: true, filterOps: 'number', render: (r) => fmt(r[key]), csv: (r) => fmt(r[key]), ...extra });

export function tableColumns(onEdit = () => {}) {
  return [
    txt('code', 'Cost Code', { chooser: false }),
    txt('description', 'Description', { render: (r) => <span className="qt-desc" title={r.description}>{r.description}</span> }),
    txt('unit', 'Unit'),
    num('budget_qty', 'Budgeted Quantity', q3),
    num('qty_to_date', 'To-Date Quantity', q3),
    num('remaining', 'Remaining Quantity', q3),
    num('pct', '% Complete', h2),
    num('tw_qty', '2 Week Target Quantity', q3),
    num('tw_hours', '2 Week Target Labor Hours', h2),
    {
      key: 'edit', label: 'Edit Targets', sortable: false, filterable: false, csv: () => '',
      render: (r) => (
        <button type="button" className="qt-pencil" aria-label={`Edit targets for ${r.code}`} title="Edit targets" onClick={() => onEdit(r)}>
          <Icon name="pencil" size={13} />
        </button>
      ),
    },
    num('budget_hours', 'Budgeted Labor Hours', h2, { hidden: true }),
    num('hours_to_date', 'To-Date Labor Hours', h2, { hidden: true }),
    num('remaining_hours', 'Remaining Labor Hours', h2, { hidden: true }),
    num('budget_hpu', 'Budgeted Labor Hours/Unit', q3, { hidden: true }),
    num('todate_hpu', 'To-Date Labor Hours/Unit', q3, { hidden: true }),
    num('budget_uph', 'Budgeted Units/Labor Hour', q3, { hidden: true }),
    num('todate_uph', 'To-Date Units/Labor Hour', q3, { hidden: true }),
  ];
}
export const TABLE_COLUMNS = tableColumns();
export const DEFAULT_HIDDEN = TABLE_COLUMNS.filter((c) => c.hidden).map((c) => c.key);

// Show/Hide choice, kept in this browser and in user_pref (follows the user, lib/userPrefs.js).
const COLS_KEY = 'hj:qty-columns';
const local = () => (typeof localStorage === 'undefined' ? null : localStorage);
export function loadHiddenColumns(storage = local()) {
  if (storage && storage === local()) pullPrefs();
  try {
    const v = JSON.parse(storage?.getItem(COLS_KEY) || 'null');
    if (Array.isArray(v)) return new Set(v.filter((k) => TABLE_COLUMNS.some((c) => c.key === k && c.chooser !== false)));
  } catch { /* bad JSON: defaults */ }
  return new Set(DEFAULT_HIDDEN);
}
export function saveHiddenColumns(set, storage = local()) {
  try { storage?.setItem(COLS_KEY, JSON.stringify([...set])); } catch { /* private mode */ }
  if (storage && storage === local()) pushPref(COLS_KEY, [...set]);
}
