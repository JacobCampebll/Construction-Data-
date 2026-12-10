import { useState } from 'react';
import DataGrid, { cellValue } from './DataGrid.jsx';
import Icon from './Icon.jsx';
import ColumnChooser from './ColumnChooser.jsx';
import { Modal, PdfReady } from '../ui.jsx';
import { toCsv, download } from '../../lib/csv.js';

// Plain text of a cell, for the PDF and the CSV: csv(row), then get(row), then row[key].
export const plainValue = (c, r) => (c.csv ? c.csv(r) : cellValue(c, r));

/*
 * HCSS history table: "Create PDF" (+ its ⚙ options) and "Export" above a white card with
 * "Display [25] records" / "Search:", a checkbox column, ⇕ sort icons, striped rows and
 * "Showing 1 to N of M entries" with a « 1 » pager.
 *   title       PDF title; fileName for the PDF and CSV
 *   subtitle    a line under the PDF title (the filters in use)
 *   toolbar     extra buttons on the left of Create PDF
 *   makePdf     (rows, options) => jsPDF doc (or a promise of one): a report in place of the table PDF
 *   pdfOptions  [{ key, label, on }] checkboxes in PDF Options, passed to makePdf
 *   csvColumns  [{ label, get(row) }] in place of the visible columns
 *   chooser     show the eye button to show or hide columns (columns with hidden: true start hidden)
 *   onRowClick  (row) => … when a row is clicked outside its links and buttons
 */
export default function HistoryTable({
  columns, rows, rowKey = 'id', title, fileName, subtitle = '', initialSort, toolbar, loading, error,
  emptyText = 'No data available in table', makePdf, pdfOptions = [], csvColumns, chooser = false, onRowClick,
}) {
  const [selected, setSelected] = useState([]);
  const [shown, setShown] = useState(rows);
  const [opts, setOpts] = useState(() => ({
    orientation: 'landscape', filters: true, ...Object.fromEntries(pdfOptions.map((o) => [o.key, o.on !== false])),
  }));
  const [optsOpen, setOptsOpen] = useState(false);
  const [hidden, setHidden] = useState(() => new Set(columns.filter((c) => c.hidden).map((c) => c.key)));
  const [chooserOpen, setChooserOpen] = useState(false);
  const [pdf, setPdf] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const out = columns.filter((c) => c.label && c.pdf !== false && !hidden.has(c.key));
  const keyOf = (r) => (typeof rowKey === 'function' ? rowKey(r) : r[rowKey]);
  const picked = () => (selected.length ? shown.filter((r) => selected.includes(keyOf(r))) : shown);

  async function createPdf() {
    setErr(''); setBusy(true);
    try {
      const { showPdf } = await import('../../lib/pdf.js');
      let doc;
      if (makePdf) doc = await makePdf(picked(), opts);
      else {
        const { historyPdf } = await import('../../lib/safetyPdf.js');
        doc = historyPdf({
          title, subtitle: opts.filters ? subtitle : '', orientation: opts.orientation,
          columns: out.map((c) => ({ label: c.label, value: (r) => plainValue(c, r) })), rows: picked(),
        });
      }
      setPdf(showPdf(doc, `${fileName}.pdf`));
    } catch (e) {
      setErr(e.message || 'The PDF could not be made.');
    } finally {
      setBusy(false);
    }
  }
  function exportCsv() {
    const cols = csvColumns || out.map((c) => ({ label: c.label, get: (r) => plainValue(c, r) }));
    download(`${fileName}.csv`, toCsv(shown, cols));
  }

  return (
    <div className="sf-history">
      <div className="sf-history-tools">
        {toolbar}
        <span className="sf-joined">
          <button type="button" className="btn hj-btn outline" onClick={createPdf} disabled={busy}><Icon name="file" size={12} /> {busy ? 'Making PDF…' : 'Create PDF'}</button>
          <button type="button" className="btn hj-btn outline" aria-label="PDF options" title="PDF options" onClick={() => setOptsOpen(true)}><Icon name="setup" size={12} /></button>
        </span>
        <button type="button" className="btn hj-btn outline" onClick={exportCsv}><Icon name="download" size={12} /> Export</button>
        {chooser && (
          <ColumnChooser columns={columns.filter((c) => c.label)} hidden={hidden} setHidden={setHidden} open={chooserOpen} setOpen={setChooserOpen} />
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <DataGrid
        className="sf-history-grid" columns={columns} rows={rows} rowKey={rowKey} loading={loading} error={error}
        hideToolbar filterRow={false} selectable selected={selected} onSelect={setSelected} onShown={setShown}
        hiddenKeys={hidden} onHiddenKeys={setHidden} onRowClick={onRowClick}
        paging={{ pageSize: 25, sizes: [10, 25, 50, 100], always: true, hcss: true }} initialSort={initialSort} emptyText={emptyText}
      />
      {optsOpen && (
        <Modal title="PDF Options" onClose={() => setOptsOpen(false)} className="sf-modal">
          {!makePdf && (
            <label>Page orientation
              <select value={opts.orientation} onChange={(e) => setOpts({ ...opts, orientation: e.target.value })}>
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
            </label>
          )}
          {!makePdf && <label className="hj-radio"><input type="checkbox" checked={opts.filters} onChange={(e) => setOpts({ ...opts, filters: e.target.checked })} />Print the filters used</label>}
          {pdfOptions.map((o) => (
            <label key={o.key} className="hj-radio"><input type="checkbox" checked={!!opts[o.key]} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.checked })} />{o.label}</label>
          ))}
          <p className="small muted">Create PDF prints the checked rows, or every row in the list when none are checked.</p>
          <div className="sf-modal-foot">
            <button type="button" className="btn hj-btn run" onClick={() => setOptsOpen(false)}><Icon name="check" size={12} /> Save</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
