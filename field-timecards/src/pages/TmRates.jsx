import { useState } from 'react';
import { RATE_TABLES, TableAdmin } from './Admin.jsx';
import { useSession } from '../lib/session.jsx';

// Office page for T&M billing rates. The office keeps per-employee T&M rates here;
// rate sheets and pay class / equipment T&M rates are shown for reference (admins edit them).
const SHOWN = ['tm_employee_rate', 'tm_rate_sheet', 'tm_labor_rate', 'tm_equipment_rate'];

export default function TmRates() {
  const { isAdmin } = useSession();
  const [t, setT] = useState('tm_employee_rate');
  const cfg = RATE_TABLES[t];
  return (
    <div className="page">
      <div className="page-head"><h1>T&M rates</h1></div>
      <section className="panel stack">
        <p className="small muted">Office only. Foremen never see these rates. Pricing order for labor: the employee T&M rate, else the pay class T&M rate on the same sheet.</p>
        <div className="chips-row">
          {SHOWN.map((k) => <button key={k} className={`chip ${t === k ? 'on' : ''}`} onClick={() => setT(k)}>{RATE_TABLES[k].label}</button>)}
        </div>
        <p className="small">{cfg.help}</p>
      </section>
      <TableAdmin key={t} name={t} cfg={cfg} readOnly={!(cfg.officeEdit || isAdmin)} />
    </div>
  );
}
