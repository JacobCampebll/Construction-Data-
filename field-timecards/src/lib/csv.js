export function toCsv(rows, columns) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => cell(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => cell(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','));
  return [head, ...body].join('\r\n') + '\r\n';
}

export function download(name, text, type = 'text/csv') {
  const blob = text instanceof Blob ? text : new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export const num = (v) => (v === '' || v == null ? null : Number(v));
export const hrs = (v) => (v == null || v === 0 ? '' : Number(v).toFixed(2).replace(/\.?0+$/, ''));
export const qty = (v) => (v == null ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 }));
