import { badgeParts, badgeLabel } from '../../lib/fieldApp.js';

/*
 * HeavyJob's date badge: orange band with the month, the day number, then TODAY or the weekday.
 * size 'md' (pages) | 'lg' (Work Plan header). onClick opens the date picker.
 */
export default function DateBadge({ date, today, size = 'md', onClick }) {
  if (!date) return null;
  const p = badgeParts(date, today);
  const word = p.isToday ? 'TODAY' : p.word === 'YESTERDAY' ? 'YESTERDAY' : p.word;
  return (
    <button
      type="button" className={`fa-date-badge fa-db-${size}${p.isToday ? ' is-today' : ''}`}
      aria-label={badgeLabel(date, today)} onClick={onClick}
    >
      <span className="fa-db-month">{p.month}</span>
      <span className="fa-db-day">{p.day}</span>
      <span className="fa-db-word">{word}</span>
    </button>
  );
}
