// Job documents. The browser sends the user's own Supabase session token.
// The field.job_doc row is read, inserted or deleted with that token, so RLS decides
// (everyone in the app reads; the office adds and removes). Only then does the server key
// sign a download link, or a one-time upload link the browser sends the file to directly.
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const PUBLIC_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = process.env.FIELD_PHOTO_BUCKET || 'field-photos';
const MAX_BYTES = 50 * 1024 * 1024;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const safe = (s) => String(s || 'file').normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(-80);

export default async (req) => {
  if (!URL_ || !PUBLIC_KEY || !SERVICE_KEY) return json(503, { error: 'Document storage is not set up yet (missing server settings).' });
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: 'Sign in first.' });

  const user = createClient(URL_, PUBLIC_KEY, {
    db: { schema: 'field' },
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(URL_, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const store = admin.storage.from(BUCKET);
  const url = new URL(req.url);

  try {
    if (req.method === 'GET') {
      // One job's documents, or every job's ("all"), newest jobs first.
      const job = url.searchParams.get('job_number');
      if (!job) return json(400, { error: 'job_number required' });
      let q = user.from('job_doc').select('*');
      q = job === 'all' ? q.order('job_number', { ascending: false }) : q.eq('job_number', job);
      const { data: rows, error } = await q.order('category').order('name').limit(500);
      if (error) return json(403, { error: error.message });
      if (!rows?.length) return json(200, { docs: [] });
      const names = {};
      if (job === 'all') {
        const { data: jobs } = await user.from('v_jobs').select('job_number,job_name').in('job_number', [...new Set(rows.map((r) => r.job_number))]);
        for (const j of jobs || []) names[j.job_number] = j.job_name;
      }
      const paths = rows.map((r) => r.storage_path);
      const { data: view, error: vErr } = await store.createSignedUrls(paths, 3600);
      if (vErr) return json(500, { error: vErr.message });
      const viewBy = Object.fromEntries((view || []).map((x) => [x.path, x.signedUrl]));
      const docs = await Promise.all(rows.map(async (r) => {
        const { data } = await store.createSignedUrl(r.storage_path, 3600, { download: r.name });
        return { ...r, job_name: names[r.job_number] || null, url: viewBy[r.storage_path] || null, download_url: data?.signedUrl || null };
      }));
      return json(200, { docs });
    }

    if (req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (!b.job_number || !b.file_name) return json(400, { error: 'job_number and file_name required' });
      if (b.size && Number(b.size) > MAX_BYTES) return json(413, { error: 'Files can be up to 50 MB.' });
      const path = `docs/${safe(b.job_number)}/${crypto.randomUUID()}-${safe(b.file_name)}`;
      const { data: who } = await user.auth.getUser();
      const { data: row, error } = await user.from('job_doc').insert({
        job_number: b.job_number, name: (b.name || b.file_name).trim(), category: b.category || null, note: b.note || null,
        storage_path: path, content_type: b.content_type || null, size_bytes: b.size || null, uploaded_by: who?.user?.email || null,
      }).select().single();
      if (error) return json(403, { error: 'Only the office can add documents.' });
      let up = await store.createSignedUploadUrl(path);
      if (up.error && /not found/i.test(up.error.message)) {
        await admin.storage.createBucket(BUCKET, { public: false });
        up = await store.createSignedUploadUrl(path);
      }
      if (up.error) {
        await user.from('job_doc').delete().eq('id', row.id);
        return json(500, { error: up.error.message });
      }
      return json(200, { doc: row, bucket: BUCKET, path, token: up.data.token });
    }

    if (req.method === 'DELETE') {
      const id = url.searchParams.get('id');
      if (!id) return json(400, { error: 'id required' });
      const { data: rows, error } = await user.from('job_doc').delete().eq('id', id).select('storage_path');
      if (error || !rows?.length) return json(403, { error: 'You cannot delete this document.' });
      await store.remove(rows.map((r) => r.storage_path));
      return json(200, { ok: true });
    }

    return json(405, { error: 'Method not allowed' });
  } catch (e) {
    return json(500, { error: e.message || 'Document service error' });
  }
};
