import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { configured } from './lib/supabase.js';
import { SessionProvider, useSession } from './lib/session.jsx';
import SignIn from './pages/SignIn.jsx';
import MyCards from './pages/MyCards.jsx';
import NewCard from './pages/NewCard.jsx';
import CardEdit from './pages/CardEdit.jsx';
import CardList from './pages/CardList.jsx';
import Reports from './pages/Reports.jsx';
import Payroll from './pages/Payroll.jsx';
import Admin from './pages/Admin.jsx';
import Activity from './pages/Activity.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Digest from './pages/Digest.jsx';
import Files from './pages/Files.jsx';
import TmTickets from './pages/TmTickets.jsx';
import TmRates from './pages/TmRates.jsx';
import CostExport from './pages/CostExport.jsx';
import ChangeOrders from './pages/ChangeOrders.jsx';
import ScheduleJobs from './pages/admin/ScheduleJobs.jsx';
import { AllenLogo } from './components/ui.jsx';

const ROLE_TEXT = { foreman: 'Foreman', office: 'Office', admin: 'Admin' };

export default function App() {
  if (!configured) {
    return (
      <div className="signin"><div className="signin-card">
        <h1>Field Time Cards</h1>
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
  if (session === undefined || (session && profile === undefined)) return <div className="loading">Loading…</div>;
  if (!session) return <SignIn />;
  if (!profile) {
    return (
      <div className="signin"><div className="signin-card">
        <h1>No access yet</h1>
        <p>You are signed in as <b>{session.user.email}</b>, but this account has not been set up for field time cards.</p>
        <p className="muted">Ask the office to add you.</p>
        {error && <p className="error">{error}</p>}
        <button className="btn" onClick={signOut}>Sign out</button>
      </div></div>
    );
  }

  return (
    <div className="app">
      <div className="chrome">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="Field Time Cards home">
          <AllenLogo />
          <span className="brand-text">Field Time Cards</span>
        </NavLink>
        <div className="who">
          <div className="who-text">
            <b title={profile.email}>{profile.display_name}</b>
            <small>{ROLE_TEXT[profile.role] || profile.role}</small>
          </div>
          <button className="btn small on-brand" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <nav className="mainnav">
        {isOffice && <NavLink to="/" end>Dashboard</NavLink>}
        <NavLink to={isOffice ? '/mine' : '/'} end>My cards</NavLink>
        {isOffice && <NavLink to="/cards">All cards</NavLink>}
        {isOffice && <NavLink to="/digest">Digest</NavLink>}
        <NavLink to="/files">Photos & docs</NavLink>
        {isOffice && <NavLink to="/change-orders">Change orders</NavLink>}
        {isOffice && <NavLink to="/tm-tickets">T&M tickets</NavLink>}
        <NavLink to="/reports">Reports</NavLink>
        {isOffice && <NavLink to="/payroll">Payroll</NavLink>}
        {isOffice && <NavLink to="/cost-export">Cost export</NavLink>}
        {isOffice && <NavLink to="/activity">Activity</NavLink>}
        {isAdmin && <NavLink to="/admin">Setup</NavLink>}
      </nav>
      </div>
      <main>
        <Routes>
          <Route path="/" element={isOffice ? <Dashboard /> : <MyCards />} />
          <Route path="/mine" element={<MyCards />} />
          <Route path="/digest" element={isOffice ? <Digest /> : <Navigate to="/" />} />
          <Route path="/files" element={<Files />} />
          <Route path="/schedule-jobs" element={isOffice ? <div className="page"><div className="page-head"><h1>Schedule jobs</h1></div><ScheduleJobs /></div> : <Navigate to="/" />} />
          <Route path="/change-orders/:id?" element={isOffice ? <ChangeOrders /> : <Navigate to="/" />} />
          <Route path="/tm-tickets/:id?" element={isOffice ? <TmTickets /> : <Navigate to="/" />} />
          <Route path="/tm-rates" element={isOffice ? <TmRates /> : <Navigate to="/" />} />
          <Route path="/cost-export" element={isOffice ? <CostExport /> : <Navigate to="/" />} />
          <Route path="/new" element={<NewCard />} />
          <Route path="/card/:id" element={<CardEdit />} />
          <Route path="/cards" element={isOffice ? <CardList /> : <Navigate to="/" />} />
          <Route path="/reports/*" element={<Reports />} />
          <Route path="/payroll" element={isOffice ? <Payroll /> : <Navigate to="/" />} />
          <Route path="/activity" element={isOffice ? <Activity /> : <Navigate to="/" />} />
          <Route path="/admin/*" element={isAdmin ? <Admin /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}
