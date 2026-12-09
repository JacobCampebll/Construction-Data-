// Card photos. The browser sends the user's own Supabase session token.
// Access is decided by the database: the field.card_photo row is read, inserted or
// deleted with the user's token, so RLS (can_view_card / can_edit_card) applies.
// Only after that succeeds does the server key touch the private storage bucket.
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const PUBLIC_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = process.env.FIELD_PHOTO_BUCKET || 'field-photos';
const MAX_BYTES = 4 * 1024 * 1024;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export default async (req) => {
  if (!URL_ || !PUBLIC_KEY || !SERVICE_KEY) {
    return json(503, { error: 'Photo storage is not set up yet (missing server settings).' });
  }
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
    if (req.method === 'GET' && url.searchParams.get('job_number')) {
      // Gallery: photos from every card the caller may see, on one job or on all jobs ("all").
      const job = url.searchParams.get('job_number');
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if ((from && !day.test(from)) || (to && !day.test(to))) return json(400, { error: 'Dates must be YYYY-MM-DD.' });
      let q = user.from('v_job_photos').select('*');
      if (job !== 'all') q = q.eq('job_number', job);
      if (from) q = q.gte('work_date', from);
      if (to) q = q.lte('work_date', to);
      const { data: rows, error } = await q.order('work_date', { ascending: false }).order('job_number').order('created_at').limit(500);
      if (error) return json(403, { error: error.message });
      if (!rows?.length) return json(200, { photos: [] });
      const { data: signed, error: sErr } = await store.createSignedUrls(rows.map((r) => r.storage_path), 3600);
      if (sErr) return json(500, { error: sErr.message });
      const byPath = Object.fromEntries((signed || []).map((x) => [x.path, x.signedUrl]));
      return json(200, { photos: rows.map((r) => ({ ...r, url: byPath[r.storage_path] || null })) });
    }

    if (req.method === 'GET') {
      const cardId = url.searchParams.get('card_id');
      if (!cardId) return json(400, { error: 'card_id required' });
      const { data: rows, error } = await user.from('card_photo').select('*').eq('card_id', cardId).order('created_at');
      if (error) return json(403, { error: error.message });
      if (!rows?.length) return json(200, { photos: [] });
      const { data: signed, error: sErr } = await store.createSignedUrls(rows.map((r) => r.storage_path), 3600);
      if (sErr) return json(500, { error: sErr.message });
      const byPath = Object.fromEntries((signed || []).map((s) => [s.path, s.signedUrl]));
      return json(200, { photos: rows.map((r) => ({ ...r, url: byPath[r.storage_path] })) });
    }

    if (req.method === 'POST') {
      const body = await req.json();
      const { card_id: cardId, data, caption } = body || {};
      const contentType = /^image\/(jpeg|png|webp|heic)$/.test(body?.content_type) ? body.content_type : 'image/jpeg';
      if (!cardId || !data) return json(400, { error: 'card_id and data required' });
      const bytes = Buffer.from(data, 'base64');
      if (bytes.length > MAX_BYTES) return json(413, { error: 'Photo is too large.' });

      const ext = contentType.split('/')[1].replace('jpeg', 'jpg');
      const path = `${cardId}/${crypto.randomUUID()}.${ext}`;
      const { data: who } = await user.auth.getUser();
      const { data: row, error } = await user.from('card_photo')
        .insert({ card_id: cardId, storage_path: path, caption: caption || null, content_type: contentType, uploaded_by: who?.user?.email || null })
        .select().single();
      if (error) return json(403, { error: 'You cannot add photos to this card.' });

      let up = await store.upload(path, bytes, { contentType, upsert: false });
      if (up.error && /not found/i.test(up.error.message)) {
        await admin.storage.createBucket(BUCKET, { public: false });
        up = await store.upload(path, bytes, { contentType, upsert: false });
      }
      if (up.error) {
        await user.from('card_photo').delete().eq('id', row.id);
        return json(500, { error: up.error.message });
      }
      return json(200, { photo: row });
    }

    if (req.method === 'DELETE') {
      const id = url.searchParams.get('id');
      if (!id) return json(400, { error: 'id required' });
      const { data: rows, error } = await user.from('card_photo').delete().eq('id', id).select('storage_path');
      if (error || !rows?.length) return json(403, { error: 'You cannot delete this photo.' });
      await store.remove(rows.map((r) => r.storage_path));
      return json(200, { ok: true });
    }

    return json(405, { error: 'Method not allowed' });
  } catch (e) {
    return json(500, { error: e.message || 'Photo service error' });
  }
};
