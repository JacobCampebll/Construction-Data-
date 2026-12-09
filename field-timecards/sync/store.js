// Database store for the list sync, over a supabase-js (or postgrest-js) client that is
// already pointed at the field schema. Every call goes through row level security, so the
// client must carry an admin's session (or the server key for a scheduled job).

const must = ({ data, error }) => {
  if (error) throw new Error(error.message || String(error));
  return data;
};

export function databaseStore(db, { page = 1000, chunk = 500 } = {}) {
  return {
    async list(table, columns) {
      const out = [];
      for (let from = 0; ; from += page) {
        const rows = must(await db.from(table).select(columns.join(',')).order('id').range(from, from + page - 1));
        out.push(...rows);
        if (rows.length < page) return out;
      }
    },
    async insert(table, rows) {
      for (let i = 0; i < rows.length; i += chunk) must(await db.from(table).insert(rows.slice(i, i + chunk)));
    },
    async update(table, id, patch) {
      must(await db.from(table).update(patch).eq('id', id));
    },
    async touch(table, ids, patch) {
      for (let i = 0; i < ids.length; i += chunk) must(await db.from(table).update(patch).in('id', ids.slice(i, i + chunk)));
    },
    async startRun(run) {
      return must(await db.from('sync_run').insert(run).select('id').single()).id;
    },
    async finishRun(id, patch) {
      must(await db.from('sync_run').update(patch).eq('id', id));
    },
  };
}
