import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { empName, hoursMap, hourKey } from './cards.js';
import { coColumnLabel } from './coColumns.js';
import { niceDate, niceTime } from './dates.js';
import { STATUS_TEXT } from './status.js';
import * as SAFETY_PDF from './safetyPdf.js';

const n = (v) => (v == null || v === '' ? '' : String(Number(v)));

const PDF_GREEN = [22, 101, 52]; // --primary
const NO_DATA = 'No data available';

/*
 * D10: the Daily Report PDF, laid out as the screen report. One block per job per day, titled
 * "Daily Report - JOB NAME (job#)" and "Date: M/D/YYYY"; inside it the sections Diary, Notes,
 * Time Card, Materials / Subcontract Items / Expenses (and Signatures when on), each listing every
 * foreman's card with "Foreman (employee#)" on the right. Empty sections say "No data available".
 * fulls: loadCard() results. extra: { payClasses, questions, options (the report's option keys;
 * every section when left out), materials { id: { code, description } }, foremanCodes (Map
 * card_id -> employee#), accounting { cost_code_id: code }, orientation, pageBreak (default true) }.
 */
export function dailyReportPdf(fulls, extra = {}) {
  const orientation = extra.orientation || 'landscape';
  const doc = new jsPDF({ orientation, unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const pcs = Object.fromEntries((extra.payClasses || []).map((p) => [p.id, p.code]));
  const qs = extra.questions || [];
  const opts = extra.options || ['diary', 'timecard', 'notes', 'matl', 'equipment', ...(qs.length ? ['signatures'] : [])];
  const on = (k) => opts.includes(k);
  const pageBreak = extra.pageBreak !== false;
  const codeLabel = (c) => (extra.accounting && extra.accounting[c.cost_code_id]) || c.code;
  const table = (o) => autoTable(doc, {
    styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: PDF_GREEN }, margin: { left: 40, right: 40 }, ...o,
  });
  let y = 40;
  const room = (need) => { if (y + need > H - 40) { doc.addPage(); y = 40; } };
  const after = () => { y = doc.lastAutoTable.finalY + 10; };
  const noData = () => { room(14); doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.text(NO_DATA, 40, y + 8); doc.setFont('helvetica', 'normal'); y += 16; };
  // Section header: title on the left, foreman on the right, a hairline under it.
  const head = (title, card) => {
    room(40);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(0);
    doc.text(title, 40, y + 10);
    const no = extra.foremanCodes?.get?.(card.id);
    doc.setFont('helvetica', 'normal');
    doc.text(`${card.foreman_name || ''}${no ? ` (${no})` : ''}`, W - 40, y + 10, { align: 'right' });
    doc.setDrawColor(200); doc.line(40, y + 14, W - 40, y + 14);
    y += 20;
  };

  const groups = new Map();
  for (const f of fulls) {
    const k = `${f.card.work_date}|${f.card.job_number}`;
    if (!groups.has(k)) groups.set(k, { card: f.card, fulls: [] });
    groups.get(k).fulls.push(f);
  }
  const blocks = [...groups.values()].sort((a, b) => String(a.card.work_date).localeCompare(String(b.card.work_date))
    || String(a.card.job_number).localeCompare(String(b.card.job_number), undefined, { numeric: true }));

  blocks.forEach((b, i) => {
    if (i > 0) { if (pageBreak) { doc.addPage(); y = 40; } else { room(80); y += 12; } }
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(b.card.work_date || '');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(0);
    doc.text(`Daily Report - ${String(b.card.job_name || '').toUpperCase()} (${b.card.job_number})`, 40, y + 10);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text(`Date: ${m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : ''}`, 40, y + 26);
    y += 40;

    if (on('diary')) {
      for (const f of b.fulls) {
        head('Diary', f.card);
        if (f.card.diary) {
          doc.setFontSize(9);
          const lines = doc.splitTextToSize(f.card.diary, W - 80);
          room(12 * lines.length);
          doc.text(lines, 40, y + 6);
          y += 12 * lines.length + 6;
        } else noData();
      }
    }
    if (on('notes')) {
      for (const f of b.fulls) {
        head('Notes', f.card);
        const notes = f.cols.filter((c) => c.internal_note || c.inspector_note);
        if (!notes.length) { noData(); continue; }
        table({ startY: y, head: [['Cost Code', 'Description', 'Internal Notes', 'Inspector Notes']], body: notes.map((c) => [codeLabel(c), c.description || '', c.internal_note || '', c.inspector_note || '']) });
        after();
      }
    }
    if (on('timecard')) {
      for (const f of b.fulls) {
        head('Time Card', f.card);
        const { cols, emps } = f;
        const eqs = on('equipment') ? f.eqs : [];
        const hm = hoursMap(f.hours);
        const vals = (kind, id) => cols.map((c) => Number(hm[hourKey(c.id, kind, id)]?.hours || 0));
        const sumCols = (kind, list) => cols.map((c) => list.reduce((s, r) => s + Number(hm[hourKey(c.id, kind, r.id)]?.hours || 0), 0));
        if (!emps.length && !eqs.length) { noData(); continue; }
        const body = [
          ...emps.map((e) => { const v = vals('e', e.id); return [`${e.employee?.employee_no || ''} ${empName(e.employee)}`.trim(), pcs[e.pay_class_id || e.employee?.pay_class_id] || '', ...v.map((x) => (x ? n(x) : '')), n(v.reduce((a, c) => a + c, 0))]; }),
          ...eqs.map((q) => { const v = vals('q', q.id); return [`${q.equipment?.equipment_no || ''} ${q.equipment?.description || ''}`.trim(), q.operator ? empName(q.operator) : '', ...v.map((x) => (x ? n(x) : '')), n(v.reduce((a, c) => a + c, 0))]; }),
        ];
        const lab = sumCols('e', emps);
        const eq = sumCols('q', eqs);
        const foot = [['Labor Hours', '', ...lab.map((x) => (x ? n(x) : '')), n(lab.reduce((a, c) => a + c, 0))]];
        if (on('equipment')) foot.push(['Equipment Hours', '', ...eq.map((x) => (x ? n(x) : '')), n(eq.reduce((a, c) => a + c, 0))]);
        foot.push(['Quantity', '', ...cols.map((c) => (c.hour_code_id || c.quantity == null ? '' : `${n(c.quantity)} ${(c.unit || '').toUpperCase()}`)), '']);
        table({
          startY: y, head: [['Employee / Equipment', 'Class / Operator', ...cols.map((c) => coColumnLabel(codeLabel(c), c, extra.coNumbers)), 'Total']], body, foot,
          footStyles: { fillColor: [231, 242, 234], textColor: 0 },
        });
        after();
      }
    }
    if (on('matl')) {
      for (const f of b.fulls) {
        head('Materials, Subcontract Items, Expenses', f.card);
        const mat = (id) => (extra.materials || {})[id] || null;
        const col = Object.fromEntries(f.cols.map((c) => [c.id, c]));
        const rec = [];
        const inst = [];
        for (const x of f.mats) {
          const ref = mat(x.material_id);
          const code = ref?.code || x.item || '';
          const desc = ref?.description || x.item || '';
          if (String(x.received_installed || '').toLowerCase() === 'installed') {
            const c = col[x.card_cost_code_id] || {};
            inst.push([c.code ? codeLabel(c) : '', c.description || '', code, desc, x.unit || '', n(x.quantity)]);
          } else rec.push([code, desc, x.unit || '', n(x.quantity)]);
        }
        for (const x of f.subs || []) rec.push([x.sub_name || '', x.description || '', x.unit || '', n(x.quantity)]);
        table({ startY: y, head: [['MSE Code', 'Description', 'Unit', 'Received Quantity']], body: rec.length ? rec : [[{ content: NO_DATA, colSpan: 4 }]] });
        after();
        table({ startY: y, head: [['Cost Code', 'Description', 'MSE Code', 'MSE Description', 'Unit', 'Installed Quantity']], body: inst.length ? inst : [[{ content: NO_DATA, colSpan: 6 }]] });
        after();
      }
    }
    if (on('signatures')) {
      for (const f of b.fulls) {
        head('Signatures', f.card);
        if (!qs.length || !f.emps.length) { noData(); continue; }
        const ans = Object.fromEntries(f.signs.map((s) => [`${s.card_employee_id}|${s.question_id}`, s.answer]));
        table({
          startY: y, head: [['Employee', ...qs.map((q, k) => `Question ${k + 1}`)]],
          body: f.emps.map((e) => [empName(e.employee), ...qs.map((q) => (ans[`${e.id}|${q.id}`] || '—').toUpperCase())]),
          styles: { fontSize: 7, cellPadding: 2 },
        });
        after();
        doc.setFontSize(7);
        qs.forEach((q, k) => { room(10); doc.text(`Question ${k + 1}: ${q.prompt}`, 40, y); y += 9; });
        y += 4;
      }
    }
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(7); doc.setTextColor(120);
    doc.text(`Printed ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })}  ·  page ${p} of ${pages}`, 40, H - 20);
    doc.setTextColor(0);
  }
  return doc;
}

// Show a finished PDF: open it in a new tab when the browser allows it, otherwise download it.
// Returns { url, filename, opened } so the page can also show its own Open / Download links.
export function showPdf(doc, filename) {
  const url = URL.createObjectURL(doc.output('blob'));
  let opened = false;
  try { opened = !!window.open(url, '_blank'); } catch { opened = false; }
  if (!opened) doc.save(filename);
  return { url, filename, opened };
}

// A report grid as a landscape table (the grid toolbar's Export to PDF).
// columns: [{ label, get(row) }] (the visible columns); subtitle: the report's filter line.
export function gridPdf(title, columns, rows, subtitle = '', filename = 'report.pdf') {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(String(title || 'Report'), 40, 40);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text('The Allen Company', 752, 40, { align: 'right' });
  if (subtitle) doc.text(String(subtitle), 40, 56);
  const cell = (v) => (v == null ? '' : String(v));
  autoTable(doc, {
    startY: subtitle ? 66 : 52,
    head: [columns.map((c) => cell(c.label))],
    body: rows.length ? rows.map((r) => columns.map((c) => cell(c.get(r)))) : [['Nothing to display']],
    styles: { fontSize: 7, cellPadding: 2.5 }, headStyles: { fillColor: [22, 101, 52] },
    alternateRowStyles: { fillColor: [245, 245, 245] }, margin: { left: 40, right: 40 },
  });
  return showPdf(doc, filename);
}

// One-day digest across all jobs. d = { date, cards, prod, mats, subs, missing }
export function digestPdf(d) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const head = { fillColor: [22, 101, 52] };
  const opts = (y) => ({ startY: y, styles: { fontSize: 8, cellPadding: 3 }, headStyles: head, margin: { left: 40, right: 40 } });
  let y = 40;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text('Daily Digest', 40, y);
  doc.setFontSize(10); doc.setFont('helvetica', 'normal');
  doc.text('The Allen Company', 752, y, { align: 'right' });
  y += 16;
  doc.text(niceDate(d.date), 40, y);
  const after = () => doc.lastAutoTable.finalY + 22;
  const title = (t, at) => { doc.setFont('helvetica', 'bold'); doc.text(t, 40, at); doc.setFont('helvetica', 'normal'); return at + 6; };

  y = title('Time cards', y + 22);
  autoTable(doc, { ...opts(y), head: [['Job', 'Name', 'Foreman', 'Status', 'Crew', 'Labor h', 'Equip h', 'Photos', 'Sign-off issues']],
    body: d.cards.length ? d.cards.map((c) => [c.job_number, c.job_name || '', c.foreman_name, STATUS_TEXT[c.status] || c.status, c.crew_count, n(c.labor_hours), n(c.equipment_hours), c.photo_count,
      [c.signoffs_no ? `${c.signoffs_no} no` : '', c.signoffs_missing ? `${c.signoffs_missing} missing` : ''].filter(Boolean).join(', ')]) : [['No cards']] });
  if (d.missing.length) {
    y = title('Scheduled with no card', after());
    autoTable(doc, { ...opts(y), head: [['Foreman', 'Superintendent', 'Scheduled jobs']], body: d.missing.map((m) => [m.foreman_name, m.superintendent_code || '', m.scheduled_job_numbers?.length ? m.scheduled_job_numbers.join(', ') : m.scheduled_jobs || '']) });
  }
  if (d.prod.length) {
    y = title('Production', after());
    autoTable(doc, { ...opts(y), head: [['Job', 'Cost code', 'Description', 'Qty', 'Unit', 'Labor h', 'Units / labor h']],
      body: d.prod.map((p) => [p.job_number, p.code, p.description || '', n(p.quantity), p.unit || '', n(p.labor_hours), n(p.units_per_labor_hour)]) });
  }
  if (d.mats.length) {
    y = title('Materials', after());
    autoTable(doc, { ...opts(y), head: [['Job', 'Item', 'Qty', 'Unit', 'Vendor', 'Ticket', 'Cost code']],
      body: d.mats.map((m) => [m.job_number, m.item || m.material_code || '', n(m.quantity), m.unit || '', m.vendor || '', m.ticket_number || '', m.cost_code || '']) });
  }
  if (d.subs.length) {
    y = title('Subcontractors', after());
    autoTable(doc, { ...opts(y), head: [['Job', 'Subcontractor', 'Work', 'Qty', 'Unit', 'Workers', 'Hours']],
      body: d.subs.map((s) => [s.job_number, s.subcontractor || '', s.description || '', n(s.quantity), s.unit || '', n(s.workers), n(s.hours)]) });
  }
  const diaries = d.cards.filter((c) => c.diary);
  if (diaries.length) {
    y = title('Diary', after());
    autoTable(doc, { ...opts(y), head: [['Job', 'Foreman', 'Notes']], columnStyles: { 2: { cellWidth: 520 } },
      body: diaries.map((c) => [c.job_number, c.foreman_name, c.diary]) });
  }
  return doc;
}

// T&M change order summary. d = { co, sheet, lines, totals, approvedOnly }
export function changeOrderPdf({ co, sheet, lines, totals, approvedOnly }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const $ = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
  const head = { fillColor: [22, 101, 52] };
  const R = 572;
  let y = 44;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text('T&M Change Order Summary', 40, y);
  doc.setFontSize(10); doc.setFont('helvetica', 'normal');
  doc.text('The Allen Company', R, y, { align: 'right' });
  y += 18;
  doc.text(`Job ${co.job_number}  ${co.job_name || ''}`, 40, y);
  doc.text(`Change order ${co.co_number}`, R, y, { align: 'right' });
  y += 14;
  doc.setFont('helvetica', 'bold'); doc.text(co.title, 40, y); doc.setFont('helvetica', 'normal');
  if (co.customer_ref) doc.text(`Customer ref ${co.customer_ref}`, R, y, { align: 'right' });
  y += 14;
  if (co.description) { const t = doc.splitTextToSize(co.description, R - 40); doc.text(t, 40, y); y += t.length * 12; }
  const dates = lines.map((l) => l.work_date).filter(Boolean).sort();
  doc.setFontSize(9);
  doc.text(`${dates.length ? `Work ${niceDate(dates[0])} to ${niceDate(dates[dates.length - 1])}` : ''}${sheet ? `   ·   Rates: ${sheet.name}` : ''}${approvedOnly ? '   ·   Approved time cards only' : ''}`, 40, y + 2);
  y += 10;

  autoTable(doc, {
    startY: y + 6, head: [['', 'Subtotal', 'Markup', 'Total']], headStyles: head, styles: { fontSize: 9, cellPadding: 3 }, margin: { left: 40, right: 40 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    body: [...totals.rows.filter((r) => r.count).map((r) => [r.label, $(r.subtotal), r.pct ? `${r.pct}%  ${$(r.markup)}` : '', $(r.total)]),
      [{ content: 'Total', styles: { fontStyle: 'bold' } }, '', '', { content: $(totals.total), styles: { fontStyle: 'bold' } }]],
  });

  const TYPES = [['labor', 'Labor'], ['equipment', 'Equipment'], ['material', 'Materials'], ['sub', 'Subcontractors'], ['other', 'Other']];
  for (const [k, label] of TYPES) {
    const ls = lines.filter((l) => l.line_type === k);
    if (!ls.length) continue;
    const y2 = doc.lastAutoTable.finalY + 20;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(label, 40, y2); doc.setFont('helvetica', 'normal');
    autoTable(doc, {
      startY: y2 + 6, headStyles: head, styles: { fontSize: 8, cellPadding: 2.5 }, margin: { left: 40, right: 40 },
      columnStyles: { 3: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
      head: [['Date', 'Description', 'Cost code', 'Qty', 'Unit', 'Rate', 'Amount']],
      body: ls.map((l) => [l.work_date ? niceDate(l.work_date) : '', [l.ref, l.description, k === 'labor' || k === 'equipment' ? l.class && `(${l.class})` : ''].filter(Boolean).join(' '),
        l.cost_code || '', l.quantity == null ? '' : String(Number(l.quantity)), l.unit || '', l.unit_price == null ? '' : $(l.unit_price), l.amount == null ? 'not priced' : $(l.amount)]),
      foot: [['', `${ls.length} line${ls.length === 1 ? '' : 's'}`, '', k === 'labor' || k === 'equipment' ? String(ls.reduce((s, l) => s + Number(l.quantity || 0), 0)) : '', '', '', $(ls.reduce((s, l) => s + Number(l.amount || 0), 0))]],
      footStyles: { fillColor: [238, 244, 239], textColor: 20, fontStyle: 'bold', halign: 'right' },
    });
  }

  let y3 = doc.lastAutoTable.finalY + 40;
  if (y3 > 700) { doc.addPage(); y3 = 80; }
  doc.setFontSize(9);
  doc.text('Accepted by (customer): ______________________________   Date: ____________', 40, y3);
  doc.text('The Allen Company: ______________________________   Date: ____________', 40, y3 + 26);
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`CO ${co.co_number} · page ${i} of ${pages}`, R, 770, { align: 'right' }); doc.setTextColor(0); }
  return doc;
}

// One T&M ticket for the customer to sign. { t, lines (v_tm_ticket_lines), totals, sheet }
export function tmTicketPdf({ t, lines, totals, sheet }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const $ = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
  const head = { fillColor: [22, 101, 52] };
  const R = 572;
  let y = 44;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text('T&M Ticket', 40, y);
  doc.setFontSize(10); doc.setFont('helvetica', 'normal');
  doc.text('The Allen Company', R, y, { align: 'right' });
  y += 18;
  doc.text(`Job ${t.job_number}  ${t.job_name || ''}`, 40, y);
  doc.setFont('helvetica', 'bold'); doc.text(`Ticket ${t.ticket_number}`, R, y, { align: 'right' }); doc.setFont('helvetica', 'normal');
  y += 14;
  doc.text(`Date ${niceDate(t.work_date)}`, 40, y);
  if (t.change_order) doc.text(`Change order ${t.change_order.co_number} ${t.change_order.title}${t.change_order.customer_ref ? ` (ref ${t.change_order.customer_ref})` : ''}`, R, y, { align: 'right' });
  y += 14;
  if (t.description) { const d = doc.splitTextToSize(`Work done: ${t.description}`, R - 40); doc.text(d, 40, y); y += d.length * 12; }
  doc.setFontSize(9);
  if (sheet) doc.text(`Rates: ${sheet.name}`, 40, y + 2);
  y += 8;

  const TYPES = [['labor', 'Labor'], ['equipment', 'Equipment'], ['material', 'Materials'], ['sub', 'Subcontractors'], ['other', 'Other']];
  let last = y;
  for (const [k, label] of TYPES) {
    const ls = lines.filter((l) => l.line_type === k);
    if (!ls.length) continue;
    const y2 = (doc.lastAutoTable ? doc.lastAutoTable.finalY : last) + 20;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(label, 40, y2); doc.setFont('helvetica', 'normal');
    const item = (l) => (k === 'labor' ? [l.employee_no, l.employee_name, l.pay_class && `(${l.pay_class})`, l.description]
      : k === 'equipment' ? [l.equipment_no, l.equipment_description, l.description] : [l.description]).filter(Boolean).join(' ');
    const amt = ls.reduce((s, l) => s + Number(l.amount || 0), 0);
    autoTable(doc, {
      startY: y2 + 6, headStyles: head, styles: { fontSize: 8, cellPadding: 2.5 }, margin: { left: 40, right: 40 },
      columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      head: [['Item', 'Qty', 'Unit', 'Rate', 'Amount']],
      body: ls.map((l) => [item(l), n(l.quantity), l.unit || '', l.rate == null ? 'no rate' : $(l.rate), $(l.amount)]),
      foot: [[`${label} subtotal`, '', '', '', $(amt)]],
      footStyles: { fillColor: [238, 244, 239], textColor: 20, fontStyle: 'bold', halign: 'right' },
    });
  }

  autoTable(doc, {
    startY: (doc.lastAutoTable ? doc.lastAutoTable.finalY : last) + 20, head: [['', 'Subtotal', 'Markup', 'Total']], headStyles: head,
    styles: { fontSize: 9, cellPadding: 3 }, margin: { left: 300, right: 40 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    body: [...totals.rows.filter((r) => r.count).map((r) => [r.label, $(r.amount), r.pct ? `${r.pct}%  ${$(r.markup)}` : '', $(r.total)]),
      [{ content: 'Ticket total', styles: { fontStyle: 'bold' } }, '', '', { content: $(totals.total), styles: { fontStyle: 'bold' } }]],
  });

  let y3 = doc.lastAutoTable.finalY + 44;
  if (y3 > 690) { doc.addPage(); y3 = 80; }
  doc.setFontSize(9);
  doc.text(`Customer representative${t.customer_rep ? ` (${t.customer_rep})` : ''}: ______________________________   Date: ____________`, 40, y3);
  doc.text('The Allen Company: ______________________________   Date: ____________', 40, y3 + 28);
  doc.setFontSize(8); doc.setTextColor(110);
  doc.text('Signing confirms the labor, equipment and materials listed were used for this work. Pricing per the rate sheet shown.', 40, y3 + 50);
  doc.setTextColor(0);
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`T&M ${t.job_number}-${t.ticket_number} · page ${i} of ${pages}`, R, 770, { align: 'right' }); doc.setTextColor(0); }
  return doc;
}

