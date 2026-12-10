import { Link } from 'react-router-dom';
import Icon from '../../components/hj/Icon.jsx';

// C1: shown on Time Cards when no card is open.
export default function Landing({ children }) {
  return (
    <div className="tc-landing">
      <div className="tc-landing-band">
        <h2>How do you want to create your time card?</h2>
        <div className="tc-landing-cards">
          <Link to="/new" className="tc-create-card">
            <h3>Create a New Time Card</h3>
            <span className="tc-create-icon" aria-hidden="true"><Icon name="timecard" size={44} /></span>
            <span className="btn hj-btn outline tc-create-btn">Start from Scratch</span>
          </Link>
          <Link to="/new?mode=copy" className="tc-create-card">
            <h3>Copy a Time Card to Today</h3>
            <span className="tc-create-icon" aria-hidden="true"><Icon name="copy" size={42} /></span>
            <span className="btn hj-btn outline tc-create-btn">Copy Previous</span>
          </Link>
        </div>
      </div>
      {children}
    </div>
  );
}
