import { useEffect, useRef, useState } from 'react';
import FieldSheet from './FieldSheet.jsx';

export const canScan = (win = globalThis.window) => Boolean(win && 'BarcodeDetector' in win && win.navigator?.mediaDevices?.getUserMedia);

/*
 * Scan QR Code: the iPad's rear camera and the browser's own BarcodeDetector (nothing is sent
 * anywhere). Where the browser cannot scan, type the code printed under the QR instead.
 */
export default function QrScanner({ onResult, onClose }) {
  const video = useRef();
  const [typed, setTyped] = useState('');
  const [camErr, setCamErr] = useState('');
  const scan = canScan();
  useEffect(() => {
    if (!scan) return undefined;
    let stream = null;
    let timer = null;
    let live = true;
    (async () => {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!live) return;
        video.current.srcObject = stream;
        await video.current.play?.();
        const tick = async () => {
          if (!live) return;
          try {
            const found = await detector.detect(video.current);
            if (found?.[0]?.rawValue) { onResult(found[0].rawValue); return; }
          } catch { /* keep looking */ }
          timer = setTimeout(tick, 300);
        };
        tick();
      } catch { if (live) setCamErr('The camera could not be opened. Type the code instead.'); }
    })();
    return () => { live = false; clearTimeout(timer); stream?.getTracks?.().forEach((tr) => tr.stop()); };
  }, [scan]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <FieldSheet title="Scan QR Code" onClose={onClose} side="center" className="fa-qr-sheet">
      {scan && !camErr && <video ref={video} className="fa-qr-video" muted playsInline aria-label="Camera" />}
      {camErr && <p className="fa-muted">{camErr}</p>}
      <form className="fa-group fa-group-col" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onResult(typed.trim()); }}>
        <label htmlFor="fa-qr-text">Type the code under the QR</label>
        <input id="fa-qr-text" value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="off" />
        <button type="submit" className="fa-btn primary">Open</button>
      </form>
    </FieldSheet>
  );
}
