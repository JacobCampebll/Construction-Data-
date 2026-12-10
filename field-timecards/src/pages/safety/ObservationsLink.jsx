import { Link } from 'react-router-dom';
import { SafetyPage } from './common.jsx';

// /safety/observations-link. Observations need sign-in; the link opens the quick form.
export default function ObservationsLink() {
  const url = typeof window !== 'undefined' ? `${window.location.origin}/safety/observe` : '/safety/observe';
  return (
    <SafetyPage title="Observations Web Link">
      <section className="panel sf-next">
        <p>Crews post an observation from a phone at <Link to="/safety/observe">{url}</Link>. People sign in first.</p>
        <p className="small muted">The printable link and QR code page is part of the next Safety update.</p>
      </section>
    </SafetyPage>
  );
}
