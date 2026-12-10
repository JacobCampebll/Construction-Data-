import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const GREEN = [22, 101, 52]; // --primary

// The Allen wordmark as type, the way HCSS prints it on Safety PDFs.
export function allenHeader(doc, title, subtitle = '') {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...GREEN);
  doc.rect(40, 28, 150, 3, 'F');
  doc.setTextColor(...GREEN);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text('THE ALLEN CO. INC', 40, 48);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  doc.text('Serving Kentucky · Since 1939', 40, 59);
  doc.setTextColor(0);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(title, w - 40, 48, { align: 'right' });
  if (subtitle) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(subtitle, w - 40, 60, { align: 'right' }); }
  return 76;
}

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
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.text(`Page ${i} of ${pages}`, doc.internal.pageSize.getWidth() - 40, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  return doc;
}
