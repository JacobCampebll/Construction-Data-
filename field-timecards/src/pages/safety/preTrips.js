import { db } from '../../lib/supabase.js';

// Pre-trip inspections are read here as the Equipment inspections. A database without
// that table (or without access to it) simply shows none.
export async function loadPreTrips(from, to) {
  let q = db.from('pre_trip_inspection').select('*').order('work_date', { ascending: false }).limit(2000);
  if (from) q = q.gte('work_date', from);
  if (to) q = q.lte('work_date', to);
  const { data, error } = await q;
  if (error) return { trips: [], equipment: [] };
  const trips = data || [];
  const ids = [...new Set(trips.map((p) => p.equipment_id).filter(Boolean))];
  const eq = ids.length ? await db.from('equipment').select('id,equipment_no,description,default_operator_id').in('id', ids) : { data: [] };
  return { trips, equipment: eq.data || [] };
}
