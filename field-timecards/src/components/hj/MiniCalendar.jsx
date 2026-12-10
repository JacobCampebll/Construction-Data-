import { monthLabel, monthGrid, addMonths, DAY_SHORT } from '../../lib/safetySchedule.js';

/*
 * Small month calendar: header "« December 2026 »", Su … Sa, other-month days in gray.
 *   month: any day in the shown month; onMonth(day) moves it.
 *   selected: the picked day (filled); week: days of a highlighted week row (Safety Schedule).
 *   today: outlined; max: later days are disabled. onPick(day).
 */
export default function MiniCalendar({
  month, today, selected, week, max, onMonth, onPick, className = 'sf-mini', prev = '←', next = '→', panel = true, children,
}) {
  const weeks = monthGrid(month);
  return (
    <section className={`${panel ? 'panel ' : ''}${className}`} aria-label="Month">
      <div className="sf-mini-head">
        <button type="button" aria-label="Previous month" onClick={() => onMonth(addMonths(month, -1))}>{prev}</button>
        <b>{monthLabel(month)}</b>
        <button type="button" aria-label="Next month" onClick={() => onMonth(addMonths(month, 1))}>{next}</button>
      </div>
      <table className="sf-mini-cal">
        <thead><tr>{DAY_SHORT.map((d) => <th key={d}>{d}</th>)}</tr></thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w[0]} className={week && w[0] === week[0] ? 'sel' : ''}>
              {w.map((d) => {
                const cls = [d === today ? 'today' : '', d.slice(0, 7) !== month.slice(0, 7) ? 'out' : '', d === selected ? 'picked' : ''].filter(Boolean).join(' ');
                return (
                  <td key={d} className={cls || undefined}>
                    <button type="button" onClick={() => onPick(d)} aria-label={d} aria-pressed={d === selected ? true : undefined} disabled={Boolean(max && d > max)}>{Number(d.slice(8))}</button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {children}
    </section>
  );
}
