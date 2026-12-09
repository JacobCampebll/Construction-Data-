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
            <span className="tc-create-icon"><Icon name="plus" size={30} /></span>
            <b>Create a New Time Card</b>
            <span>Start from Scratch</span>
          </Link>
          <Link to="/new?mode=copy" className="tc-create-card">
            <span className="tc-create-icon"><Icon name="copy" size={28} /></span>
            <b>Copy a Time Card to Today</b>
            <span>Copy Previous</span>
          </Link>
        </div>
      </div>
      {children}
    </div>
  );
}
