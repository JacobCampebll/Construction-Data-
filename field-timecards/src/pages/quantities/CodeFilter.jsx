import { useState } from 'react';
import { PickModal } from '../../components/hj/HistoryFilters.jsx';

// The text the select shows for the chosen set: "Tags: Paving", "3 cost codes".
export function codeFilterSummary(sel, tags = []) {
  if (sel?.mode === 'tags') {
    const names = sel.tags.map((id) => tags.find((t) => t.id === id)?.name || id);
    return names.length ? `Tags: ${names.join(', ')}` : 'Cost Code Tags';
  }
  if (sel?.mode === 'custom') return sel.codes.length === 1 ? '1 cost code' : `${sel.codes.length} cost codes`;
  return 'All Cost Codes';
}

/*
 * HeavyJob's cost code dropdown: All Cost Codes / Cost Code Tags / Custom Cost Codes.
 * Tags and Custom open a pick list; the select then shows a summary of the choice.
 * value / onChange: { mode, codes, tags }. codes: [{ code, description }]. tags: [{ id, name }].
 */
export default function CodeFilter({ value, onChange, codes = [], tags = [], disabled }) {
  const [pick, setPick] = useState('');
  const sel = value || { mode: 'all', codes: [], tags: [] };
  const label = (mode, base) => (sel.mode === mode ? codeFilterSummary(sel, tags) : base);
  return (
    <span className="qt-codefilter">
      <select aria-label="Cost codes" value={sel.mode} disabled={disabled}
        onChange={(e) => {
          const m = e.target.value;
          if (m === 'all') onChange({ mode: 'all', codes: [], tags: [] });
          else setPick(m);
        }}>
        <option value="all">All Cost Codes</option>
        <option value="tags">{label('tags', 'Cost Code Tags')}</option>
        <option value="custom">{label('custom', 'Custom Cost Codes')}</option>
      </select>
      {sel.mode !== 'all' && !disabled && (
        <button type="button" className="hj-link-btn small" onClick={() => setPick(sel.mode)}>Change</button>
      )}
      {pick === 'tags' && (
        <PickModal title="Cost Code Tags" options={tags.map((t) => [t.id, t.name])} value={sel.mode === 'tags' ? sel.tags : []}
          onClose={() => setPick('')}
          onSave={(ids) => { setPick(''); onChange(ids.length ? { mode: 'tags', tags: ids, codes: [] } : { mode: 'all', codes: [], tags: [] }); }} />
      )}
      {pick === 'custom' && (
        <PickModal title="Custom Cost Codes" options={codes.map((c) => [c.code, `${c.code}: ${c.description || ''}`])} value={sel.mode === 'custom' ? sel.codes : []}
          onClose={() => setPick('')}
          onSave={(list) => { setPick(''); onChange(list.length ? { mode: 'custom', codes: list, tags: [] } : { mode: 'all', codes: [], tags: [] }); }} />
      )}
    </span>
  );
}
