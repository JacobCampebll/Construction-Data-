import { useState } from 'react';
import { Link } from 'react-router-dom';
import { q3, h2 } from '../reports/kit.jsx';
import { mdy } from '../../lib/quantities.js';

// Where a Details date goes: the one card for that day, else the Daily Digest for the job and day.
export const dayLink = (jobNo, date, cards = []) => (cards.length === 1 ? `/card/${cards[0]}` : `/digest?job=${encodeURIComponent(jobNo)}&d=${date}`);

/*
 * Details tab: Date | Quantity | Units | Labor Hours. Each charted cost code is a row that
 * opens (▾) to one row per production date, newest first. Several can be open at once.
 * groups: quantityDayRows(...) output.
 */
export default function DetailsTree({ groups = [], jobNo }) {
  const [open, setOpen] = useState(() => new Set());
  const flip = (c) => setOpen((o) => { const n = new Set(o); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  return (
    <div className="qt-details-tree">
      <table className="hj-table qt-tree" aria-label="Quantity details">
        <thead>
          <tr><th>Date</th><th className="num">Quantity</th><th>Units</th><th className="num">Labor Hours</th></tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const on = open.has(g.code);
            return [
              <tr key={g.code} className="qt-tree-code">
                <td colSpan={4}>
                  <button type="button" aria-expanded={on} onClick={() => flip(g.code)}>
                    <span aria-hidden="true">{on ? '▾' : '▸'}</span> <b>{g.code}: {g.description}</b>
                  </button>
                </td>
              </tr>,
              ...(on ? g.rows.map((r) => (
                <tr key={`${g.code}:${r.date}`} className="qt-tree-day">
                  <td><Link to={dayLink(jobNo, r.date, r.cards)}>{mdy(r.date)}</Link></td>
                  <td className="num">{q3(r.quantity)}</td>
                  <td>{r.unit}</td>
                  <td className="num">{h2(r.labor_hours)}</td>
                </tr>
              )) : []),
            ];
          })}
          {!groups.length && <tr><td colSpan={4} className="muted">Nothing to display</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
