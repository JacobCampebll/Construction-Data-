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

/*
 * What a QR code scanned in the Field App opens:
 *   the observe link (observeUrl)  → { kind: 'observe', job, to: '/field/observations?job=…' }
 *   taccon:template:{id}           → { kind: 'template', id, to: '/field/forms/new?template=…' }
 *   taccon:equipment:{no}          → { kind: 'equipment', no, to: '/field/forms/new?inspect=1&equipment=…' }
 * Anything else → null.
 */
export function parseFieldQr(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const m = /^taccon:(template|equipment):(.+)$/i.exec(s);
  if (m) {
    const v = m[2].trim();
    if (!v) return null;
    if (m[1].toLowerCase() === 'template') return { kind: 'template', id: v, to: `/field/forms/new?template=${encodeURIComponent(v)}` };
    return { kind: 'equipment', no: v, to: `/field/forms/new?inspect=1&equipment=${encodeURIComponent(v)}` };
  }
  let u = null;
  try { u = new URL(s); } catch { u = null; }
  if (u && /^https?:$/.test(u.protocol) && /\/safety\/observe\/?$/.test(u.pathname)) {
    const job = u.searchParams.get('job') || '';
    return { kind: 'observe', job, to: `/field/observations${job ? `?job=${encodeURIComponent(job)}` : ''}` };
  }
  return null;
}
