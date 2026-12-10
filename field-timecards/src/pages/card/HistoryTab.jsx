import { db, must } from '../../lib/supabase.js';
import { niceTime } from '../../lib/dates.js';
import { describe, changes } from '../../lib/audit.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { actorName } from '../../lib/people.js';

export default function HistoryTab({ full }) {
  const log = useLoad(async () => must(await db.from('audit_log').select('*').eq('card_id', full.card.id).order('at', { ascending: false }).limit(500)), [full.card.id, full.card.updated_at]);
  return (
    <section className="panel">
      <ErrorNote error={log.error} />
      {log.loading ? <Spinner /> : (
        <table className="data history">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Change</th></tr></thead>
          <tbody>
            {(log.data || []).map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{niceTime(r.at)}</td>
                <td>{actorName(r.actor)}</td>
                <td>{describe(r)}</td>
                <td className="small">{changes(r).map((c, i) => <div key={i}>{c}</div>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
