import { NothingToDisplay } from '../components/hj/Feedback.jsx';

// Placeholder route. The Quantities workspace is built in a later phase.
export default function Quantities() {
  return (
    <div className="page">
      <div className="page-head"><h1>Quantities</h1></div>
      <section className="panel">
        <NothingToDisplay />
        <p className="muted small">Installed quantities by job and cost code will show here. For now, see Reports → Cost code progress and Production analysis.</p>
      </section>
    </div>
  );
}
