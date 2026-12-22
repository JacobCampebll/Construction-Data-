import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { loadCard, empName, hoursMap, hourKey } from '../../lib/cards.js';
import { dailyReportPdf, showPdf } from '../../lib/pdf.js';
import { interleaveRows, STATUS_LINE } from '../../lib/timecards.js';
import { dayLabel } from '../../lib/dates.js';
import { callFn } from '../../lib/files.js';
import {
  DAILY_DEFAULTS, IMAGE_SIZES, dailyOptions, dailyJobBlocks, dailyTitle, mdyDate, dailyMse, expectedHoursFor,
  costExpectations, round,
} from '../../lib/reportCalc.js';
import { coColumnLabel, coNumberMap } from '../../lib/coColumns.js';
import { ErrorNote, PdfReady } from '../../components/ui.jsx';
import OwnerExportButton from '../../components/OwnerExportButton.jsx';
import StatusIcon from '../../components/hj/StatusIcon.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useRows, Loading, n2, common, fetchAll, PENDING } from './kit.jsx';
import { fkey } from './detail.jsx';
import { inBatches, loadForemanCodes, loadJobToDate } from './data.js';
import { ReportPage, useReportFilter, useForemen, useKit, sec } from './panel.jsx';

export { DAILY_DEFAULTS };
// The OPTIONS section (D1), in HeavyJob's order. Pictures and Image size sit under Diary.
export const DAILY_OPTIONS = [
  ['accounting', 'Use Accounting Codes'],
  ['diary', 'Diary'],
  ['pictures', 'Pictures'],
  ['timecard', 'Time Card'],
  ['notes', 'Cost Code Notes'],
  ['matl', 'Matl-Sub-Exp'],
  ['signatures', 'Signatures'],
  ['schedules', 'Include Schedules'],
  ['equipment', 'Include Equipment'],
  ['costs', 'Show Costs'],
  ['expected', 'Show Expected Values'],
];
const LABEL = Object.fromEntries(DAILY_OPTIONS);
const MAX_CARDS = 30;
const $ = (v) => Number(v || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const soft = (p) => Promise.resolve(p).then((r) => (r && !Array.isArray(r) && 'data' in r ? r.data || [] : r || []), () => []);

async function loadDaily(f, isOffice, { pictures = false, expected = false } = {}) {
  // Date, Jobs (Active / tags / custom) and Foremen as on every report (common).
  const q = common(db.from('time_card').select('id,status,job_number'), f, { scope: false }).neq('status', 'rejected')
    .order('work_date').order('job_number').order('foreman_name').limit(500);
  if (q.pending) throw PENDING;
  const keep = q.keepJobs;
  const ids = must(await q).filter((c) => !keep || keep.has(c.job_number)).map((c) => c.id);
  const fulls = (await Promise.all(ids.slice(0, MAX_CARDS).map((id) => loadCard(id)))).filter(Boolean);
  const shown = fulls.map((x) => x.card.id);
  const jobs = [...new Set(fulls.map((x) => x.card.job_number))];
  const dates = fulls.map((x) => x.card.work_date).sort();
  const lo = dates[0];
  const hi = dates[dates.length - 1];
  const codeIds = [...new Set(fulls.flatMap((x) => x.cols.map((c) => c.cost_code_id)).filter(Boolean))];
  const matIds = [...new Set(fulls.flatMap((x) => x.mats.map((m) => m.material_id)).filter(Boolean))];
  const keys = [...new Set(fulls.map((x) => String(x.card.foreman_name || '').trim().toUpperCase()).filter(Boolean))];
  const coIds = [...new Set(fulls.flatMap((x) => x.cols.map((c) => c.change_order_id)).filter(Boolean))];
  const [payClasses, questions, photoRows, codes, costs, materials, foremen, schedule, meetings, forms, jtd, coRows] = await Promise.all([
    db.from('pay_class').select('id,code').then(must),
    db.from('signoff_question').select('id,prompt,sort').eq('active', true).order('sort').then(must),
    shown.length ? db.from('card_photo').select('id,card_id,caption').in('card_id', shown).then(must) : [],
    codeIds.length ? db.from('cost_code').select('id,accounting_code').in('id', codeIds).then(must) : [],
    // Costs are office only; the view returns nothing to anyone else.
    isOffice && shown.length ? db.from('v_hours_cost').select('card_id,row_type,total_cost').in('card_id', shown).limit(20000).then(must) : [],
    matIds.length ? soft(inBatches(matIds, (part) => db.from('material').select('id,code,description').in('id', part))) : [],
    shown.length ? loadForemanCodes(shown).catch(() => new Map()) : new Map(),
    // D2: the crew schedule (the same source as Schedule vs Cards).
    keys.length ? soft(db.from('v_crew_schedule_jobs').select('work_date,foreman_name,foreman_key,crew_job_text,job_number,line_no,superintendent_code')
      .gte('work_date', lo).lte('work_date', hi).in('foreman_key', keys).order('line_no')) : [],
    // D7: safety meetings and inspections for these jobs and days.
    jobs.length ? soft(db.from('safety_meeting').select('*').in('job_number', jobs).gte('meeting_date', lo).lte('meeting_date', hi)) : [],
    jobs.length ? soft(db.from('safety_form').select('*').in('job_number', jobs).gte('work_date', lo).lte('work_date', hi)) : [],
    // D3: budgets (and, for office, job-to-date cost per hour, FB-1).
    expected && jobs.length ? loadJobToDate(jobs, { office: isOffice }).catch(() => null) : null,
    // Change-order numbers, so a CO column reads "3020 Surface course (CO #1)".
    coIds.length ? soft(db.from('change_order').select('id,co_number').in('id', coIds)) : [],
  ]);
  const costByCard = {};
  for (const c of costs) {
    const x = costByCard[c.card_id] || (costByCard[c.card_id] = { total: 0, labor: 0, equipment: 0 });
    x.total += Number(c.total_cost || 0);
    x[c.row_type === 'equipment' ? 'equipment' : 'labor'] += Number(c.total_cost || 0);
  }
  const photosBy = photoRows.reduce((m, p) => ((m[p.card_id] ||= []).push(p), m), {});
  // Pictures come through the photos function (signed links), only for cards that have any.
  const urls = {};
  if (pictures) {
    await Promise.all(Object.keys(photosBy).map((id) => callFn('photos', 'GET', `?card_id=${id}`).then((r) => { urls[id] = r?.photos || []; }, () => {})));
  }
  return {
    total: ids.length, fulls, payClasses, questions, photos: photosBy, urls,
    accounting: Object.fromEntries(codes.map((c) => [c.id, c.accounting_code])),
    materials: Object.fromEntries(materials.map((m) => [m.id, m])),
    foremanCodes: foremen, schedule, meetings, forms, jtd, costByCard, coNumbers: coNumberMap(coRows),
  };
}

// The OPTIONS section (D1): checkboxes with HeavyJob's sub-headings, Image size and Display Equipment.
export function dailyOptionsSection(isOffice) {
  return {
    key: 'options', label: 'Options', icon: 'options', type: 'custom',
    render: (d, set) => {
      const list = dailyOptions(d);
      const on = new Set(list);
      const setList = (next) => { set('options', next); set('optionsV', 2); };
      const box = (k, extra = {}) => (
        <label key={k} className={`hj-radio${extra.indent ? ' hj-indent' : ''}`}>
          <input type="checkbox" checked={on.has(k)} disabled={extra.disabled}
            onChange={() => {
              let next = on.has(k) ? list.filter((x) => x !== k) : [...list, k];
              if (k === 'diary' && on.has('diary')) next = next.filter((x) => x !== 'pictures');
              setList(next);
            }} />{LABEL[k]}
        </label>
      );
      return (
        <div className="hj-daily-options">
          {box('accounting')}
          <div className="hj-subfield" role="group" aria-label="Entries">
            <span className="hj-sublabel">Entries</span>
            {box('diary')}
            {box('pictures', { indent: true, disabled: !on.has('diary') })}
            <label className="hj-indent hj-image-size">
              <span>Image size</span>
              <select aria-label="Image size" value={d.imageSize || 'thumbnail'} disabled={!on.has('pictures')} onChange={(e) => set('imageSize', e.target.value)}>
                {IMAGE_SIZES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            {box('timecard')}{box('notes')}{box('matl')}{box('signatures')}
          </div>
          <div className="hj-subfield" role="group" aria-label="Time Card Options">
            <span className="hj-sublabel">Time Card Options</span>
            {box('schedules')}{box('equipment')}
          </div>
          <div className="hj-subfield">
            <span className="hj-sublabel">Display Equipment</span>
            <div className="hj-radio-group" role="radiogroup" aria-label="Display Equipment">
              {[['entered', 'As Entered'], ['after', 'After Labor']].map(([k, l]) => (
                <label key={k} className="hj-radio"><input type="radio" name="hj-eqOrder" checked={(d.eqOrder || 'entered') === k} onChange={() => set('eqOrder', k)} />{l}</label>
              ))}
            </div>
          </div>
          <div className="hj-subfield" role="group" aria-label="Cost and Analysis Options">
            <span className="hj-sublabel">Cost and Analysis Options</span>
            {isOffice && box('costs')}{box('expected')}
          </div>
        </div>
      );
    },
  };
}

const NoData = () => <p className="hj-no-data">No data available</p>;

// A section header: icon and title on the left, the card's foreman "Name (employee#)" on the right (D6).
export function DailySection({ icon, title, foreman, children, empty }) {
  return (
    <section className="hj-daily-sec">
      <div className="hj-daily-sec-head">
        <span className="hj-daily-sec-title"><Icon name={icon} size={13} />{title}</span>
        {foreman && <span className="hj-daily-foreman">{foreman}</span>}
      </div>
      {empty ? <NoData /> : children}
    </section>
  );
}

const foremanOf = (card, codes) => {
  const no = codes?.get?.(card.id);
  return `${card.foreman_name || ''}${no ? ` (${no})` : ''}`.trim();
};

// D9: one card's hours grid, with labor / equipment totals, quantities and expected values.
function TimeCardGrid({ full, opts, data }) {
  const { card, cols, emps, eqs, hours } = full;
  const on = (k) => opts.includes(k);
  const hm = useMemo(() => hoursMap(hours), [hours]);
  const pcs = Object.fromEntries((data.payClasses || []).map((p) => [p.id, p.code]));
  const codeLabel = (c) => (on('accounting') && data.accounting?.[c.cost_code_id]) || c.code;
  const empRows = emps.map((e) => ({ type: 'emp', key: `e:${e.id}`, row: e }));
  const rows = !on('equipment')
    ? empRows
    : opts.includes('after')
      ? [...empRows, ...eqs.map((q) => ({ type: 'eq', key: `q:${q.id}`, row: q }))]
      : interleaveRows(emps, eqs).filter((r) => r.type !== 'group');
  const hrs = (col, r) => Number(hm[hourKey(col.id, r.type === 'emp' ? 'e' : 'q', r.row.id)]?.hours || 0);
  const rowTotal = (r) => cols.reduce((s, c) => s + hrs(c, r), 0);
  const colTotal = (c, type) => round(rows.filter((r) => r.type === type).reduce((s, r) => s + hrs(c, r), 0), 2);
  const sumOf = (type) => round(rows.filter((r) => r.type === type).reduce((s, r) => s + rowTotal(r), 0), 2);
  const sched = on('schedules') ? (data.schedule || []).filter((s) => s.work_date === card.work_date && s.foreman_key === String(card.foreman_name || '').trim().toUpperCase()) : [];
  const budget = data.jtd ? new Map(data.jtd.progress.map((p) => [`${p.job_number}|${p.code}`, p])) : new Map();
  const expHrs = (c) => (c.hour_code_id ? 0 : expectedHoursFor(c.quantity, budget.get(`${card.job_number}|${c.code}`)));
  const expCost = (c) => {
    const k = `${card.job_number}|${c.code}`;
    const b = budget.get(k) || {};
    const j = data.jtd?.jtd?.get(k) || {};
    return costExpectations({ budget_qty: b.budget_qty, budget_hours: b.budget_hours, actual_qty: c.quantity, jtd_cost: j.total, jtd_hours: b.hours_to_date }).expectedCost;
  };
  const cost = data.costByCard?.[card.id];
  return (
    <>
      {sched.length > 0 && (
        <p className="small hj-daily-sched"><b>Scheduled:</b> {sched.map((s) => s.crew_job_text).join(' / ')} · Foreman {sched[0].foreman_name}{sched[0].superintendent_code ? ` · Superintendent ${sched[0].superintendent_code}` : ''}</p>
      )}
      {!rows.length ? <NoData /> : (
        <div className="grid-scroll">
          <table className="data report hj-daily-grid">
            <thead>
              <tr>
                <th>Employee / Equipment</th>
                {cols.map((c) => <th key={c.id} className={`num${c.change_order_id ? ' co-col' : ''}`} title={coColumnLabel(`${c.code} ${c.description || ''}`, c, data.coNumbers)}>{codeLabel(c)}<br /><small>{coColumnLabel(c.description, c, data.coNumbers)}</small></th>)}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.type === 'eq' ? 'tc-eq-row' : ''}>
                  <td>{r.type === 'emp'
                    ? <><b>{r.row.employee?.employee_no}</b> {empName(r.row.employee)} <span className="muted small">{pcs[r.row.pay_class_id || r.row.employee?.pay_class_id] || ''}</span></>
                    : <><b>{r.row.equipment?.equipment_no}</b> {r.row.equipment?.description}{r.row.operator ? <span className="muted small"> · {empName(r.row.operator)}</span> : ''}</>}
                  </td>
                  {cols.map((c) => <td key={c.id} className="num">{hrs(c, r) ? n2(hrs(c, r)) : ''}</td>)}
                  <td className="num b">{n2(rowTotal(r))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="hj-total-row">
                <td>Labor Hours</td>
                {cols.map((c) => <td key={c.id} className="num">{colTotal(c, 'emp') ? n2(colTotal(c, 'emp')) : ''}</td>)}
                <td className="num b">{n2(sumOf('emp'))}</td>
              </tr>
              {on('equipment') && (
                <tr className="hj-total-row">
                  <td>Equipment Hours</td>
                  {cols.map((c) => <td key={c.id} className="num">{colTotal(c, 'eq') ? n2(colTotal(c, 'eq')) : ''}</td>)}
                  <td className="num b">{n2(sumOf('eq'))}</td>
                </tr>
              )}
              <tr className="tc-qty-row">
                <td>Quantity</td>
                {cols.map((c) => <td key={c.id} className="num">{c.hour_code_id || c.quantity == null ? '' : `${n2(c.quantity)} ${(c.unit || '').toUpperCase()}`}</td>)}
                <td />
              </tr>
              {on('expected') && (
                <tr className="tc-qty-row">
                  <td>Expected hrs</td>
                  {cols.map((c) => <td key={c.id} className="num">{expHrs(c) ? n2(expHrs(c)) : ''}</td>)}
                  <td className="num">{n2(cols.reduce((s, c) => s + expHrs(c), 0))}</td>
                </tr>
              )}
              {on('expected') && on('costs') && (
                <tr className="tc-qty-row">
                  <td title="Derived from budget hours × actual cost per hour (no budget cost stored)">Expected cost</td>
                  {cols.map((c) => <td key={c.id} className="num">{expCost(c) ? $(expCost(c)) : ''}</td>)}
                  <td className="num">{$(cols.reduce((s, c) => s + expCost(c), 0))}</td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>
      )}
      {on('costs') && cost && (
        <p className="small hj-daily-cost"><b>Labor cost:</b> {$(cost.labor)} · <b>Equipment cost:</b> {$(cost.equipment)} · <b>Total:</b> {$(cost.total)}</p>
      )}
    </>
  );
}

// D8: Materials, Subcontract Items, Expenses as two tables (received; installed).
export function MseTables({ full, materials, accounting }) {
  const { received, installed } = dailyMse(full, materials);
  const q = (v) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  const acct = (c) => (accounting && accounting[full.cols.find((x) => x.code === c)?.cost_code_id]) || c;
  return (
    <>
      <table className="data report small hj-mse" aria-label="Received">
        <thead><tr><th>MSE Code</th><th>Description</th><th>Unit</th><th className="num">Received Quantity</th></tr></thead>
        <tbody>
          {received.length ? received.map((r) => <tr key={r.id}><td>{r.code}</td><td>{r.description}</td><td>{r.unit}</td><td className="num">{q(r.quantity)}</td></tr>)
            : <tr><td colSpan={4} className="hj-no-data">No data available</td></tr>}
        </tbody>
      </table>
      <table className="data report small hj-mse" aria-label="Installed">
        <thead><tr><th>Cost Code</th><th>Description</th><th>MSE Code</th><th>MSE Description</th><th>Unit</th><th className="num">Installed Quantity</th></tr></thead>
        <tbody>
          {installed.length ? installed.map((r) => <tr key={r.id}><td>{acct(r.costCode)}</td><td>{r.costDescription}</td><td>{r.code}</td><td>{r.description}</td><td>{r.unit}</td><td className="num">{q(r.quantity)}</td></tr>)
            : <tr><td colSpan={6} className="hj-no-data">No data available</td></tr>}
        </tbody>
      </table>
    </>
  );
}

export const MEETING_LINK = 'Meeting Report PDF - Auto-generated by Safety';
export const INSPECTION_LINK = 'Inspection Report PDF - Auto-generated by Safety Inspections';

// D7: the job/day's safety meeting and inspection PDFs, made when clicked.
function SafetyLinks({ meetings, forms, onPdf }) {
  const [busy, setBusy] = useState('');
  async function meetingPdf(m) {
    setBusy(m.id);
    try {
      const [{ meetingReports }, { meetingReportPdf }] = await Promise.all([import('../safety/Meetings.jsx'), import('../../lib/pdf.js')]);
      onPdf(showPdf(meetingReportPdf(await meetingReports([m])), `MeetingReport_${m.id}.pdf`));
    } catch (e) { onPdf(null, friendly(e)); } finally { setBusy(''); }
  }
  async function formPdf(f) {
    setBusy(f.id);
    try {
      const [{ formReport }, { inspectionPdf }] = await Promise.all([import('../safety/InspectionDetail.jsx'), import('../../lib/pdf.js')]);
      const template = must(await db.from('safety_form_template').select('*').eq('id', f.template_id).maybeSingle());
      onPdf(showPdf(inspectionPdf([formReport({ form: f, template, job: f.job_number, location: null, names: {} })]), `RecordedInspectionReport_${f.id}.pdf`));
    } catch (e) { onPdf(null, friendly(e)); } finally { setBusy(''); }
  }
  if (!meetings.length && !forms.length) return null;
  return (
    <ul className="hj-daily-docs">
      {meetings.map((m) => <li key={m.id}><Icon name="file" size={12} /><button type="button" className="hj-link-btn" disabled={busy === m.id} onClick={() => meetingPdf(m)}>{MEETING_LINK}</button></li>)}
      {forms.map((f) => <li key={f.id}><Icon name="file" size={12} /><button type="button" className="hj-link-btn" disabled={busy === f.id} onClick={() => formPdf(f)}>{INSPECTION_LINK}</button></li>)}
    </ul>
  );
}

/*
 * D4, D6: one job on one day. "Daily Report - NAME (job#)" and "Date: M/D/YYYY"; a small strip
 * (not printed) with each card's status and its In PDF box; then the sections in HeavyJob's order,
 * each listing every foreman's card with the foreman on the right.
 */
export function DailyJob({ block, opts, data, off = new Set(), onToggle, imageSize = 'thumbnail', onPdf }) {
  const on = (k) => opts.includes(k);
  const fm = (full) => foremanOf(full.card, data.foremanCodes);
  const meetings = (data.meetings || []).filter((m) => m.job_number === block.job_number && m.meeting_date === block.work_date);
  const forms = (data.forms || []).filter((x) => x.job_number === block.job_number && x.work_date === block.work_date);
  const last = block.fulls.length - 1;
  return (
    <article className="hj-daily-job">
      <header className="hj-daily-title">
        <h2>{dailyTitle(block)}</h2>
        <div className="hj-daily-date">Date: {mdyDate(block.work_date)}</div>
      </header>
      <div className="hj-daily-strip no-print">
        {block.fulls.map(({ card }) => (
          <span key={card.id} className="hj-daily-cardref">
            <span className="hj-status-cell"><StatusIcon status={card.status} size={13} label={false} />{STATUS_LINE[card.status] || card.status}</span>
            <Link to={`/card/${card.id}`}>{card.foreman_name}{card.shift > 1 ? ` · Shift ${card.shift}` : ''}</Link>
            <label className="check"><input type="checkbox" checked={!off.has(card.id)} onChange={() => onToggle?.(card.id)} /> In PDF</label>
          </span>
        ))}
      </div>
      {on('diary') && block.fulls.map((full, i) => {
        const pics = on('pictures') ? (data.urls?.[full.card.id] || []) : [];
        const count = on('pictures') ? (data.photos?.[full.card.id] || []).length : 0;
        const links = i === last ? <SafetyLinks meetings={meetings} forms={forms} onPdf={onPdf} /> : null;
        const empty = !full.card.diary && !count && (i !== last || (!meetings.length && !forms.length));
        return (
          <DailySection key={`d${full.card.id}`} icon="book" title="Diary" foreman={fm(full)} empty={empty}>
            {full.card.diary && <p className="hj-diary-text">{full.card.diary}</p>}
            {pics.length > 0 && (
              <div className={`hj-daily-pics size-${imageSize}`}>
                {pics.map((p) => <a key={p.id || p.url} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" /></a>)}
              </div>
            )}
            {count > 0 && !pics.length && <p className="small muted">{count} picture{count === 1 ? '' : 's'}. <Link to={`/card/${full.card.id}`} className="no-print">Open the card to view</Link></p>}
            {links}
          </DailySection>
        );
      })}
      {on('notes') && block.fulls.map((full) => {
        const notes = full.cols.filter((c) => c.internal_note || c.inspector_note);
        const codeLabel = (c) => (on('accounting') && data.accounting?.[c.cost_code_id]) || c.code;
        return (
          <DailySection key={`n${full.card.id}`} icon="clipboard" title="Notes" foreman={fm(full)} empty={!notes.length}>
            <ul className="small hj-daily-notes">{notes.map((c) => (
              <li key={c.id}><b>{codeLabel(c)}</b> {c.internal_note}{c.inspector_note ? <span className="muted"> · Inspector: {c.inspector_note}</span> : ''}</li>
            ))}</ul>
          </DailySection>
        );
      })}
      {on('timecard') && block.fulls.map((full) => (
        <DailySection key={`t${full.card.id}`} icon="timecard" title="Time Card" foreman={fm(full)}>
          <TimeCardGrid full={full} opts={opts} data={data} />
        </DailySection>
      ))}
      {on('matl') && block.fulls.map((full) => (
        <DailySection key={`m${full.card.id}`} icon="tag" title="Materials, Subcontract Items, Expenses" foreman={fm(full)}>
          <MseTables full={full} materials={data.materials} accounting={on('accounting') ? data.accounting : null} />
        </DailySection>
      ))}
      {on('signatures') && block.fulls.map((full) => {
        const signBy = full.signs.reduce((m, s) => ((m[s.card_employee_id] ||= {})[s.question_id] = s.answer, m), {});
        const qs = data.questions || [];
        return (
          <DailySection key={`s${full.card.id}`} icon="pencil" title="Signatures" foreman={fm(full)} empty={!qs.length || !full.emps.length}>
            <table className="data report small">
              <thead><tr><th>Employee</th>{qs.map((q, i) => <th key={q.id} title={q.prompt}>Question {i + 1}</th>)}</tr></thead>
              <tbody>
                {full.emps.map((e) => (
                  <tr key={e.id}><td>{empName(e.employee)}</td>{qs.map((q) => <td key={q.id}>{(signBy[e.id]?.[q.id] || '').toUpperCase() || <span className="muted">—</span>}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </DailySection>
        );
      })}
    </article>
  );
}

// "No time cards on Wed 12/9" for one day, otherwise for the range.
export function noCardsText(from, to) {
  if (from && from === to) return `No time cards on ${dayLabel(from)}`;
  return 'No time cards for these filters';
}

/*
 * Empty Daily Report: say which day had nothing and offer the most recent day with cards
 * (on or before the end of the range, same job) as one click.
 */
export function NoCardsHint({ f, onShowDay }) {
  const latest = useRows(async () => {
    let q = db.from('time_card').select('work_date').lte('work_date', f.to).order('work_date', { ascending: false }).limit(1);
    if (f.job?.job_number) q = q.eq('job_number', f.job.job_number);
    const rows = must(await q);
    return rows?.[0]?.work_date || null;
  }, [f.to, f.job?.job_number]);
  const day = latest.rows;
  return (
    <div className="hj-empty-hint">
      <p className="muted">{noCardsText(f.from, f.to)}.</p>
      {day && day !== f.from && (
        <button type="button" className="hj-link-btn" onClick={() => onShowDay(day)}>Show most recent day with cards ({dayLabel(day)})</button>
      )}
    </div>
  );
}

export default function DailyReport({ title = 'Daily Report' }) {
  const { isOffice } = useSession();
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'today', value: { options: DAILY_DEFAULTS, optionsV: 2, eqOrder: 'entered', imageSize: 'thumbnail' } });
  const f = useKit(v);
  const opts = [...dailyOptions(v), ...(v.eqOrder === 'after' ? ['after'] : [])].filter((o) => o !== 'costs' || isOffice);
  const want = { pictures: opts.includes('pictures'), expected: opts.includes('expected') };
  const st = useRows(() => loadDaily(f, isOffice, want), [fkey(f), isOffice, want.pictures, want.expected]);
  const [off, setOff] = useState(new Set());
  const [pdf, setPdf] = useState(null);
  const [err, setErr] = useState('');
  // A failed load leaves rows as [] (the error shows above the report).
  const d = st.rows && st.rows.fulls ? st.rows : null;
  const blocks = useMemo(() => dailyJobBlocks(d?.fulls || []), [d]);

  function printPdf({ orientation = 'landscape', pageBreak = true } = {}) {
    setErr(''); setPdf(null);
    try {
      const chosen = (d?.fulls || []).filter((x) => !off.has(x.card.id));
      if (!chosen.length) { setErr('No time cards to print.'); return; }
      const doc = dailyReportPdf(chosen, {
        payClasses: d.payClasses, questions: d.questions, options: opts, materials: d.materials,
        foremanCodes: d.foremanCodes, coNumbers: d.coNumbers, accounting: opts.includes('accounting') ? d.accounting : null, orientation, pageBreak,
      });
      setPdf(showPdf(doc, `daily_report_${f.job ? `${f.job.job_number}_` : ''}${f.from}${f.to !== f.from ? `_${f.to}` : ''}.pdf`));
    } catch (e) { setErr(friendly(e)); }
  }
  // Every card the filters match (not only the ones shown), less the ones unticked under "In PDF".
  const ownerCards = async () => (await fetchAll(() => common(db.from('v_card_summary').select('id,job_number,job_name,work_date,status'), f, { scope: false })
    .neq('status', 'rejected').order('work_date').order('id'))).filter((c) => !off.has(c.id));
  const toggle = (id) => setOff((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <ReportPage
      title={title} value={v} onApply={setV} onPrintPdf={printPdf} firstVisit="daily-report" templates={false} printTab
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), dailyOptionsSection(isOffice)]}
    >
      <OwnerExportButton key={fkey(f)} from={f.from} to={f.to} getCards={ownerCards} disabled={st.loading} />
      <ErrorNote error={err} />
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <Loading st={st}>
        {d && (d.fulls.length === 0 ? (
          <NoCardsHint f={f} onShowDay={(day) => setV({ ...v, date: { preset: 'custom', from: day, to: day } })} />
        ) : (
          <>
            <p className="small muted no-print">
              {d.total > d.fulls.length ? `Showing the first ${d.fulls.length} of ${d.total} time cards; narrow the filters to see the rest. ` : `${d.fulls.length} time card${d.fulls.length === 1 ? '' : 's'}. `}
              The Print tab prints this report or makes a PDF of the cards ticked “In PDF”.
            </p>
            {blocks.map((b) => (
              <DailyJob key={b.id} block={b} opts={opts} data={d} off={off} onToggle={toggle} imageSize={v.imageSize || 'thumbnail'}
                onPdf={(p, e) => { if (e) setErr(e); else setPdf(p); }} />
            ))}
          </>
        ))}
      </Loading>
    </ReportPage>
  );
}
