import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const GREEN = [22, 101, 52]; // --primary

// The Allen Co. wordmark (the same shapes as AllenLogo in components/ui.jsx), w points wide.
export function allenLogo(doc, x, y, w = 150, color = GREEN) {
  const k = w / 760;
  doc.setFillColor(...color);
  doc.setTextColor(...color);
  doc.rect(x, y, w, 15 * k, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(48 * k * 1.25);
  doc.text('THE', x + 10 * k, y + 102 * k);
  doc.text('CO.', x + 750 * k, y + 102 * k, { align: 'right' });
  doc.setFontSize(112 * k * 1.2);
  doc.text('ALLEN', x + 384 * k, y + 107 * k, { align: 'center' });
  doc.rect(x + 10 * k, y + 126 * k, 228 * k, 13 * k, 'F');
  doc.rect(x + 530 * k, y + 126 * k, 220 * k, 13 * k, 'F');
  doc.setFontSize(46 * k * 1.25);
  doc.text('INC', x + 384 * k, y + 148 * k, { align: 'center' });
  doc.setTextColor(0);
  return y + 150 * k;
}

// The Allen logo on the left and the title on the right, as HCSS prints its Safety PDFs.
export function allenHeader(doc, title, subtitle = '') {
  const w = doc.internal.pageSize.getWidth();
  const bottom = allenLogo(doc, 40, 26, 130);
  doc.setTextColor(...GREEN);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
  doc.text('THE ALLEN CO. INC · Serving Kentucky · Since 1939', 40, bottom + 9);
  doc.setTextColor(0);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(title, w - 40, 44, { align: 'right' });
  if (subtitle) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(subtitle, w - 40, 58, { align: 'right' }); }
  return Math.max(76, bottom + 22);
}

// "Page i of n" on every page.
export function pageNumbers(doc) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(0);
    doc.text(`Page ${i} of ${pages}`, doc.internal.pageSize.getWidth() - 40, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  return doc;
}

export { GREEN };

/*
 * A history list as a PDF table.
 *   columns: [{ label, value(row) }]; rows; orientation 'landscape' | 'portrait'
 */
export function historyPdf({ title, subtitle = '', columns, rows, orientation = 'landscape' }) {
  const doc = new jsPDF({ orientation, unit: 'pt', format: 'letter' });
  const y = allenHeader(doc, title, subtitle);
  autoTable(doc, {
    startY: y,
    head: [columns.map((c) => c.label)],
    body: rows.length ? rows.map((r) => columns.map((c) => String(c.value(r) ?? ''))) : [['No data available in table']],
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: GREEN },
    alternateRowStyles: { fillColor: [249, 249, 249] },
    margin: { left: 40, right: 40 },
  });
  return pageNumbers(doc);
}
