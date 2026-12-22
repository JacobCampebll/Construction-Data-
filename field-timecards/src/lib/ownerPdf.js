import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { allenHeader, pageNumbers, GREEN } from './safetyPdf.js';
import { niceDate } from './dates.js';

const ORANGE = [255, 153, 0]; // --accent
const L = 40;
// Last stop before the page: no dollar sign is ever printed.
const t = (v) => String(v ?? '').replace(/\$/g, '');
const q = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 });

/*
 * The Customer / Owner PDF, from buildOwnerReport()'s result (the only input, so only what that
 * allows is printed). images: { [photo id]: { data, w, h } }, JPEG data URLs; a photo with no
 * image prints its caption only.
 */
export function ownerReportPdf(report, images = {}) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const range = report.to && report.to !== report.from ? `${niceDate(report.from)} to ${niceDate(report.to)}` : niceDate(report.from);
  let y = allenHeader(doc, report.title, range) + 6;
  const room = (need) => { if (y + need > H - 46) { doc.addPage(); y = 44; } };
  const font = (style, size) => { doc.setFont('helvetica', style); doc.setFontSize(size); };

  const para = (value, { bold = false, size = 9.5, gap = 5 } = {}) => {
    const step = size + 3;
    font(bold ? 'bold' : 'normal', size);
    for (const line of doc.splitTextToSize(t(value), W - 2 * L)) {
      room(step);
      font(bold ? 'bold' : 'normal', size);
      doc.text(line, L, y + size);
      y += step;
    }
    y += gap;
  };
  const head = (label) => {
    room(52);
    font('bold', 10.5); doc.setTextColor(...GREEN);
    doc.text(label, L, y + 11);
    doc.setTextColor(0);
    y += 18;
  };
  const table = (rows) => {
    autoTable(doc, {
      startY: y, head: [['Phase', 'Description', { content: 'Quantity', styles: { halign: 'right' } }, 'Unit']],
      body: rows.map((r) => [t(r.code), t(r.description), q(r.quantity), t(r.unit).toUpperCase()]),
      styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: GREEN }, alternateRowStyles: { fillColor: [231, 242, 234] },
      columnStyles: { 0: { cellWidth: 90 }, 2: { halign: 'right', cellWidth: 80 }, 3: { cellWidth: 60 } }, margin: { left: L, right: L, bottom: 46 },
    });
    y = doc.lastAutoTable.finalY + 12;
  };

  para(`Job ${report.job_number}${report.job_name ? `: ${report.job_name}` : ''}`, { bold: true, size: 13, gap: 2 });
  if (report.customer) para(`Customer / Owner: ${report.customer}`, { gap: 2 });
  doc.setDrawColor(...ORANGE); doc.setLineWidth(1.5); doc.line(L, y + 4, W - L, y + 4); doc.setLineWidth(0.5);
  y += 14;
  if (report.totals.length) { head('Production for the period'); table(report.totals); }

  for (const d of report.days) {
    room(70);
    doc.setFillColor(...GREEN); doc.rect(L, y, W - 2 * L, 18, 'F');
    font('bold', 11); doc.setTextColor(255); doc.text(niceDate(d.date), L + 6, y + 13); doc.setTextColor(0);
    y += 26;
    head('Weather and diary');
    if (d.weather) para(`Weather: ${d.weather}`);
    for (const x of d.diary) {
      if (x.conditions) para(`Site conditions: ${x.conditions}`);
      if (x.notes) para(x.notes);
    }
    if (!d.weather && !d.diary.length) para('No weather or diary recorded.');
    head('Production quantities');
    if (d.production.length) table(d.production); else para('No production quantities recorded.');
    if (d.notes.length) {
      head('Inspector notes');
      for (const n of d.notes) { para(`${n.code} ${n.description}`.trim(), { bold: true, gap: 0 }); para(n.text); }
    }
    if (d.photos.length) {
      head('Photos');
      const cw = (W - 2 * L - 14) / 2;
      const boxH = 178;
      for (let i = 0; i < d.photos.length; i += 2) {
        const pair = d.photos.slice(i, i + 2);
        font('normal', 8.5);
        const caps = pair.map((p) => (p.caption ? doc.splitTextToSize(t(p.caption), cw).slice(0, 3) : []));
        const h = (pair.some((p) => images[p.id]) ? boxH : 14) + 11 * Math.max(...caps.map((c) => c.length)) + 10;
        room(h);
        pair.forEach((p, k) => {
          const x = L + k * (cw + 14);
          const img = images[p.id];
          let below = y;
          if (img) {
            const s = Math.min(cw / img.w, boxH / img.h);
            doc.addImage(img.data, 'JPEG', x, y, img.w * s, img.h * s);
            below = y + img.h * s;
          } else { font('italic', 8.5); doc.text('Photo not available', x, y + 10); below = y + 13; }
          font('normal', 8.5);
          caps[k].forEach((line, n) => doc.text(line, x, below + 10 + n * 11));
        });
        y += h;
      }
    }
    y += 8;
  }
  if (report.days.some((d) => d.weather)) para('Weather data by Open-Meteo.com', { size: 7 });
  return pageNumbers(doc);
}
