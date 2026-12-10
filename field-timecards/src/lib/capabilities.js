import { db, must } from './supabase.js';
import { useSession } from './session.jsx';
import { useLoad } from '../components/ui.jsx';

// The signed-in user's extra capabilities (field.app_user_capability): pm, superintendent,
// accounting, safety, shop. The database checks them again (field.has_capability); this
// only decides what the screen offers.
export function useMyCapabilities() {
  const { profile, isAdmin, isOffice } = useSession();
  const email = profile?.email || '';
  const load = useLoad(async () => {
    if (!email) return [];
    const rows = must(await db.from('app_user_capability').select('capability').eq('email', email));
    return (rows || []).map((r) => r.capability);
  }, [email]);
  const caps = load.data || [];
  return {
    caps,
    loading: load.loading,
    has: (c) => caps.includes(c),
    isSafety: caps.includes('safety'),
    email,
    isAdmin,
    isOffice,
  };
}
