// List sync: fill the employee, pay class, department, equipment and vendor lists from
// Viewpoint. Admins only. The browser sends the user's own Supabase session token and every
// read and write goes through row level security with it, so no server key is used here.
//
// Pay class code format and company numbers come from the `viewpoint_sync` setting.
//
// GET  -> { configured, lists, settings, problems }
// POST { lists?: string[], dry_run?: boolean } -> { id, status, counts, issues, error? }
import { createClient } from '@supabase/supabase-js';
import { runSync } from '../../sync/engine.js';
import { LIST_ORDER } from '../../sync/lists.js';
import { databaseStore } from '../../sync/store.js';
import { createViewpointAdapter, settingsProblems } from '../../sync/viewpoint.js';
import { loadViewpointClient } from '../../sync/connection.js';

const URL_ = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const PUBLIC_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export default async (req) => {
  if (!URL_ || !PUBLIC_KEY) return json(503, { error: 'List sync is not set up yet (missing server settings).' });
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: 'Sign in first.' });

  const db = createClient(URL_, PUBLIC_KEY, {
    db: { schema: 'field' },
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: isAdmin, error: aErr } = await db.rpc('is_admin');
  if (aErr) return json(403, { error: aErr.message });
  if (!isAdmin) return json(403, { error: 'Only an admin can run a list sync.' });

  const { data: setting, error: sErr } = await db.from('setting').select('value').eq('key', 'viewpoint_sync').maybeSingle();
  if (sErr) return json(500, { error: sErr.message });
  const adapter = createViewpointAdapter({ client: loadViewpointClient(), settings: setting?.value });
  const problems = settingsProblems(adapter.settings);

  if (req.method === 'GET') return json(200, { configured: adapter.configured, lists: LIST_ORDER, settings: adapter.settings, problems });
  if (req.method !== 'POST') return json(405, { error: 'GET or POST' });
  if (!adapter.configured) return json(503, { error: 'The Viewpoint connection is not set up yet. Use Import CSV on each list for now.' });
  if (problems.length) return json(400, { error: problems.join(' ') });

  const b = await req.json().catch(() => ({}));
  const lists = Array.isArray(b.lists) && b.lists.length ? b.lists.filter((l) => LIST_ORDER.includes(l)) : LIST_ORDER;
  try {
    const result = await runSync({ adapter, store: databaseStore(db), lists, dryRun: Boolean(b.dry_run) });
    return json(200, result);
  } catch (e) {
    return json(500, { error: e.message || String(e) });
  }
};
