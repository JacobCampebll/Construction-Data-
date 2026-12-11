import { useEffect, useState } from 'react';
import { Route, Routes, Navigate, useNavigate } from 'react-router-dom';
import { configured } from './lib/supabase.js';
import { SessionProvider, useSession } from './lib/session.jsx';
import SignIn from './pages/SignIn.jsx';
import TimeCards from './pages/timecards/Workspace.jsx';
import Reports from './pages/Reports.jsx';
import Payroll from './pages/Payroll.jsx';
import Admin from './pages/Admin.jsx';
import Setup from './pages/setup/Setup.jsx';
import Activity from './pages/Activity.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Digest from './pages/Digest.jsx';
import Files from './pages/Files.jsx';
import TmTickets from './pages/TmTickets.jsx';
import TmRates from './pages/TmRates.jsx';
import CostExport from './pages/CostExport.jsx';
import ChangeOrders from './pages/ChangeOrders.jsx';
import ScheduleJobs from './pages/admin/ScheduleJobs.jsx';
import AppShell from './components/hj/AppShell.jsx';
import { Spinner } from './components/hj/Feedback.jsx';
import Quantities from './pages/Quantities.jsx';
import LiveData from './pages/LiveData.jsx';
import DiaryNotes from './pages/DiaryNotes.jsx';
import { FieldLinks } from './pages/Integrations.jsx';
import Safety from './pages/Safety.jsx';
import JobSetup from './pages/JobSetup.jsx';
import Requests from './pages/Requests.jsx';
import Alerts from './pages/Alerts.jsx';
import { APP_NAME } from './lib/brand.js';
import { useMyCapabilities } from './lib/capabilities.js';
import { takeReturn } from './lib/returnTo.js';
import FieldApp from './pages/field/FieldApp.jsx';
import { readFieldMode, writeFieldMode, isTouchTablet, shouldOfferField } from './lib/fieldMode.js';

// Back to the page the user was on before signing in (the QR code's observation form).
function ReturnAfterSignIn() {
  const nav = useNavigate();
  useEffect(() => { const p = takeReturn(); if (p && `${window.location.pathname}${window.location.search}` !== p) nav(p, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// A foreman's home. With Field App mode on this device it opens the Work Plan; on a touch
// tablet that has not chosen yet, a one-time banner offers it. Office users never get here.
export function ForemanHome({ role = 'foreman' }) {
  const [mode, setMode] = useState(readFieldMode);
  const offer = shouldOfferField({ role, mode, touch: isTouchTablet() });
  if (offer === 'redirect') return <Navigate to="/field" replace />;
  const choose = (m) => { writeFieldMode(m); setMode(m); };
  return (
    <>
      {offer === 'banner' && (
        <div className="banner fa-offer" role="region" aria-label="Field App">
          <span>Use the Field App on this iPad?</span>
          <button type="button" className="btn primary" onClick={() => choose('field')}>Open Field App</button>
          <button type="button" className="btn" onClick={() => choose('desktop')}>Keep this view</button>
        </div>
      )}
      <TimeCards scope="mine" />
    </>
  );
}

export default function App() {
  if (!configured) {
    return (
      <div className="signin"><div className="signin-card">
        <h1>{APP_NAME}</h1>
        <p className="error">This build has no database settings. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY and rebuild.</p>
      </div></div>
    );
  }
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  );
}

function Shell() {
  const { session, profile, error, isOffice, isAdmin, signOut } = useSession();
  const caps = useMyCapabilities();
  if (session === undefined || (session && profile === undefined)) return <div className="loading"><Spinner /></div>;
  if (!session) return <SignIn />;
  if (!profile) {
    return (
      <div className="signin"><div className="signin-card">
        <h1>No access yet</h1>
        <p>You are signed in as <b>{session.user.email}</b>, but this account has not been set up for {APP_NAME} yet.</p>
        <p className="muted">Ask the office to add you.</p>
        {error && <p className="error">{error}</p>}
        <button className="btn" onClick={signOut}>Sign out</button>
      </div></div>
    );
  }

  return (
    <AppShell profile={profile} isOffice={isOffice} isAdmin={isAdmin} isSafety={caps.isSafety} onSignOut={signOut}>
      <ReturnAfterSignIn />
      <Routes>
        <Route path="/" element={isOffice ? <Dashboard /> : <ForemanHome role={profile.role} />} />
        <Route path="/mine" element={<TimeCards scope="mine" />} />
        <Route path="/digest" element={isOffice ? <Digest /> : <Navigate to="/" />} />
        <Route path="/files" element={<Files />} />
        <Route path="/diary-notes" element={<DiaryNotes />} />
        <Route path="/live/:tab?" element={<LiveData />} />
        <Route path="/field-links" element={<FieldLinks />} />
        <Route path="/safety" element={<Navigate to="/safety/dashboard" replace />} />
        <Route path="/safety/*" element={<Safety />} />
        <Route path="/job-setup" element={<JobSetup />} />
        <Route path="/requests/:tab?" element={<Requests />} />
        <Route path="/alerts" element={isOffice ? <Alerts /> : <Navigate to="/" />} />
        <Route path="/quantities" element={isOffice ? <Quantities /> : <Navigate to="/" />} />
        <Route path="/schedule-jobs" element={isOffice ? <div className="page"><div className="page-head"><h1>Schedule Jobs</h1></div><ScheduleJobs /></div> : <Navigate to="/" />} />
        <Route path="/change-orders/:id?" element={isOffice ? <ChangeOrders /> : <Navigate to="/" />} />
        <Route path="/tm-tickets/:id?" element={isOffice ? <TmTickets /> : <Navigate to="/" />} />
        <Route path="/tm-rates" element={isOffice ? <TmRates /> : <Navigate to="/" />} />
        <Route path="/cost-export" element={isOffice ? <CostExport /> : <Navigate to="/" />} />
        <Route path="/new" element={<TimeCards />} />
        <Route path="/card/:id" element={<TimeCards />} />
        <Route path="/cards" element={isOffice ? <TimeCards scope="all" /> : <Navigate to="/" />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reports/:slug" element={<Reports />} />
        <Route path="/payroll" element={isOffice ? <Payroll /> : <Navigate to="/" />} />
        <Route path="/activity" element={isOffice ? <Activity /> : <Navigate to="/" />} />
        <Route path="/setup" element={isAdmin ? <Setup /> : <Navigate to="/" />} />
        <Route path="/setup/:slug" element={isAdmin ? <Setup /> : <Navigate to="/" />} />
        <Route path="/setup/jobs/:job" element={isAdmin ? <Setup /> : <Navigate to="/" />} />
        <Route path="/setup/:slug/set/:code" element={isAdmin ? <Setup /> : <Navigate to="/" />} />
        <Route path="/admin/*" element={isAdmin ? <Admin /> : <Navigate to="/" />} />
        <Route path="/field/*" element={<FieldApp />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </AppShell>
  );
}
