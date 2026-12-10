import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { useSession } from '../lib/session.jsx';
import { REPORT_TREE, findReport, legacyReportPath, reportPath, navLabelOf } from '../lib/reportList.js';
import ProductionAnalysis from './reports/production.jsx';
import DailyReport from './reports/daily.jsx';
import ScheduleVsCards from './reports/schedule.jsx';
import TmReport from './reports/tm.jsx';
import { WeeklyReport, HoursReport } from './reports/weekly.jsx';
import { TimeCardHistory, TimeCardStatus } from './reports/history.jsx';
import {
  JobSummaryPage, EndOfJobPage, CostCodeSummaryPage, CostCodeDetailPage, TagPage, SignaturesPage,
  DetailPage, MaterialsSubsPage, CostPage,
} from './reports/pages.jsx';

// Each report's page, by route slug.
export const REPORT_PAGES = {
  'production-analysis': (p) => <ProductionAnalysis {...p} title="Production Analysis Report" />,
  'job-summary': (p) => <JobSummaryPage {...p} />,
  'end-of-job-review': (p) => <EndOfJobPage {...p} />,
  'cost-code-summary': (p) => <CostCodeSummaryPage {...p} />,
  'cost-code-detail': (p) => <CostCodeDetailPage {...p} />,
  'costs-by-tag': (p) => <TagPage {...p} mode="cost" />,
  'quantities-by-tag': (p) => <TagPage {...p} mode="qty" />,
  'daily-report': (p) => <DailyReport {...p} />,
  weekly: (p) => <WeeklyReport {...p} />,
  'employee-hours': (p) => <HoursReport {...p} kind="employee" />,
  'equipment-hours': (p) => <HoursReport {...p} kind="equipment" />,
  'time-card-status': (p) => <TimeCardStatus {...p} />,
  'time-card-history': (p) => <TimeCardHistory {...p} />,
  'schedule-vs-cards': (p) => <ScheduleVsCards {...p} />,
  signatures: (p) => <SignaturesPage {...p} />,
  'employee-detail': (p) => <DetailPage {...p} kind="employee" />,
  'equipment-detail': (p) => <DetailPage {...p} kind="equipment" />,
  'materials-and-subs': (p) => <MaterialsSubsPage {...p} />,
  'tm-report': (p) => <TmReport {...p} />,
  'job-cost': (p) => <CostPage {...p} which="job" />,
  'unit-cost': (p) => <CostPage {...p} which="unit" />,
};

// /reports and /reports/:slug. Old /reports?r=… links are sent to the new routes.
export default function Reports() {
  const { slug } = useParams();
  const loc = useLocation();
  const { isOffice } = useSession();
  if (!slug) {
    const legacy = legacyReportPath(loc.search);
    return legacy ? <Navigate to={legacy} replace /> : <ReportIndex isOffice={isOffice} />;
  }
  const r = findReport(slug, isOffice);
  const Page = r && REPORT_PAGES[slug];
  if (!Page) return <Navigate to="/reports" replace />;
  return <Page key={`${slug}${loc.search}`} title={r.label} />;
}

// Every report, grouped as in the sidebar (also the phone's way in).
export function ReportIndex({ isOffice }) {
  const visible = (items) => items.filter(([, , office]) => !office || isOffice);
  // Same groups and menu labels as the sidebar; a single report shows its page title.
  return (
    <div className="page hj-index-page">
      <div className="page-head"><h1>Reports</h1></div>
      <div className="hj-index-grid">
        {REPORT_TREE.map((n) => {
          const items = (n.office && !isOffice) ? [] : visible(n.leaf ? [n.leaf] : n.items);
          if (!items.length) return null;
          return (
            <section key={n.group || n.leaf[0]} className="hj-index-group">
              <h2>{n.group || n.leaf[1]}</h2>
              <ul>
                {items.map((t) => <li key={t[0]}><Link to={reportPath(t[0])}>{n.leaf ? t[1] : navLabelOf(t)}</Link></li>)}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
