import { Route, Routes, Navigate } from 'react-router-dom';
import FieldShell from '../../components/field/FieldShell.jsx';
import WorkPlan from './WorkPlan.jsx';
import FieldTimeCard from './FieldTimeCard.jsx';
import FieldDiary from './FieldDiary.jsx';
import FieldPhotos from './FieldPhotos.jsx';
import FieldMaterials from './FieldMaterials.jsx';
import FieldAddItems from './FieldAddItems.jsx';
import FieldJobNotes from './FieldJobNotes.jsx';
import FieldJobAnalysis from './FieldJobAnalysis.jsx';
import FieldTimeCardReview from './FieldTimeCardReview.jsx';
import FieldDailyDigest from './FieldDailyDigest.jsx';
import FieldProjectControls from './FieldProjectControls.jsx';
import FieldMeetings from './FieldMeetings.jsx';
import FieldMeetingDetail from './FieldMeetingDetail.jsx';
import FieldForms, { FieldFormView } from './FieldForms.jsx';
import FieldAddForm from './FieldAddForm.jsx';
import FieldInspections from './FieldInspections.jsx';
import FieldNearMiss from './FieldNearMiss.jsx';
import FieldIncidents from './FieldIncidents.jsx';
import FieldIncidentForm from './FieldIncidentForm.jsx';
import FieldObservations from './FieldObservations.jsx';
import FieldRepairRequests from './FieldRepairRequests.jsx';
import FieldTruckOrders from './FieldTruckOrders.jsx';
import FieldSchedule from './FieldSchedule.jsx';
import FieldQc from './FieldQc.jsx';
import FieldFleet from './FieldFleet.jsx';
import FieldBidItems from './FieldBidItems.jsx';
import FieldReferences from './FieldReferences.jsx';

/*
 * The Field App (iPad), under /field. Its own frame (FieldShell): no sidebar, no breadcrumb.
 */
export default function FieldApp() {
  return (
    <FieldShell>
      <Routes>
        <Route index element={<WorkPlan />} />
        <Route path="time-card" element={<FieldTimeCard />} />
        <Route path="timecard" element={<FieldTimeCard />} />
        <Route path="diary" element={<FieldDiary />} />
        <Route path="photos" element={<FieldPhotos />} />
        <Route path="materials" element={<FieldMaterials />} />
        <Route path="materials/add" element={<FieldAddItems />} />
        <Route path="job-notes" element={<FieldJobNotes />} />
        <Route path="job-analysis" element={<FieldJobAnalysis />} />
        <Route path="time-card-review" element={<FieldTimeCardReview />} />
        <Route path="daily-digest" element={<FieldDailyDigest />} />
        <Route path="project-controls/:section?" element={<FieldProjectControls />} />
        <Route path="meetings" element={<FieldMeetings />} />
        <Route path="meetings/:id" element={<FieldMeetingDetail />} />
        <Route path="forms" element={<FieldForms />} />
        <Route path="forms/new" element={<FieldAddForm />} />
        <Route path="forms/:id" element={<FieldFormView />} />
        <Route path="inspections" element={<FieldInspections />} />
        <Route path="near-miss" element={<FieldNearMiss />} />
        <Route path="incidents" element={<FieldIncidents />} />
        <Route path="incidents/:id" element={<FieldIncidentForm />} />
        <Route path="observations" element={<FieldObservations />} />
        <Route path="repair-requests/:id?" element={<FieldRepairRequests />} />
        <Route path="truck-orders/:id?" element={<FieldTruckOrders />} />
        <Route path="schedule" element={<FieldSchedule />} />
        <Route path="qc" element={<FieldQc />} />
        <Route path="fleet" element={<FieldFleet />} />
        <Route path="bid-items" element={<FieldBidItems />} />
        <Route path="references" element={<FieldReferences />} />
        <Route path="*" element={<Navigate to="/field" replace />} />
      </Routes>
    </FieldShell>
  );
}
