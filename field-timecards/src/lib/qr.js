// QR codes drawn in the browser (the MIT "qrcode" package). Nothing is sent anywhere.
import QRCode from 'qrcode';

// The quick observation form, on one job when a job is given.
export const observeUrl = (origin, job) => `${String(origin || '').replace(/\/$/, '')}/safety/observe${job ? `?job=${encodeURIComponent(job)}` : ''}`;

export function qrCode(text) {
  return QRCode.create(String(text || ''), { errorCorrectionLevel: 'M' });
}

// The text a QR code holds, read back from its segments.
export function qrText(q) {
  const dec = new TextDecoder();
  return q.segments.map((s) => (typeof s.data === 'string' ? s.data : dec.decode(s.data))).join('');
}

// One SVG path for the dark modules, in a size × size box (no quiet zone).
export function qrPath(q) {
  const { size, data } = q.modules;
  let d = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`;
  }
  return d;
}
