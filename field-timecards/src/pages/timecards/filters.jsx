import { JobPicker } from '../../components/ui.jsx';
import { RADIO_ACTIVE_TAGS_CUSTOM } from '../../components/hj/FilterPanel.jsx';

export const DATE_PRESETS_TC = [['lastPayWeek', 'Last Pay Week'], ['thisPayWeek', 'This Pay Week'], ['custom', 'Custom']];
export const SORT_OPTIONS = [['date', 'Date'], ['job', 'Job'], ['foreman', 'Foreman']];

// "6333: Jacob Campbell" when the employee number is known, else the name.
export const foremanLabel = (f) => (f.employee_no ? `${f.employee_no}: ${f.foreman_name}` : f.foreman_name);

// Sections of the Time Card filter view, in HeavyJob's order:
// Date, Jobs, Foremen (office), Status (with Include Rejected), Options.
// tags: [{ id, name }] job tags for "By Job Tags".
export function filterSections({ isOffice, foremen = [], tags = [] }) {
  return [
    { key: 'date', label: 'Date', icon: 'calendar', type: 'date', presets: DATE_PRESETS_TC },
    {
      key: 'jobs', label: 'Jobs', icon: 'jobs', type: 'radio', options: RADIO_ACTIVE_TAGS_CUSTOM,
      renderCustom: (d, set) => <JobPicker value={d.job} onChange={(j) => set('job', j)} placeholder="Job number or name" />,
      renderTags: (d, set) => <TagPick tags={tags} value={d.tags || []} onChange={(v) => set('tags', v)} />,
    },
    isOffice && {
      key: 'foremen', label: 'Foremen', icon: 'user', type: 'radio', options: [['all', 'All'], ['custom', 'Custom']], stack: true,
      renderCustom: (d, set) => (
        <select aria-label="Foreman" value={d.foreman || ''} onChange={(e) => set('foreman', e.target.value)}>
          <option value="">Choose a foreman…</option>
          {foremen.map((f) => <option key={f.foreman_key} value={f.foreman_key}>{foremanLabel(f)}</option>)}
        </select>
      ),
    },
    {
      key: 'status', label: 'Status', icon: 'status', type: 'tristate',
      items: [['submitted', 'Submitted'], ['approved', 'Approved'], ['reviewed', 'Reviewed'], ['sent', 'Sent to Payroll']],
      check: ['rejected', 'Include Rejected'],
    },
    {
      key: 'options', label: 'Options', icon: 'setup', type: 'fields', fields: [
        { key: 'max', label: 'Max Results', type: 'number', default: 100, min: 1, max: 1000 },
        { key: 'sort', label: 'Time Cards Sort Order', type: 'radio', options: SORT_OPTIONS, stack: true },
      ],
    },
  ].filter(Boolean);
}

// Multi-select of job tags (the tags the Reports "By Tag" page uses).
function TagPick({ tags, value, onChange }) {
  if (!tags.length) return <p className="small muted">No job tags yet.</p>;
  const on = new Set(value);
  return (
    <div className="hj-check-group stack" role="group" aria-label="Job tags">
      {tags.map((t) => (
        <label key={t.id} className="hj-radio">
          <input type="checkbox" checked={on.has(t.id)} onChange={() => { const n = new Set(on); n.has(t.id) ? n.delete(t.id) : n.add(t.id); onChange([...n]); }} />{t.name}
        </label>
      ))}
    </div>
  );
}
