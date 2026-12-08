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
