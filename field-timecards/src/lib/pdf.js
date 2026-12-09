import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { empName, hoursMap, hourKey } from './cards.js';
import { niceDate, niceTime } from './dates.js';
import { STATUS_TEXT } from './status.js';

const n = (v) => (v == null || v === '' ? '' : String(Number(v)));

// One PDF, one section per card. full = output of loadCard(); extra = { pay_classes, questions }
export function dailyReportPdf(fulls, extra = {}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const pcs = Object.fromEntries((extra.payClasses || []).map((p) => [p.id, p.code]));
  const qs = extra.questions || [];

  fulls.forEach((f, i) => {
    if (i > 0) doc.addPage();
    const { card, cols, emps, eqs, mats, signs } = f;
    const subs = f.subs || [];
    const hm = hoursMap(f.hours);
    let y = 40;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text('Daily Field Report', 40, y);
    doc.setFontSize(10); doc.setFont('helvetica', 'normal');
    doc.text(`The Allen Company`, 752, y, { align: 'right' });
    y += 18;
    doc.text(`Job ${card.job_number}  ${card.job_name || ''}`, 40, y);
    doc.text(`${niceDate(card.work_date)}  ·  Shift ${card.shift}`, 752, y, { align: 'right' });
    y += 14;
    doc.text(`Foreman: ${card.foreman_name}`, 40, y);
    doc.text(`Status: ${STATUS_TEXT[card.status] || card.status}${card.approved_by ? `  ·  Approved by ${card.approved_by} ${niceTime(card.approved_at)}` : ''}`, 752, y, { align: 'right' });
    y += 10;

    const head = ['Name', 'Class', ...cols.map((c) => c.code), 'Total'];
    const body = emps.map((e) => {
      const vals = cols.map((c) => Number(hm[hourKey(c.id, 'e', e.id)]?.hours || 0));
      return [empName(e.employee), pcs[e.pay_class_id] || '', ...vals.map((v) => (v ? n(v) : '')), n(vals.reduce((a, b) => a + b, 0))];
    });
    const eqBody = eqs.map((q) => {
      const vals = cols.map((c) => Number(hm[hourKey(c.id, 'q', q.id)]?.hours || 0));
      return [`${q.equipment?.equipment_no} ${q.equipment?.description || ''}`, q.operator ? empName(q.operator) : '', ...vals.map((v) => (v ? n(v) : '')), n(vals.reduce((a, b) => a + b, 0))];
    });

    autoTable(doc, {
      startY: y + 8, head: [head], body: body.length ? body : [['No crew entered']],
      styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [31, 58, 46] }, margin: { left: 40, right: 40 },
    });
    if (eqBody.length) {
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 8, head: [['Equipment', 'Operator', ...cols.map((c) => c.code), 'Total']], body: eqBody,
        styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [92, 110, 90] }, margin: { left: 40, right: 40 },
      });
    }

    const prod = cols.filter((c) => !c.hour_code_id);
    if (prod.length) {
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 10,
        head: [['Cost code', 'Description', 'Quantity', 'Unit', 'Internal notes', 'Inspector notes']],
        body: prod.map((c) => [c.code, c.description || '', n(c.quantity), c.unit || '', c.internal_note || '', c.inspector_note || '']),
        styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [31, 58, 46] }, margin: { left: 40, right: 40 },
        columnStyles: { 4: { cellWidth: 170 }, 5: { cellWidth: 170 } },
      });
    }

    if (mats.length) {
      const colCode = Object.fromEntries(cols.map((c) => [c.id, c.code]));
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 10,
        head: [['Material', 'Cost type', 'Qty', 'Unit', 'Rec/Inst', 'Cost code', 'PO', 'Loads', 'Vendor', 'Ticket']],
        body: mats.map((m) => [m.item, m.cost_type || '', n(m.quantity), m.unit || '', m.received_installed || '', colCode[m.card_cost_code_id] || '', m.po_number || '', m.loads ?? '', m.vendor_name || '', m.ticket_number || '']),
        styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [92, 110, 90] }, margin: { left: 40, right: 40 },
      });
    }

    if (subs.length) {
      const colCode = Object.fromEntries(cols.map((c) => [c.id, c.code]));
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 10,
        head: [['Subcontractor', 'Work', 'Qty', 'Unit', 'Workers', 'Hours', 'Cost code', 'PO', 'Ticket', 'Note']],
        body: subs.map((x) => [x.sub_name, x.description || '', n(x.quantity), x.unit || '', x.workers ?? '', n(x.hours), colCode[x.card_cost_code_id] || '', x.po_number || '', x.ticket_number || '', x.note || '']),
        styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [110, 95, 80] }, margin: { left: 40, right: 40 },
      });
    }

    let yy = doc.lastAutoTable.finalY + 18;
    if (card.diary) {
      if (yy > 520) { doc.addPage(); yy = 40; }
      doc.setFont('helvetica', 'bold'); doc.text('Diary', 40, yy);
      doc.setFont('helvetica', 'normal');
      const lines = doc.splitTextToSize(card.diary, 712);
      doc.text(lines, 40, yy + 14);
      yy += 18 + lines.length * 11;
    }

    if (qs.length && emps.length) {
      const ans = Object.fromEntries(signs.map((s) => [`${s.card_employee_id}|${s.question_id}`, s.answer]));
      autoTable(doc, {
        startY: yy + 4,
        head: [['Sign-off', ...qs.map((q) => q.prompt)]],
        body: emps.map((e) => [empName(e.employee), ...qs.map((q) => (ans[`${e.id}|${q.id}`] || '—').toUpperCase())]),
        styles: { fontSize: 7, cellPadding: 2 }, headStyles: { fillColor: [120, 120, 120] }, margin: { left: 40, right: 40 },
      });
    }
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(7); doc.setTextColor(120);
    doc.text(`Printed ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })}  ·  page ${p} of ${pages}`, 40, 590);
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
