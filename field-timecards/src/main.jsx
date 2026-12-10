import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './tokens.css';
import './styles.css';
import './components/hj/hj.css';
import './pages/timecards/timecards.css';
import './pages/reports/reports.css';
import './pages/tools.css';
import './pages/safety/safety.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
