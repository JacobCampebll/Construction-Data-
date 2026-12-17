import { useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { niceTime } from '../../lib/dates.js';
import { readSource } from '../../lib/allenData.js';
import { qcLotSummary, QC_HUB_URL } from '../../lib/allenLinks.js';
import { monthDay } from '../../lib/fieldApp.js';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { useAllenRead, AllenBody } from './FieldAllenCommon.jsx';

const n2 = (v) => (v == null || v === '' ? '—' : Number(v).toFixed(2));

/*
 * QC Tests (Field App): the Field job's QC lots and latest tests from Allen's QC lab data.
 * Read only; tests are entered in QC-Hub (opens in a new tab).
 */
export default function FieldQc() {
  const f = useField();
  const [tick, setTick] = useState(0);
  const jobNo = f.job?.job_number || null;
  const res = useAllenRead(async () => (jobNo ? readSource(db, 'qc_volumetrics', (q) => q
    .select('id,sampled_at,jmf_number,mix_type,lot_number,sublot_number,air_voids,vma,ac_pct,location,is_process_control,voided_at')
    .eq('allen_job_number', jobNo).is('voided_at', null).order('sampled_at', { ascending: false }).limit(1000)) : { rows: [], state: 'empty', note: '' }), [jobNo, tick, f.refreshKey]);
  const lots = useMemo(() => qcLotSummary(res?.rows || []), [res]);
  const tests = (res?.rows || []).slice(0, 100);
  const hub = <a className="fa-action fa-qchub" href={QC_HUB_URL} target="_blank" rel="noopener noreferrer">Open QC-Hub</a>;

  return (
    <div className="fa-page fa-allen fa-qc">
      <FieldPageHeader title="QC Tests" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
        { key: 'hub', node: hub },
      ]} />
      <div className="fa-seg-row fa-req-filters">
        <span className="fa-req-context" data-testid="job-context">{jobNo ? `Job ${jobNo}` : 'No job picked'}</span>
      </div>
      <div className="fa-body">
        {!jobNo ? <p className="fa-empty">Pick a job on the Work Plan to see its QC tests</p> : (
          <AllenBody res={res} empty="No QC tests for this job">
            <h2 className="fa-allen-dayhead">Lot summary</h2>
            <ul className="fa-list fa-allen-list" aria-label="QC lots">
              {lots.map((l) => (
                <li key={l.key} className="fa-row fa-allen-row">
                  <span className="fa-req-main">
                    <span className="fa-req-title"><b>{l.lot_label}</b>{l.jmf_number && <span className="fa-req-chip">JMF {l.jmf_number}</span>}{l.mix_type && <span className="fa-muted">{l.mix_type}</span>}</span>
                    <span>{l.tests} tests · {l.sublots} sublots · Voids {n2(l.air_voids)}% · VMA {n2(l.vma)}% · AC {n2(l.ac_pct)}%</span>
                    <span className="fa-muted fa-req-meta">{l.acceptance} acceptance · {l.process_control} process control{l.last ? ` · last ${monthDay(l.last)}` : ''}</span>
                  </span>
                </li>
              ))}
            </ul>
            <h2 className="fa-allen-dayhead">Latest tests</h2>
            <ul className="fa-list fa-allen-list" aria-label="QC tests">
              {tests.map((r) => (
                <li key={r.id} className="fa-row fa-allen-row">
                  <span className="fa-req-main">
                    <span className="fa-req-title"><b>{r.lot_number != null ? `Lot ${r.lot_number}` : 'No lot'}{r.sublot_number != null ? ` · Sublot ${r.sublot_number}` : ''}</b>
                      <span className="fa-req-chip">{r.is_process_control ? 'Process control' : 'Acceptance'}</span>
                    </span>
                    <span>Voids {n2(r.air_voids)}% · VMA {n2(r.vma)}% · AC {n2(r.ac_pct)}%{r.jmf_number ? ` · JMF ${r.jmf_number}` : ''}</span>
                    <span className="fa-muted fa-req-meta">{niceTime(r.sampled_at)}{r.location ? ` · ${r.location}` : ''}</span>
                  </span>
                </li>
              ))}
            </ul>
          </AllenBody>
        )}
      </div>
    </div>
  );
}
