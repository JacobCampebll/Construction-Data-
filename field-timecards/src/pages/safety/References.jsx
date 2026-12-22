import { useSession } from '../../lib/session.jsx';
import ReferenceLinks from '../../components/ReferenceLinks.jsx';
import { SafetyPage } from './common.jsx';

// Safety › Field References: road standards, safety regulations and fuel card links.
export default function References() {
  const { settings } = useSession();
  return (
    <SafetyPage title="Field References">
      <p className="small muted">Outside pages for the field. Each opens in a new tab.</p>
      <ReferenceLinks fieldLinks={settings?.field_links} />
    </SafetyPage>
  );
}
