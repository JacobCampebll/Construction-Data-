import { useState } from 'react';
import DataGrid, { cellValue } from './DataGrid.jsx';
import Icon from './Icon.jsx';
import { Modal, PdfReady } from '../ui.jsx';
import { toCsv, download } from '../../lib/csv.js';

// Plain text of a cell, for the PDF and the CSV: csv(row), then get(row), then row[key].
export const plainValue = (c, r) => (c.csv ? c.csv(r) : cellValue(c, r));

/*
 * HCSS history table: "Create PDF" (+ its ⚙ options) and "Export" above a white card with
 * "Display [25] records" / "Search:", a checkbox column, ⇕ sort icons, striped rows and
 * "Showing 1 to N of M entries" with a « 1 » pager.
 *   title      PDF title; fileName for the PDF and CSV
 *   subtitle   a line under the PDF title (the filters in use)
 *   toolbar    extra buttons on the left of Create PDF
 */
export default function HistoryTable({
  columns, rows, rowKey = 'id', title, fileName, subtitle = '', initialSort, toolbar, loading, error,
  emptyText = 'No data available in table',
}) {
  const [selected, setSelected] = useState([]);
  const [shown, setShown] = useState(rows);
  const [opts, setOpts] = useState({ orientation: 'landscape', filters: true });
  const [optsOpen, setOptsOpen] = useState(false);
  const [pdf, setPdf] = useState(null);
  const out = columns.filter((c) => c.label && c.pdf !== false);
  const keyOf = (r) => (typeof rowKey === 'function' ? rowKey(r) : r[rowKey]);
  const picked = () => (selected.length ? shown.filter((r) => selected.includes(keyOf(r))) : shown);

  async function makePdf() {
    const { historyPdf } = await import('../../lib/safetyPdf.js');
    const { showPdf } = await import('../../lib/pdf.js');
    const doc = historyPdf({
      title, subtitle: opts.filters ? subtitle : '', orientation: opts.orientation,
      columns: out.map((c) => ({ label: c.label, value: (r) => plainValue(c, r) })), rows: picked(),
    });
    setPdf(showPdf(doc, `${fileName}.pdf`));
  }
  function exportCsv() {
    download(`${fileName}.csv`, toCsv(shown, out.map((c) => ({ label: c.label, get: (r) => plainValue(c, r) }))));
  }

  return (
    <div className="sf-history">
      <div className="sf-history-tools">
        {toolbar}
        <span className="sf-joined">
          <button type="button" className="btn hj-btn outline" onClick={makePdf}><Icon name="file" size={12} /> Create PDF</button>
          <button type="button" className="btn hj-btn outline" aria-label="PDF options" title="PDF options" onClick={() => setOptsOpen(true)}><Icon name="setup" size={12} /></button>
        </span>
        <button type="button" className="btn hj-btn outline" onClick={exportCsv}><Icon name="download" size={12} /> Export</button>
      </div>
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <DataGrid
        className="sf-history-grid" columns={columns} rows={rows} rowKey={rowKey} loading={loading} error={error}
        hideToolbar filterRow={false} selectable selected={selected} onSelect={setSelected} onShown={setShown}
        paging={{ pageSize: 25, sizes: [10, 25, 50, 100], always: true, hcss: true }} initialSort={initialSort} emptyText={emptyText}
      />
      {optsOpen && (
        <Modal title="PDF Options" onClose={() => setOptsOpen(false)} className="sf-modal">
          <label>Page orientation
            <select value={opts.orientation} onChange={(e) => setOpts({ ...opts, orientation: e.target.value })}>
              <option value="landscape">Landscape</option>
              <option value="portrait">Portrait</option>
            </select>
          </label>
          <label className="hj-radio"><input type="checkbox" checked={opts.filters} onChange={(e) => setOpts({ ...opts, filters: e.target.checked })} />Print the filters used</label>
          <p className="small muted">Create PDF prints the checked rows, or every row in the list when none are checked.</p>
          <div className="sf-modal-foot">
            <button type="button" className="btn hj-btn run" onClick={() => setOptsOpen(false)}><Icon name="check" size={12} /> Save</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
