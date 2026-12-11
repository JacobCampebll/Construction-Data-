import { useEffect, useState } from 'react';
import MiniCalendar from '../hj/MiniCalendar.jsx';
import { db } from '../../lib/supabase.js';
import { FIELD_RANGES, fieldRange, rangeLabel } from '../../lib/fieldApp.js';
import { MasterPicker } from './FieldSplit.jsx';

// The job's first card date (To-Date starts there); null until known or with no cards.
export function useJobStart(job) {
  const [start, setStart] = useState(null);
  useEffect(() => {
    let live = true;
    setStart(null);
    if (!job) return undefined;
    db.from('time_card').select('work_date').eq('job_number', job).order('work_date', { ascending: true }).limit(1)
      .then(({ data }) => { if (live) setStart(data?.[0]?.work_date || null); }, () => {});
    return () => { live = false; };
  }, [job]);
  return start;
}

// A range value: { preset, from, to } from a preset key.
export const makeRange = (preset, today, weekStart = 1, opts = {}) => ({ preset, ...fieldRange(preset, today, weekStart, opts) });
export const rangeValueText = (v) => (v.preset === 'custom' ? `${v.from} – ${v.to}` : rangeLabel(v.preset));

/*
 * Date Range picker inside the master list (C5): HeavyJob's eight presets in order.
 * Custom opens two month calendars (From and To) and applies on Done.
 */
export default function RangePicker({ value, today, weekStart = 1, start = null, onChange, onBack }) {
  const [custom, setCustom] = useState(value.preset === 'custom');
  const [from, setFrom] = useState(value.from || today);
  const [to, setTo] = useState(value.to || today);
  const [m1, setM1] = useState(value.from || today);
  const [m2, setM2] = useState(value.to || today);
  const pick = (k) => {
    if (k === 'custom') { setCustom(true); return; }
    onChange(makeRange(k, today, weekStart, { start }));
  };
  return (
    <MasterPicker title="Date Range" options={FIELD_RANGES} value={custom ? 'custom' : value.preset}
      onChange={pick} onBack={custom ? () => {} : onBack}>
      {custom && (
        <div className="fa-custom-range">
          <span className="fa-field-label">From</span>
          <MiniCalendar month={m1} today={today} selected={from} max={today} onMonth={setM1} onPick={(d) => { setFrom(d); if (d > to) setTo(d); }} className="sf-mini fa-cal" panel={false} />
          <span className="fa-field-label">To</span>
          <MiniCalendar month={m2} today={today} selected={to} max={today} onMonth={setM2} onPick={(d) => { setTo(d < from ? from : d); }} className="sf-mini fa-cal" panel={false} />
          <div className="fa-date-quick">
            <button type="button" className="fa-btn" onClick={() => { setCustom(false); onBack(); }}>Cancel</button>
            <button type="button" className="fa-btn primary" onClick={() => { onChange(makeRange('custom', today, weekStart, { custom: { from, to } })); onBack(); }}>Done</button>
          </div>
        </div>
      )}
    </MasterPicker>
  );
}
