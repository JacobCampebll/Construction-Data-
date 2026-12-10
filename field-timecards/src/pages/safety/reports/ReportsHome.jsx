import { Link } from 'react-router-dom';
import { SafetyPage } from '../common.jsx';

export const SAFETY_REPORTS = [
  ['employee-metrics', 'Employee Metrics Report', 'Meetings attended, inspections recorded, failed items found, observations and incidents per employee.'],
  ['analytics', 'Analytics', 'Charts and a groupable list of inspections, near misses, incidents and observations.'],
  ['meeting-details', 'Meeting Details Report', 'Every meeting in a date range as one PDF, with attendance, documents and signatures.'],
];

// /safety/reports
export default function ReportsHome() {
  return (
    <SafetyPage title="Reports">
      <ul className="panel sf-report-links">
        {SAFETY_REPORTS.map(([slug, name, what]) => (
          <li key={slug}><Link to={`/safety/reports/${slug}`}><b>{name}</b></Link><span className="small muted">{what}</span></li>
        ))}
      </ul>
    </SafetyPage>
  );
}
