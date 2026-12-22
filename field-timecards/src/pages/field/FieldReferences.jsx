import { useSession } from '../../lib/session.jsx';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import ReferenceLinks from '../../components/ReferenceLinks.jsx';

// Field References (Field App): standards, safety regulations and fuel card links. New tab each.
export default function FieldReferences() {
  const { settings } = useSession();
  return (
    <div className="fa-page fa-allen fa-refs">
      <FieldPageHeader title="Field References" />
      <div className="fa-body">
        <ReferenceLinks field fieldLinks={settings?.field_links} />
        <p className="fa-muted">These pages open outside the Field App and need a connection.</p>
      </div>
    </div>
  );
}
