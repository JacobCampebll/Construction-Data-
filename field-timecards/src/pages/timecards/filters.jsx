import { JobPicker } from '../../components/ui.jsx';

// C9: sections for the Time Card filter view.
export function filterSections({ isOffice, foremen }) {
  return [
    { key: 'date', label: 'Date', icon: 'calendar', type: 'date' },
    {
      key: 'jobs', label: 'Jobs', icon: 'jobs', type: 'radio', options: [['all', 'All'], ['custom', 'Custom']],
      renderCustom: (d, set) => <JobPicker value={d.job} onChange={(j) => set('job', j)} placeholder="Job number or name" />,
    },
    isOffice && {
      key: 'foremen', label: 'Foremen', icon: 'user', type: 'radio', options: [['all', 'All'], ['custom', 'Custom']],
      renderCustom: (d, set) => (
        <select aria-label="Foreman" value={d.foreman || ''} onChange={(e) => set('foreman', e.target.value)}>
          <option value="">Choose a foreman…</option>
          {foremen.map((f) => <option key={f.foreman_key} value={f.foreman_key}>{f.foreman_name}</option>)}
        </select>
      ),
    },
    { key: 'status', label: 'Status', icon: 'status', type: 'tristate', items: [['submitted', 'Submitted'], ['approved', 'Approved'], ['sent', 'Sent to Payroll']] },
    { key: 'options', label: 'Options', icon: 'options', type: 'checks', options: [['rejected', 'Include rejected']] },
  ].filter(Boolean);
}

