// "Pat Lee" -> "PL"; emails use the parts around dots and the @.
export function initials(name = '') {
  const parts = String(name).trim().split(/[\s@._,-]+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const titleCase = (s) => s.split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');

// A deliverable address: one @, a dotted domain, and not a test/placeholder domain
// (.invalid, .test, .example, example.com, example.org). Only these become mailto: links.
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s.]+$/;
const FAKE_DOMAIN = /(\.invalid|\.test|\.example|(^|\.)example\.com|(^|\.)example\.org)$/i;
export function isRealEmail(email) {
  const s = String(email ?? '').trim();
  if (!EMAIL_SHAPE.test(s)) return false;
  return !FAKE_DOMAIN.test(s.split('@')[1]);
}

// Placeholder names and test addresses that must never show as a person on a card.
const FAKE_NAME = /^test( data)?$/i;
export function isPlaceholderEmail(email = '') {
  const domain = String(email).trim().toLowerCase().split('@')[1] || '';
  return FAKE_DOMAIN.test(domain);
}

// A person as people read it: their display name when known, otherwise the part of an
// email before the @, title-cased ("pat.lee@x" -> "Pat Lee"). Never the raw email.
// Test names ("Test", "Test Data") and test addresses (.invalid, example.com) read as ''
// so callers can drop the "by …" part instead of printing a fake name.
export function personName(who, names = {}) {
  if (who == null) return '';
  const s = String(who).trim();
  if (!s) return '';
  const known = names[s] || names[s.toLowerCase()];
  if (known && !FAKE_NAME.test(String(known).trim())) return known;
  if (FAKE_NAME.test(s)) return '';
  if (!s.includes('@')) return s;
  if (isPlaceholderEmail(s)) return '';
  const fromEmail = titleCase(s.split('@')[0].replace(/[._+-]+/g, ' '));
  if (FAKE_NAME.test(fromEmail)) return '';
  return fromEmail || 'Someone';
}

// "Approved by Pat Lee", or just "Approved" when the name is unknown or a test account.
export const byLine = (verb, who, names = {}) => {
  const n = personName(who, names);
  return n ? `${verb} by ${n}` : verb;
};

const SYSTEM_ACTORS = new Set(['', 'postgres', 'service_role', 'supabase_admin', 'authenticator', 'system']);

// Who did something in the activity log. Database/system accounts read as "System sync".
export function actorName(actor, names = {}) {
  const s = actor == null ? '' : String(actor).trim();
  if (SYSTEM_ACTORS.has(s.toLowerCase())) return 'System sync';
  return personName(s, names) || 'Someone';
}
