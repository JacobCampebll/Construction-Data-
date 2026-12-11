import { Link } from 'react-router-dom';
import Icon from '../../components/hj/Icon.jsx';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { FIELD_BRIDGES } from '../../lib/fieldApp.js';
import { markLeftField } from './WorkPlan.jsx';

/*
 * Field tools whose iPad screen comes in a later pass open the existing full page from here,
 * so every Work Plan circle already works.
 */
export default function FieldBridge({ slug }) {
  const b = FIELD_BRIDGES[slug];
  return (
    <div className="fa-page">
      <FieldPageHeader title={b.title} />
      <div className="fa-body fa-bridge">
        <p>{b.text}</p>
        <Link to={b.to} className="fa-btn primary" onClick={markLeftField}><Icon name="right" size={16} /> Open {b.title}</Link>
        <p className="fa-muted">Opens the full {b.title} page. Use the Field App button at the top to come back.</p>
      </div>
    </div>
  );
}
