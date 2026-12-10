import { db, must } from '../../../lib/supabase.js';
import { useLoad, ErrorNote } from '../../../components/ui.jsx';
import { Spinner } from '../../../components/hj/Feedback.jsx';
import { SafetyPage } from '../common.jsx';
import { TemplateAdmin } from '../forms.jsx';

// /safety/setup/forms: office and safety build the inspection forms.
export default function InspectionForms() {
  const t = useLoad(async () => must(await db.from('safety_form_template').select('*').order('kind').order('name')), []);
  return (
    <SafetyPage title="Inspection Forms">
      <ErrorNote error={t.error} />
      {t.loading ? <Spinner /> : <TemplateAdmin key={(t.data || []).map((x) => `${x.id}${x.version}`).join()} templates={t.data || []} onBack={t.reload} />}
    </SafetyPage>
  );
}
