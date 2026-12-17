import { useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { readSourceAll } from '../../lib/allenData.js';
import { fleetRoster, filterRoster, rosterCounts, MOTIVE_NOT_LIVE } from '../../lib/allenLinks.js';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { useAllenRead, AllenBody } from './FieldAllenCommon.jsx';

/*
 * Fleet (Field App): Allen's fleet roster with Motive vehicle ids, matched to TACCon equipment.
 * Roster only: live Motive locations are not connected yet.
 */
export default function FieldFleet() {
  const f = useField();
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [shownN, setShownN] = useState(50);
  const vehicles = useAllenRead(() => readSourceAll(db, 'tw_vehicles', (x) => x
    .select('id,number,make,model,model_year,division,motive_vehicle_id,active').order('number')), [tick, f.refreshKey]);
  const equipment = useAllenRead(() => readSourceAll(db, 'equipment', (x) => x.select('equipment_no,description,category').order('equipment_no')), [tick, f.refreshKey]);
  const roster = useMemo(() => fleetRoster(vehicles?.rows || [], equipment?.rows || []), [vehicles, equipment]);
  const rows = filterRoster(roster, q);
  const c = rosterCounts(roster);

  return (
    <div className="fa-page fa-allen fa-fleet">
      <FieldPageHeader title="Fleet" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
      ]} />
      <div className="fa-body">
        <p className="fa-allen-note" role="note"><b>Roster only, not live GPS.</b> {MOTIVE_NOT_LIVE}</p>
        <AllenBody res={vehicles} empty="No fleet units">
          <p className="fa-req-totals">{c.units} units · {c.motive} with a Motive ID · {c.inTaccon} in TACCon equipment</p>
          <input type="search" className="fa-req-search" aria-label="Search units" placeholder="Unit, make, model or division" value={q} onChange={(e) => { setQ(e.target.value); setShownN(50); }} />
          {!rows.length ? <p className="fa-empty">No units match</p> : (
            <ul className="fa-list fa-allen-list" aria-label="Fleet units">
              {rows.slice(0, shownN).map((r) => (
                <li key={r.key} className="fa-row fa-allen-row">
                  <span className="fa-req-main">
                    <span className="fa-req-title"><b>{r.unit}</b>{r.description && <span>{r.description}</span>}
                      <span className={`fa-req-chip${r.motive ? ' s-open' : ''}`}>{r.motive ? 'Motive ID' : 'No Motive ID'}</span>
                      {!r.active && <span className="fa-req-chip s-done">Inactive</span>}
                    </span>
                    <span className="fa-muted fa-req-meta">{[r.category, [r.model_year, r.make, r.model].filter(Boolean).join(' '), r.division].filter(Boolean).join(' · ')}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {rows.length > shownN && <button type="button" className="fa-btn fa-req-more" onClick={() => setShownN((n) => n + 50)}>Show more</button>}
        </AllenBody>
      </div>
    </div>
  );
}
