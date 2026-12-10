import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { hrs } from '../../lib/csv.js';
import { weeklyDayLabel, weekOfLabel, weeklyTotals } from '../../lib/timecards.js';

const OTHER = new Set(['dayOther', 'weekOther']);
// Other columns stay blank at zero (as HeavyJob shows them); the rest print 0.
const num = (k, v) => (OTHER.has(k) ? hrs(v) : hrs(v) || '0');

/*
 * HeavyJob's "Total Hours for Time Card(s)": Employees / Equipment tabs, the card's day
 * split into Worked and Other, then the pay week's Worked, Other and Total, with a
 * bold Total row. rows = { employees: [...], equipment: [...] }, each row from weeklyRow()
 * plus { key, name, href? }.
 */
export default function WeeklyHoursModal({ workDate, weekStartDate, rows, onClose, today }) {
  const [tab, setTab] = useState('employees');
  const list = rows[tab] || [];
  const totals = weeklyTotals(list);
  const fields = ['dayWorked', 'dayOther', 'weekWorked', 'weekOther', 'total'];
  return (
    <Modal title="Total Hours for Time Card(s)" onClose={onClose} wide className="tc-wk-modal">
      <div className="tc-wk-tabs" role="tablist" aria-label="Weekly hours">
        <button type="button" role="tab" aria-selected={tab === 'employees'} className={tab === 'employees' ? 'on' : ''} onClick={() => setTab('employees')}>
          <Icon name="user" size={13} />Employees
        </button>
        <button type="button" role="tab" aria-selected={tab === 'equipment'} className={tab === 'equipment' ? 'on' : ''} onClick={() => setTab('equipment')}>
          <Icon name="equipment" size={13} />Equipment
        </button>
      </div>
      <div className="tc-wk-scroll">
        <table className="tc-wk-table" role="tabpanel">
          <thead>
            <tr>
              <th rowSpan={2} className="tc-wk-corner" />
              <th colSpan={2} className="tc-wk-day">{weeklyDayLabel(workDate, today)}</th>
              <th colSpan={3} className="tc-wk-week">{weekOfLabel(weekStartDate)}</th>
            </tr>
            <tr className="tc-wk-sub">
              <th>Worked</th><th>Other</th><th>Worked</th><th>Other</th><th>Total</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={6} className="tc-wk-empty">No {tab === 'employees' ? 'employees' : 'equipment'} on this card.</td></tr>
            )}
            {list.map((r) => (
              <tr key={r.key}>
                <th className="tc-wk-name" title={r.name}>
                  {r.href
                    ? <Link to={r.href} className="tc-wk-link"><Icon name="up" size={10} />{r.name}</Link>
                    : <span className="tc-wk-link"><Icon name="up" size={10} />{r.name}</span>}
                </th>
                {fields.map((k) => <td key={k} className={k === 'total' && r.total > 40 && tab === 'employees' ? 'over' : ''}>{num(k, r[k])}</td>)}
              </tr>
            ))}
          </tbody>
          {list.length > 0 && (
            <tfoot>
              <tr className="tc-wk-total">
                <th>Total</th>
                {fields.map((k) => <td key={k}>{num(k, totals[k])}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="tc-wk-foot">
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} />Close</button>
      </div>
    </Modal>
  );
}
