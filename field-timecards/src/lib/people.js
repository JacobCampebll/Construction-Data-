// "Pat Lee" -> "PL"; emails use the parts around dots and the @.
export function initials(name = '') {
  const parts = String(name).trim().split(/[\s@._,-]+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
