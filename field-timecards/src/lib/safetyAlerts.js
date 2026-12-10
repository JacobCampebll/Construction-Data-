// Safety › Setup › Alerts: recipients, phone numbers and e-mail-to-SMS carriers.
export const ALERTS_KEY = 'safety_alert_recipients';
export const ALERT_KINDS = [['near_miss', 'Near Miss'], ['incident', 'Incidents'], ['inspection', 'Inspections'], ['observation', 'Observations']];

// Carrier → e-mail-to-SMS domain. "Other" is typed in.
export const CARRIERS = [
  ['AT&T', 'mms.att.net'],
  ['Verizon', 'vzwpix.com'],
  ['T-Mobile', 'tmomail.net'],
  ['US Cellular', 'mms.uscc.net'],
  ['Cricket', 'mms.cricketwireless.net'],
  ['Boost', 'myboostmobile.com'],
  ['Other', ''],
];
export const carrierDomain = (carrier) => (CARRIERS.find(([c]) => c === carrier) || ['', ''])[1];

export const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
// (859) 270-7752; anything that is not 10 digits shows as typed.
export function formatPhone(s) {
  const d = digits(s);
  if (d.length !== 10) return String(s || '').trim();
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}
export const smsAddress = (phone, carrier, other = '') => {
  const d = digits(phone);
  const dom = carrier === 'Other' ? other : carrierDomain(carrier);
  return d.length === 10 && dom ? `${d}@${dom}` : '';
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Problems with a recipient, in order; empty when it can be saved.
export function recipientErrors(r) {
  const errs = [];
  if (!String(r.first_name || '').trim() || !String(r.last_name || '').trim()) errs.push('Enter a first and last name.');
  if (r.email_on && !EMAIL.test(String(r.email || '').trim())) errs.push('Enter a valid e-mail.');
  if (r.sms_on && digits(r.phone).length !== 10) errs.push('Enter a 10-digit phone number.');
  return errs;
}

export const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `r${Date.now()}${Math.random().toString(36).slice(2, 8)}`);

// Add or replace one entry (by id) in a saved list; remove drops it.
export function upsertEntry(list, entry) {
  const rows = Array.isArray(list) ? list : [];
  return rows.some((x) => x.id === entry.id) ? rows.map((x) => (x.id === entry.id ? entry : x)) : [...rows, entry];
}
export const removeEntry = (list, id) => (Array.isArray(list) ? list : []).filter((x) => x.id !== id);
