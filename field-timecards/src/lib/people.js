// "Pat Lee" -> "PL"; emails use the parts around dots and the @.
export function initials(name = '') {
  const parts = String(name).trim().split(/[\s@._,-]+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const titleCase = (s) => s.split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');

// A person as people read it: their display name when known, otherwise the part of an
// email before the @, title-cased ("test.foreman@x" -> "Test Foreman"). Never the raw email.
export function personName(who, names = {}) {
  if (who == null) return '';
  const s = String(who).trim();
  if (!s) return '';
  const known = names[s] || names[s.toLowerCase()];
  if (known) return known;
  if (!s.includes('@')) return s;
  return titleCase(s.split('@')[0].replace(/[._+-]+/g, ' ')) || 'Someone';
}

const SYSTEM_ACTORS = new Set(['', 'postgres', 'service_role', 'supabase_admin', 'authenticator', 'system']);

// Who did something in the activity log. Database/system accounts read as "System sync".
export function actorName(actor, names = {}) {
  const s = actor == null ? '' : String(actor).trim();
  if (SYSTEM_ACTORS.has(s.toLowerCase())) return 'System sync';
  return personName(s, names);
}
