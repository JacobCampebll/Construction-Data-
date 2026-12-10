// A stand-in for the Supabase client in component tests: every query on a table
// resolves to the rows given for it (filters are recorded, not applied).
export function makeFakeDb(tables = {}) {
  const calls = [];
  class Q {
    constructor(t) { this.t = t; this.one = false; this.ops = []; calls.push({ table: t, ops: this.ops }); }
    rec(name, args) { this.ops.push([name, ...args]); return this; }
    then(res, rej) {
      const rows = typeof tables[this.t] === 'function' ? tables[this.t](this.ops) : tables[this.t] || [];
      // A table given as an Error answers like a refused query (no grant, no schema).
      if (rows instanceof Error) return Promise.resolve({ data: null, error: rows }).then(res, rej);
      return Promise.resolve({ data: this.one ? rows[0] || null : rows, error: null }).then(res, rej);
    }
  }
  for (const m of ['select', 'order', 'limit', 'gte', 'lte', 'gt', 'lt', 'neq', 'or', 'in', 'eq', 'ilike', 'not', 'is', 'range', 'update', 'insert', 'upsert', 'delete', 'match']) {
    Q.prototype[m] = function op(...args) { return this.rec(m, args); };
  }
  Q.prototype.maybeSingle = function ms() { this.one = true; return this; };
  Q.prototype.single = function s() { this.one = true; return this; };
  return {
    calls,
    from: (t) => new Q(t),
    // db.schema('public').from('x') reads tables['public.x'].
    schema: (name) => ({ from: (t) => new Q(`${name}.${t}`) }),
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), upload: async () => ({}) }) },
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  };
}
