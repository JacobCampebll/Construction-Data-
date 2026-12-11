import { useState } from 'react';
import MiniCalendar from '../hj/MiniCalendar.jsx';
import { addDays } from '../../lib/dates.js';
import FieldSheet from './FieldSheet.jsx';

// Pick the Field App day: a month calendar with Today / Yesterday. Later days are off unless allowFuture.
export default function DatePopover({ date, today, onPick, onClose, allowFuture = false }) {
  const [month, setMonth] = useState(date || today);
  const pick = (d) => { onPick(d); onClose(); };
  return (
    <FieldSheet title="Change date" onClose={onClose} side="center" className="fa-date-sheet">
      <div className="fa-date-quick">
        <button type="button" className="fa-btn" onClick={() => pick(today)}>Today</button>
        <button type="button" className="fa-btn" onClick={() => pick(addDays(today, -1))}>Yesterday</button>
      </div>
      <MiniCalendar month={month} today={today} selected={date} max={allowFuture ? undefined : today} onMonth={setMonth} onPick={pick} className="sf-mini fa-cal" panel={false} />
    </FieldSheet>
  );
}
