// Reports → T&M Report: T&M tickets in a date range as a standard report page,
// with labor, equipment, materials, subcontractor and total dollars per ticket.
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import DataGrid from '../../components/hj/DataGrid.jsx';
import { fetchAll, useRows, Loading, common } from './kit.jsx';
import { fkey } from './detail.jsx';
import { ReportPage, useReportFilter, useKit, sec } from './panel.jsx';
import { money } from '../ChangeOrders.jsx';

export const TM_STATUS = [['draft', 'Draft'], ['signed', 'Signed'], ['void', 'Void']];
const STATUS_TEXT = Object.fromEntries(TM_STATUS);

// One row per ticket with dollars (after markup) by line type.
export function tmReportRows(tickets = [], lines = []) {
  const by = new Map(tickets.map((t) => [t.id, {
    ...t, co: t.change_order ? `${t.change_order.co_number} ${t.change_order.title || ''}`.trim() : '',
    labor: 0, equipment: 0, material: 0, sub: 0, other: 0, total: 0, missing: 0,
  }]));
  for (const l of lines) {
    const r = by.get(l.ticket_id);
    if (!r) continue;
    const amt = Number(l.total || 0);
    const k = ['labor', 'equipment', 'material', 'sub'].includes(l.line_type) ? l.line_type : 'other';
    r[k] += amt;
    r.total += amt;
    if (l.price_missing) r.missing += 1;
  }
  return [...by.values()];
}

const cur = (k) => ({ key: k, num: true, total: 'sum', fmt: money, render: (r) => money(r[k]) });
export const TM_COLUMNS = [
  { key: 'work_date', label: 'Date', render: (r) => <Link to={`/tm-tickets/${r.id}`}>{niceDate(r.work_date)}</Link> },
  { key: 'ticket_number', label: 'Ticket #' },
  { key: 'job_number', label: 'Job' },
  { key: 'co', label: 'Change Order' },
  { key: 'status', label: 'Status', get: (r) => STATUS_TEXT[r.status] || r.status },
  { ...cur('labor'), label: 'Labor $' },
  { ...cur('equipment'), label: 'Equipment $' },
  { ...cur('material'), label: 'Materials $', hidden: true },
  { ...cur('sub'), label: 'Subs $', hidden: true },
  { ...cur('total'), label: 'Total $' },
  { key: 'missing', label: 'Unpriced Lines', num: true, hidden: true },
];

export default function TmReport({ title = 'T&M Report' }) {
  const [v, setV] = useReportFilter({ preset: 'last30', value: { tmStatus: ['draft', 'signed'] } });
  const f = useKit(v);
  const statuses = v.tmStatus?.length ? v.tmStatus : TM_STATUS.map(([k]) => k);
  const st = useRows(async () => {
    const tickets = await fetchAll(() => {
      let q = db.from('tm_ticket').select('*, change_order(co_number,title)').gte('work_date', f.from).lte('work_date', f.to).in('status', statuses)
        .order('work_date', { ascending: false }).order('ticket_number');
      return common(q, f, { dates: false, scope: false, foreman: false });
    });
    const ids = tickets.map((t) => t.id);
    const lines = [];
    for (let i = 0; i < ids.length; i += 200) {
      lines.push(...must(await db.from('v_tm_ticket_lines').select('ticket_id,line_type,total,price_missing').in('ticket_id', ids.slice(i, i + 200)).limit(20000)));
    }
    return tmReportRows(tickets, lines);
  }, [fkey(f), statuses.join(',')]);
  const rows = st.rows || [];
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit="tm-report"
      sections={[sec.date(), sec.jobs(), sec.checks('tmStatus', 'Status', TM_STATUS, 'status')]}
    >
      <Loading st={st}>
        <DataGrid
          variant="hjReport" columns={TM_COLUMNS} rows={rows} rowKey="id" totals totalsToggle rowGroups
          groupHint="Drag a column header here to group by that column" initialSort={[{ key: 'work_date', dir: 'desc' }]}
          exportName={`tm_report_${f.from}_${f.to}`} pdfTitle="T&M Report" emptyText="No T&M tickets for these filters."
          className="hj-report-grid" paging={rows.length > 1000 ? { pageSize: 500, sizes: [100, 500, 1000] } : false}
        />
        <p className="small muted">Dollars include the rate sheet markup. Open a ticket from its date to see or change its lines.</p>
      </Loading>
    </ReportPage>
  );
}
