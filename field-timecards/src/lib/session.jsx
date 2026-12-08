import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { db, friendly } from './supabase.js';

const Ctx = createContext(null);

export function SessionProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(undefined);
  const [settings, setSettings] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = db.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadProfile = useCallback(async () => {
    if (!session) { setProfile(null); return; }
    setError('');
    const { data, error } = await db.rpc('my_profile');
    if (error) { setError(friendly(error)); setProfile(null); return; }
    setProfile(data || null);
    if (data) {
      const { data: s } = await db.from('setting').select('key,value');
      setSettings(Object.fromEntries((s || []).map((r) => [r.key, r.value])));
    }
  }, [session]);

  useEffect(() => { if (session !== undefined) loadProfile(); }, [session, loadProfile]);

  const role = profile?.role;
  const value = {
    session,
    profile,
    settings,
    error,
    reload: loadProfile,
    isOffice: role === 'office' || role === 'admin',
    isAdmin: role === 'admin',
    weekStart: Number(settings.pay_week_start ?? 1),
    signOut: () => db.auth.signOut(),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
