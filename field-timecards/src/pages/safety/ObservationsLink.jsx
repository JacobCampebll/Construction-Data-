import { useEffect, useMemo, useState } from 'react';
import { AllenLogo } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { PickLink } from '../../components/hj/HistoryFilters.jsx';
import { observeUrl, qrCode, qrPath } from '../../lib/qr.js';
import { SafetyPage, useJobs } from './common.jsx';

// A QR code as inline SVG, drawn in the browser.
export function QrSvg({ text, size = 200, title = 'QR code' }) {
  const q = useMemo(() => qrCode(text), [text]);
  const n = q.modules.size;
  return (
    <svg className="sf-qr" role="img" aria-label={title} data-url={text} width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges">
      <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" />
      <path d={qrPath(q)} fill="#000" />
    </svg>
  );
}

// /safety/observations-link: the QR code and link to the quick observation form.
export default function ObservationsLink() {
  const [jobs, setJobs] = useState([]);
  const [copied, setCopied] = useState('');
  const j = useJobs(jobs);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const job = jobs.length === 1 ? jobs[0] : '';
  const url = observeUrl(origin, job);

  useEffect(() => {
    const done = () => document.body.classList.remove('sf-print-poster');
    window.addEventListener('afterprint', done);
    return () => { window.removeEventListener('afterprint', done); done(); };
  }, []);
  function print() {
    document.body.classList.add('sf-print-poster');
    window.print();
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied('Link copied.'); } catch { setCopied('Copy did not work here. Select the link and copy it.'); }
  }

  return (
    <SafetyPage title="Observations Web Link">
      <section className="sf-obs-hero" aria-label="Observation link">
        <div className="sf-phone" aria-hidden="true">
          <div className="sf-phone-screen">
            <b>Safety Observation</b>
            <span>Job: <i>(required)</i> Select a Job</span>
            <span>Date: <i>(required)</i></span>
            <span>Time: <i>(required)</i></span>
            <span>Is this a negative or positive observation? <em>Negative</em></span>
            <span>Describe what you saw: <i>(required)</i></span>
            <span>How would you rate this?</span>
            <span className="sf-phone-rate"><i /><i /><i /><i /><i /></span>
            <span>Select a cause: <em>Unsafe Act</em></span>
            <span>Select a type: <em>Caught In, On, or Between</em></span>
          </div>
        </div>
        <div className="sf-obs-buttons">
          <button type="button" className="btn hj-btn sf-dark" onClick={print}><Icon name="print" size={14} /> Print</button>
          <a className="btn hj-btn sf-dark" href={url} target="_blank" rel="noreferrer">↗ View Link</a>
          <button type="button" className="hj-link-btn sf-copy" onClick={copy}>Copy link</button>
          {copied && <span className="small sf-copied" role="status">{copied}</span>}
        </div>
        <div className="sf-qr-card">
          <QrSvg text={url} size={190} title={`QR code for ${url}`} />
          <p><b>Scan</b> with your mobile device</p>
          <p className="small">Opens the TACCon observation form</p>
        </div>
      </section>
      <div className="sf-obs-under">
        <PickLink label="Job (optional)" options={j.options} value={jobs} onChange={setJobs} />
        {jobs.length > 1 && <span className="small muted"> Pick one job to put it in the link.</span>}
        <p className="small muted">People sign in with their TACCon account to send an observation.</p>
        <p className="small"><a href={url} target="_blank" rel="noreferrer">{url}</a></p>
      </div>

      <div className="sf-poster" aria-hidden="true">
        <AllenLogo className="allen-logo sf-poster-logo" tagline="Serving Kentucky · Since 1939" />
        <h1>Report a Safety Observation</h1>
        <QrSvg text={url} size={288} title="Observation QR code" />
        <p className="sf-poster-url">{url}</p>
        <p>Scan with your phone camera</p>
      </div>
    </SafetyPage>
  );
}
