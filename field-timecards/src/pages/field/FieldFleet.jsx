import { useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { readSourceAll } from '../../lib/allenData.js';
import { fleetRoster, filterRoster, rosterCounts, MOTIVE_NOT_LIVE } from '../../lib/allenLinks.js';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { useAllenRead, AllenBody } from './FieldAllenCommon.jsx';
import {
  useMotiveLive, joinLive, mapUrl, locationText, lastSeen, liveStatusText, MOTIVE_LIVE_ERROR, MOTIVE_UNCHECKED,
} from '../../lib/motiveLive.js';

/*
 * Fleet (Field App): Allen's fleet roster with Motive vehicle ids, matched to TACCon equipment.
 * Live Motive GPS (location, last seen, Map link) once the server has a Motive key;
 * until then it says "Roster only" and shows the roster as before.
 */
export default function FieldFleet() {
  const f = useField();
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [shownN, setShownN] = useState(50);
  const vehicles = useAllenRead(() => readSourceAll(db, 'tw_vehicles', (x) => x
    .select('id,number,make,model,model_year,division,motive_vehicle_id,active').order('number')), [tick, f.refreshKey]);
  const equipment = useAllenRead(() => readSourceAll(db, 'equipment', (x) => x.select('equipment_no,description,category').order('equipment_no')), [tick, f.refreshKey]);
  const [live, reloadLive] = useMotiveLive([tick, f.refreshKey]);
  const [onlyLocated, setOnlyLocated] = useState(false);
  const roster = useMemo(() => fleetRoster(vehicles?.rows || [], equipment?.rows || []), [vehicles, equipment]);
  const joined = useMemo(() => joinLive(roster, live.locations || []), [roster, live.locations]);
  const isLive = live.state === 'live';
  const searched = filterRoster(joined, q);
  const rows = isLive && onlyLocated ? searched.filter((r) => r.located) : searched;
  const c = rosterCounts(roster);
  const refreshBtn = <button type="button" className="fa-btn" onClick={reloadLive} disabled={live.busy}>{live.busy ? 'Refreshing…' : 'Refresh GPS'}</button>;

  return (
    <div className="fa-page fa-allen fa-fleet">
      <FieldPageHeader title="Fleet" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
      ]} />
      <div className="fa-body">
        {isLive ? (
          <div className="fa-fleet-live"><p className="fa-allen-note fa-live-ok" role="status">{liveStatusText(joined, live.fetched_at)}</p>{refreshBtn}</div>
        ) : live.state === 'error' ? (
          <div className="fa-fleet-live"><p className="fa-allen-note fa-live-warn" role="status">{MOTIVE_LIVE_ERROR}</p>{refreshBtn}</div>
        ) : (
          <>
            <p className="fa-allen-note" role="note"><b>Roster only, not live GPS.</b> {MOTIVE_NOT_LIVE}</p>
            {live.state === 'unknown' && <p className="fa-muted">{MOTIVE_UNCHECKED}</p>}
          </>
        )}
        <AllenBody res={vehicles} empty="No fleet units">
          <p className="fa-req-totals">{c.units} units · {c.motive} with a Motive ID · {c.inTaccon} in TACCon equipment</p>
          {isLive && (
            <div className="fa-fleet-toggle" role="group" aria-label="Units shown">
              <button type="button" className="fa-btn" aria-pressed={!onlyLocated} onClick={() => setOnlyLocated(false)}>All units</button>
              <button type="button" className="fa-btn" aria-pressed={onlyLocated} onClick={() => setOnlyLocated(true)}>Located only</button>
            </div>
          )}
          <input type="search" className="fa-req-search" aria-label="Search units" placeholder="Unit, make, model or division" value={q} onChange={(e) => { setQ(e.target.value); setShownN(50); }} />
          {!rows.length ? <p className="fa-empty">No units match</p> : (
            <ul className="fa-list fa-allen-list" aria-label="Fleet units">
              {rows.slice(0, shownN).map((r) => {
                const href = isLive ? mapUrl(r.live) : '';
                const where = isLive ? locationText(r.live) : '';
                const seen = isLive ? lastSeen(r.live) : '';
                return (
                <li key={r.key} className="fa-row fa-allen-row fa-fleet-row">
                  <span className="fa-req-main">
                    <span className="fa-req-title"><b>{r.unit}</b>{r.description && <span>{r.description}</span>}
                      <span className={`fa-req-chip${r.motive ? ' s-open' : ''}`}>{r.motive ? 'Motive ID' : 'No Motive ID'}</span>
                      {!r.active && <span className="fa-req-chip s-done">Inactive</span>}
                    </span>
                    <span className="fa-muted fa-req-meta">{[r.category, [r.model_year, r.make, r.model].filter(Boolean).join(' '), r.division].filter(Boolean).join(' · ')}</span>
                    {isLive && <span className="fa-fleet-loc">{where || 'Not located'}</span>}
                    {seen && <span className="fa-muted fa-fleet-seen">Last seen {seen}</span>}
                  </span>
                  {href && <a className="fa-btn fa-fleet-map" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Map for unit ${r.unit}`}>Map</a>}
                </li>
                );
              })}
            </ul>
          )}
          {rows.length > shownN && <button type="button" className="fa-btn fa-req-more" onClick={() => setShownN((n) => n + 50)}>Show more</button>}
        </AllenBody>
      </div>
    </div>
  );
}