// ---------------------------------------------------------------------------
// Safety reports (Meeting History, Inspection History). Built on the Allen header.
// ---------------------------------------------------------------------------
const PINK = [255, 224, 178]; // #ffe0b2, the HCSS section header fill
const dash = (v) => (v == null || v === '' ? '—' : String(v));

// Two columns of "Label: value" lines from y; returns the next y.
function keyValues(doc, y, left, right, { x1 = 40, x2 = null } = {}) {
  const w = doc.internal.pageSize.getWidth();
  const rx = x2 ?? w / 2 + 20;
  const line = (x, yy, [k, v]) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(`${k}:`, x, yy);
    doc.setFont('helvetica', 'normal');
    const lines = doc.splitTextToSize(dash(v), w / 2 - 130);
    doc.text(lines, x + 100, yy);
    return yy + 13 * Math.max(1, lines.length);
  };
  let a = y; let b = y;
  for (const kv of left) a = line(x1, a, kv);
  for (const kv of right) b = line(rx, b, kv);
  return Math.max(a, b);
}

function heading(doc, y, text) {
  const w = doc.internal.pageSize.getWidth();
  if (y > doc.internal.pageSize.getHeight() - 80) { doc.addPage(); y = 50; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(0);
  doc.text(text, 40, y);
  doc.setDrawColor(200); doc.line(40, y + 4, w - 40, y + 4);
  return y + 18;
}

/*
 * Safety Meeting Report, one meeting per page.
 * reports: [{ meeting, job, recorder, type, subject, attendees: [{ code, name, onsite, attended, signed_at }],
 *             docs: [{ name, url }] }]
 * opts: { attendance, documents, signatures } (all on by default)
 */
export function meetingReportPdf(reports, opts = {}) {
  const o = { attendance: true, documents: true, signatures: true, ...opts };
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const { allenHeader, pageNumbers, GREEN } = SAFETY_PDF;
  (reports.length ? reports : [null]).forEach((r, i) => {
    if (i > 0) doc.addPage();
    let y = allenHeader(doc, 'Allen Company', 'Safety Meeting Report');
    if (!r) { doc.setFontSize(10); doc.text('No data available in table', 40, y); return; }
    const m = r.meeting;
    y = keyValues(doc, y, [
      ['Meeting Date', niceDate(m.meeting_date)],
      ['Job', r.job || 'Company-wide'],
      ['Recorder', r.recorder],
      ['Duration', '—'],
      ['Total training hours', '—'],
      ['Meeting Type', r.type || 'Meeting'],
    ], [
      ['Created Date', m.created_at ? niceTime(m.created_at) : ''],
      ['Meeting Sent', '—'],
      ['Meeting Received', '—'],
      ['Scheduled For', niceDate(m.meeting_date)],
    ]);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    const subj = doc.splitTextToSize(r.subject || m.topic || '', doc.internal.pageSize.getWidth() - 80);
    doc.text(subj, 40, y + 8);
    y += 14 * subj.length + 10;
    if (m.leader) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(`Led by: ${m.leader}`, 40, y); y += 13; }
    if (m.notes) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const lines = doc.splitTextToSize(m.notes, doc.internal.pageSize.getWidth() - 80);
      doc.text(lines, 40, y); y += 12 * lines.length + 4;
    }
    const att = r.attendees || [];
    if (o.attendance) {
      y = heading(doc, y + 6, 'ATTENDANCE');
      const emp = att.filter((a) => a.employee);
      const onsite = emp.length;
      const attended = emp.filter((a) => a.attended).length;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      doc.text(`Employees: ${onsite ? Math.round((attended / onsite) * 100) : 0}% (${onsite} on site, ${attended} attended)`, 40, y);
      autoTable(doc, {
        startY: y + 6,
        head: [['Code', 'Name', 'On-site', 'Attended']],
        body: att.length ? att.map((a) => [a.code || '', a.name, a.onsite ? 'X' : '', a.attended ? 'X' : '']) : [['', 'No attendees', '', '']],
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: GREEN },
        columnStyles: { 2: { halign: 'center' }, 3: { halign: 'center' } },
        margin: { left: 40, right: 40 },
      });
      y = doc.lastAutoTable.finalY + 14;
    }
    if (o.documents) {
      y = heading(doc, y, 'DOCUMENTS');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      if (!(r.docs || []).length) { doc.text('No documents', 40, y); y += 13; }
      for (const d of r.docs || []) {
        if (d.url) { doc.setTextColor(...GREEN); doc.textWithLink(d.name, 40, y, { url: d.url }); doc.setTextColor(0); } else doc.text(d.name, 40, y);
        y += 13;
      }
      y += 6;
    }
    if (o.signatures) {
      y = heading(doc, y, 'SIGNATURES');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const signed = att.filter((a) => a.signed_at);
      if (!signed.length) { doc.text('No signatures', 40, y); y += 13; }
      for (const a of signed) {
        if (y > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 50; }
        doc.text(`${a.name} — signed ${niceTime(a.signed_at)}`, 40, y); y += 13;
      }
    }
  });
  return pageNumbers(doc);
}

