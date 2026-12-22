import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useMyCapabilities } from '../lib/capabilities.js';
import { Spinner } from '../components/hj/Feedback.jsx';
import SafetyDashboard from './safety/Dashboard.jsx';
import Outstanding from './safety/Outstanding.jsx';
import Meetings, { MeetingPage } from './safety/Meetings.jsx';
import Inspections from './safety/Inspections.jsx';
import { InspectionDetail } from './safety/InspectionDetail.jsx';
import Incidents from './safety/Incidents.jsx';
import Observations, { QuickObservation } from './safety/Observations.jsx';
import ObservationsLink from './safety/ObservationsLink.jsx';
import Schedule from './safety/Schedule.jsx';
import EmployeeMetrics from './safety/reports/EmployeeMetrics.jsx';
import Analytics from './safety/reports/Analytics.jsx';
import MeetingDetails from './safety/reports/MeetingDetails.jsx';
import ReportsHome from './safety/reports/ReportsHome.jsx';
import SafetyAlerts from './safety/setup/Alerts.jsx';
import InspectionForms from './safety/setup/Forms.jsx';
import References from './safety/References.jsx';
import { CertsPage, SdsPage, BonusPage } from './safety/Allen.jsx';

const REPORTS = { 'employee-metrics': EmployeeMetrics, analytics: Analytics, 'meeting-details': MeetingDetails };
const HOME = '/safety/dashboard';

function Report({ slug }) {
  const Page = REPORTS[slug];
  return Page ? <Page /> : <Navigate to={HOME} replace />;
}

// Old links: /safety/forms is now Inspections (keeps ?job=).
function ToInspections() {
  const loc = useLocation();
  return <Navigate to={`/safety/inspections${loc.search}`} replace />;
}

// The Safety module, mounted at /safety/*. Each menu item is its own page.
export default function Safety() {
  const me = useMyCapabilities();
  if (me.loading) return <Spinner />;
  const office = me.isOffice;
  const forms = me.isOffice || me.isSafety;
  return (
    <Routes>
      <Route index element={<Navigate to={HOME} replace />} />
      <Route path="dashboard" element={<SafetyDashboard me={me} />} />
      <Route path="outstanding" element={<Outstanding me={me} />} />
      <Route path="meetings" element={<Meetings me={me} />} />
      <Route path="meetings/:id" element={<MeetingPage me={me} />} />
      <Route path="inspections" element={<Inspections me={me} />} />
      <Route path="inspections/:id" element={<InspectionDetail me={me} />} />
      <Route path="forms" element={<ToInspections />} />
      <Route path="incidents" element={<Incidents me={me} />} />
      <Route path="observations" element={<Observations me={me} />} />
      <Route path="observations-link" element={<ObservationsLink />} />
      <Route path="observe" element={<QuickObservation />} />
      <Route path="schedule" element={<Schedule me={me} />} />
      <Route path="reports" element={<ReportsHome />} />
      <Route path="reports/:slug" element={<ReportRoute />} />
      <Route path="setup/alerts" element={me.isAdmin ? <SafetyAlerts me={me} /> : <Navigate to={HOME} replace />} />
      <Route path="setup/forms" element={forms ? <InspectionForms /> : <Navigate to={HOME} replace />} />
      <Route path="certs" element={<CertsPage me={me} />} />
      <Route path="sds" element={<SdsPage me={me} />} />
      <Route path="references" element={<References />} />
      <Route path="bonus" element={office ? <BonusPage me={me} /> : <Navigate to={HOME} replace />} />
      <Route path="*" element={<Navigate to={HOME} replace />} />
    </Routes>
  );
}

function ReportRoute() {
  const slug = useLocation().pathname.split('/').pop();
  return <Report slug={slug} />;
}
