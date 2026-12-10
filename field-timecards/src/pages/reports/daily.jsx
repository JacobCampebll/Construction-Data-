import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { loadCard, empName, hoursMap, hourKey } from '../../lib/cards.js';
import { dailyReportPdf, showPdf } from '../../lib/pdf.js';
import { cardTitleDate, interleaveRows, STATUS_LINE } from '../../lib/timecards.js';
import { dayLabel } from '../../lib/dates.js';
import { ErrorNote, PdfReady } from '../../components/ui.jsx';
import StatusIcon from '../../components/hj/StatusIcon.jsx';
import { useRows, Loading, n2, common, PENDING } from './kit.jsx';
import { fkey } from './detail.jsx';
import { ReportPage, useReportFilter, useForemen, useKit, sec } from './panel.jsx';

export const DAILY_OPTIONS = [
  ['accounting', 'Use Accounting Codes'],
  ['diary', 'Diary + Pictures'],
  ['timecard', 'Time Card'],
  ['notes', 'Cost Code Notes'],
  ['matl', 'Matl-Sub-Exp'],
  ['signatures', 'Signatures'],
  ['equipment', 'Include Equipment'],
];
export const DAILY_DEFAULTS = ['diary', 'timecard', 'notes', 'matl', 'signatures', 'equipment'];
const MAX_CARDS = 30;
const $ = (v) => Number(v || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

async function loadDaily(f, isOffice) {
  // Date, Jobs (Active / tags / custom) and Foremen as on every report (common).
  const q = common(db.from('time_card').select('id,status,job_number'), f, { scope: false }).neq('status', 'rejected')
    .order('work_date').order('job_number').order('foreman_name').limit(500);
  if (q.pending) throw PENDING;
  const keep = q.keepJobs;
  const ids = must(await q).filter((c) => !keep || keep.has(c.job_number)).map((c) => c.id);
  const fulls = (await Promise.all(ids.slice(0, MAX_CARDS).map((id) => loadCard(id)))).filter(Boolean);
  const shown = fulls.map((x) => x.card.id);
  const codeIds = [...new Set(fulls.flatMap((x) => x.cols.map((c) => c.cost_code_id)).filter(Boolean))];
  const [payClasses, questions, photos, codes, costs] = await Promise.all([
    db.from('pay_class').select('id,code').then(must),
    db.from('signoff_question').select('id,prompt,sort').eq('active', true).order('sort').then(must),
    shown.length ? db.from('card_photo').select('id,card_id,caption').in('card_id', shown).then(must) : [],
    codeIds.length ? db.from('cost_code').select('id,accounting_code').in('id', codeIds).then(must) : [],
    // Costs are office only; the view returns nothing to anyone else.
    isOffice && shown.length ? db.from('v_hours_cost').select('card_id,total_cost').in('card_id', shown).limit(20000).then(must) : [],
  ]);
  const costByCard = {};
  for (const c of costs) costByCard[c.card_id] = (costByCard[c.card_id] || 0) + Number(c.total_cost || 0);
  return {
    total: ids.length, fulls, payClasses, questions,
    photos: photos.reduce((m, p) => ((m[p.card_id] ||= []).push(p), m), {}),
    accounting: Object.fromEntries(codes.map((c) => [c.id, c.accounting_code])),
    costByCard,
  };
}

// One card as it prints on the daily report.
export function DailyCard({ full, opts, data, selected, onToggle }) {
  const { card, cols, emps, eqs, hours, mats, subs, signs } = full;
  const on = (k) => opts.includes(k);
  const hm = useMemo(() => hoursMap(hours), [hours]);
  const pcs = Object.fromEntries((data.payClasses || []).map((p) => [p.id, p.code]));
  const codeLabel = (c) => (on('accounting') && data.accounting?.[c.cost_code_id]) || c.code;
  const rows = !on('equipment')
    ? emps.map((e) => ({ type: 'emp', key: `e:${e.id}`, row: e }))
    : opts.includes('after')
      ? [...emps.map((e) => ({ type: 'emp', key: `e:${e.id}`, row: e })), ...eqs.map((q) => ({ type: 'eq', key: `q:${q.id}`, row: q }))]
      : interleaveRows(emps, eqs).filter((r) => r.type !== 'group');
  const hrs = (col, r) => Number(hm[hourKey(col.id, r.type === 'emp' ? 'e' : 'q', r.row.id)]?.hours || 0);
  const rowTotal = (r) => cols.reduce((s, c) => s + hrs(c, r), 0);
  const notes = cols.filter((c) => c.internal_note || c.inspector_note);
  const signBy = signs.reduce((m, s) => ((m[s.card_employee_id] ||= {})[s.question_id] = s.answer, m), {});
  const photos = data.photos?.[card.id] || [];
  return (
    <article className="hj-daily-card">
      <header className="hj-daily-head">
        <div>
          <h3><Link to={`/card/${card.id}`}>{card.job_number} {card.job_name}</Link></h3>
          <div className="small">{cardTitleDate(card.work_date)} · Foreman {card.foreman_name}{card.shift > 1 ? ` · Shift ${card.shift}` : ''}</div>
        </div>
        <div className="hj-daily-status">
          <span className="hj-status-cell"><StatusIcon status={card.status} size={13} label={false} />{STATUS_LINE[card.status] || card.status}</span>
          <label className="check no-print"><input type="checkbox" checked={selected} onChange={onToggle} /> In PDF</label>
        </div>
      </header>
      {on('timecard') && (
        <div className="grid-scroll">
          <table className="data report hj-daily-grid">
            <thead>
              <tr>
                <th>Employee / Equipment</th>
                {cols.map((c) => <th key={c.id} className="num" title={c.description}>{codeLabel(c)}<br /><small>{c.description}</small></th>)}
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
              {!rows.length && <tr><td colSpan={cols.length + 2} className="muted">No employees on this card.</td></tr>}
            </tbody>
            <tfoot>
              <tr className="tc-qty-row">
                <td>Quantity</td>
                {cols.map((c) => <td key={c.id} className="num">{c.hour_code_id || c.quantity == null ? '' : `${n2(c.quantity)} ${(c.unit || '').toUpperCase()}`}</td>)}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {on('notes') && notes.length > 0 && (
        <section className="hj-daily-sec">
          <h4>Cost Code Notes</h4>
          <ul className="small">{notes.map((c) => (
            <li key={c.id}><b>{codeLabel(c)}</b> {c.internal_note}{c.inspector_note ? <span className="muted"> · Inspector: {c.inspector_note}</span> : ''}</li>
          ))}</ul>
        </section>
      )}
      {on('matl') && (mats.length > 0 || subs.length > 0) && (
        <section className="hj-daily-sec">
          <h4>Materials, Subcontractors and Expenses</h4>
          <table className="data report small">
            <thead><tr><th>Type</th><th>Item</th><th className="num">Qty</th><th>Unit</th><th>Vendor / Sub</th><th>Ticket</th></tr></thead>
            <tbody>
              {mats.map((m) => <tr key={m.id}><td>Material</td><td>{m.item}</td><td className="num">{n2(m.quantity)}</td><td>{m.unit}</td><td>{m.vendor_name}</td><td>{m.ticket_number}</td></tr>)}
              {subs.map((s) => <tr key={s.id}><td>Subcontract</td><td>{s.description}</td><td className="num">{n2(s.quantity)}</td><td>{s.unit}</td><td>{s.sub_name}</td><td>{s.ticket_number}</td></tr>)}
            </tbody>
          </table>
        </section>
      )}
      {on('diary') && (card.diary || photos.length > 0) && (
        <section className="hj-daily-sec">
          <h4>Diary</h4>
          {card.diary && <p className="hj-diary-text">{card.diary}</p>}
          {photos.length > 0 && <p className="small muted">{photos.length} picture{photos.length === 1 ? '' : 's'}{photos.some((p) => p.caption) ? `: ${photos.map((p) => p.caption).filter(Boolean).join('; ')}` : ''}. <Link to={`/card/${card.id}`} className="no-print">Open the card to view</Link></p>}
        </section>
      )}
      {on('signatures') && data.questions?.length > 0 && emps.length > 0 && (
        <section className="hj-daily-sec">
          <h4>Signatures</h4>
          <table className="data report small">
            <thead><tr><th>Employee</th>{data.questions.map((q, i) => <th key={q.id} title={q.prompt}>Question {i + 1}</th>)}</tr></thead>
            <tbody>
              {emps.map((e) => (
                <tr key={e.id}><td>{empName(e.employee)}</td>{data.questions.map((q) => <td key={q.id}>{signBy[e.id]?.[q.id] || <span className="muted">—</span>}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {on('costs') && data.costByCard?.[card.id] != null && (
        <p className="small hj-daily-cost"><b>Labor and equipment cost:</b> {$(data.costByCard[card.id])}</p>
      )}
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
  const [v, setV] = useReportFilter({ preset: 'today', value: { options: DAILY_DEFAULTS, eqOrder: 'entered' } });
  const f = useKit(v);
  const opts = [...(v.options || []), ...(v.eqOrder === 'after' ? ['after'] : [])].filter((o) => o !== 'costs' || isOffice);
  const st = useRows(() => loadDaily(f, isOffice), [fkey(f), isOffice]);
  const [off, setOff] = useState(new Set());
  const [pdf, setPdf] = useState(null);
  const [err, setErr] = useState('');
  const d = st.rows;

  function print() {
    setErr(''); setPdf(null);
    try {
      const chosen = (d?.fulls || []).filter((x) => !off.has(x.card.id));
      if (!chosen.length) { setErr('No time cards to print.'); return; }
      const doc = dailyReportPdf(chosen, { payClasses: d.payClasses, questions: d.questions });
      setPdf(showPdf(doc, `daily_report_${f.job ? `${f.job.job_number}_` : ''}${f.from}${f.to !== f.from ? `_${f.to}` : ''}.pdf`));
    } catch (e) { setErr(friendly(e)); }
  }

  return (
    <ReportPage
      title={title} value={v} onApply={setV} onPrint={print} firstVisit="daily-report" templates={false} printTab
      sections={[
        sec.date(), sec.jobs(), sec.foremen(foremen),
        sec.checks('options', 'Options', [...DAILY_OPTIONS, ...(isOffice ? [['costs', 'Show Costs']] : [])]),
        sec.radio('eqOrder', 'Display Equipment', [['entered', 'As Entered'], ['after', 'After Labor']], 'equipment'),
      ]}
    >
      <ErrorNote error={err} />
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <Loading st={st}>
        {d && (d.fulls.length === 0 ? (
          <NoCardsHint f={f} onShowDay={(day) => setV({ ...v, date: { preset: 'custom', from: day, to: day } })} />
        ) : (
          <>
            <p className="small muted no-print">
              {d.total > d.fulls.length ? `Showing the first ${d.fulls.length} of ${d.total} time cards; narrow the filters to see the rest. ` : `${d.fulls.length} time card${d.fulls.length === 1 ? '' : 's'}. `}
              The Print button makes the daily report PDF of the cards ticked “In PDF”.
            </p>
            {d.fulls.map((full) => (
              <DailyCard
                key={full.card.id} full={full} opts={opts} data={d} selected={!off.has(full.card.id)}
                onToggle={() => setOff((s) => { const n = new Set(s); n.has(full.card.id) ? n.delete(full.card.id) : n.add(full.card.id); return n; })}
              />
            ))}
          </>
        ))}
      </Loading>
    </ReportPage>
  );
}