/*
 * Inspection report, one inspection per page (or more when long).
 * reports: [{ name, date, job, location, type, equipment, inspector, recordedBy, created, sent, received,
 *             notes, counts, photos, sections: [{ section, items: [{ label, answer, value, status }] }] }]
 * opts: { passed: print passed items, photos: print photo counts }
 */
export function inspectionPdf(reports, opts = {}) {
  const o = { passed: true, photos: true, ...opts };
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const { allenHeader, pageNumbers, GREEN } = SAFETY_PDF;
  const w = doc.internal.pageSize.getWidth();
  (reports.length ? reports : [null]).forEach((r, i) => {
    if (i > 0) doc.addPage();
    let y = allenHeader(doc, 'ALLEN COMPANY', String(r?.name || 'Inspections').toUpperCase());
    if (!r) { doc.setFontSize(10); doc.text('No data available in table', 40, y); return; }
    autoTable(doc, {
      startY: y,
      head: [[{ content: 'GENERAL INFORMATION', colSpan: 4 }]],
      body: [
        ['Inspection Date', dash(r.date), 'Created Date', dash(r.created)],
        ['Job', dash(r.job), 'Inspection Sent', dash(r.sent)],
        ['Location', dash(r.location), 'Inspection Received', dash(r.received)],
        ['Inspection Type', dash(r.type), '', ''],
        ...(r.equipment ? [['Equipment', r.equipment, '', '']] : []),
        ['Inspector', dash(r.inspector), '', ''],
        ['Recorded By', dash(r.recordedBy), '', ''],
      ],
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: PINK, textColor: 0 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 95 }, 2: { fontStyle: 'bold', cellWidth: 105 } },
      margin: { left: 40, right: 40 },
    });
    y = doc.lastAutoTable.finalY + 14;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold'); doc.text('Notes:', 40, y);
    doc.setFont('helvetica', 'normal');
    const notes = doc.splitTextToSize(r.notes || '(no notes)', w - 120);
    doc.text(notes, 80, y); y += 12 * notes.length + 4;
    const c = r.counts || { total: 0, failed: 0 };
    doc.setFont('helvetica', 'bold'); doc.text(`Summary: Total Items: ${c.total}`, 40, y);
    doc.setTextColor(185, 28, 28); doc.text(`! ${c.failed} Failed`, 200, y); doc.setTextColor(0);
    y += 12;
    if (o.photos && r.photos) { doc.setFont('helvetica', 'normal'); doc.text(`Photos: ${r.photos}`, 40, y); y += 12; }
    for (const s of r.sections || []) {
      const items = s.items.filter((it) => o.passed || it.answer === 'no' || it.answer === undefined);
      if (!items.length) continue;
      const body = [];
      for (const it of items) {
        if (it.answer === 'no') {
          body.push([it.label, '! Failed']);
          body.push([{ content: `Follow-Up    Status: ${it.status || 'Failed'}`, colSpan: 2, styles: { textColor: [120, 120, 120], fontSize: 7 } }]);
        } else if (it.answer === 'yes') body.push([it.label, 'Passed']);
        else if (it.answer === 'na') body.push([it.label, 'N/A']);
        else body.push([it.label, dash(it.value)]);
      }
      autoTable(doc, {
        startY: y + 4,
        head: [[{ content: s.section.toUpperCase(), colSpan: 2 }]],
        body,
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: PINK, textColor: 0 },
        columnStyles: { 1: { cellWidth: 120 } },
        didParseCell: (d) => { if (d.section === 'body' && d.column.index === 1 && d.cell.raw === '! Failed') d.cell.styles.textColor = [185, 28, 28]; },
        margin: { left: 40, right: 40 },
      });
      y = doc.lastAutoTable.finalY + 6;
    }
  });
  return pageNumbers(doc);
}
