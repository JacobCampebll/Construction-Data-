import { Route, Routes, Navigate } from 'react-router-dom';
import FieldShell from '../../components/field/FieldShell.jsx';
import WorkPlan from './WorkPlan.jsx';
import FieldTimeCard from './FieldTimeCard.jsx';
import FieldDiary from './FieldDiary.jsx';
import FieldPhotos from './FieldPhotos.jsx';
import FieldMaterials from './FieldMaterials.jsx';
import FieldAddItems from './FieldAddItems.jsx';
import FieldJobNotes from './FieldJobNotes.jsx';
import FieldBridge from './FieldBridge.jsx';
import FieldJobAnalysis from './FieldJobAnalysis.jsx';
import FieldTimeCardReview from './FieldTimeCardReview.jsx';
import FieldDailyDigest from './FieldDailyDigest.jsx';
import FieldProjectControls from './FieldProjectControls.jsx';

// Pages whose iPad screens come in a later pass: they open the full page for now.
export const BRIDGED = ['meetings', 'forms', 'inspections', 'near-miss', 'incidents', 'observations'];

/*
 * The Field App (iPad), under /field. Its own frame (FieldShell): no sidebar, no breadcrumb.
 */
export default function FieldApp() {
  return (
    <FieldShell>
      <Routes>
        <Route index element={<WorkPlan />} />
        <Route path="time-card" element={<FieldTimeCard />} />
        <Route path="diary" element={<FieldDiary />} />
        <Route path="photos" element={<FieldPhotos />} />
        <Route path="materials" element={<FieldMaterials />} />
        <Route path="materials/add" element={<FieldAddItems />} />
        <Route path="job-notes" element={<FieldJobNotes />} />
        <Route path="job-analysis" element={<FieldJobAnalysis />} />
        <Route path="time-card-review" element={<FieldTimeCardReview />} />
        <Route path="daily-digest" element={<FieldDailyDigest />} />
        <Route path="project-controls/:section?" element={<FieldProjectControls />} />
        <Route path="meetings/:id" element={<FieldBridge slug="meetings" />} />
        <Route path="forms/new" element={<FieldBridge slug="forms" />} />
        <Route path="forms/:id" element={<FieldBridge slug="forms" />} />
        <Route path="incidents/new" element={<FieldBridge slug="incidents" />} />
        <Route path="incidents/:id" element={<FieldBridge slug="incidents" />} />
        {BRIDGED.map((s) => <Route key={s} path={s} element={<FieldBridge slug={s} />} />)}
        <Route path="*" element={<Navigate to="/field" replace />} />
      </Routes>
    </FieldShell>
  );
}
