// Labels and rules for the Safety and Job Setup screens. Pure functions so they can be tested.
// The database enforces who may do what (RLS and triggers); these only decide what the screen offers.

export const CAPABILITIES = [
  ['pm', 'PM', 'PM approval stage on time cards'],
  ['superintendent', 'Superintendent', 'Superintendent approval stage on time cards'],
  ['accounting', 'Accounting', 'Accounting review before the Vista push'],
  ['safety', 'Safety', 'Job safety notes, incident review, lock and close, certifications, SDS library'],
  ['shop', 'Shop', 'Equipment repair requests and pre-trip follow-up'],
];

export const OBSERVATION_KINDS = [
  ['observation', 'Observation'],
  ['positive', 'Positive'],
  ['hazard', 'Hazard'],
  ['near_miss', 'Near miss'],
];

export const INCIDENT_TYPES = [
  ['injury', 'Injury'],
  ['near_miss', 'Near miss'],
  ['property_damage', 'Property damage'],
  ['vehicle', 'Vehicle'],
  ['environmental', 'Environmental'],
  ['other', 'Other'],
];

export const SEVERITIES = [
  ['minor', 'Minor'],
  ['recordable', 'Recordable'],
  ['lost_time', 'Lost time'],
  ['serious', 'Serious'],
];

export const INCIDENT_STATUS = { open: 'Open', under_review: 'Under review', locked: 'Locked', closed: 'Closed' };

export const CERT_KINDS = [
  ['cert', 'Certification'],
  ['training', 'Training'],
  ['license', 'License'],
  ['skill', 'Skill'],
];

export const JOB_NOTE_KINDS = [
  ['general', 'General'],
  ['safety_requirement', 'Safety requirement'],
  ['high_risk_area', 'High-risk area'],
  ['estimate', 'Estimate'],
  ['budget', 'Budget'],
  ['po', 'PO'],
];

export const NOTE_SEVERITIES = [
  ['info', 'Info'],
  ['caution', 'Caution'],
  ['danger', 'Danger'],
];

export const label = (list, key) => (list.find(([k]) => k === key) || [key, key])[1];

// Which status changes the incident screen offers. Locking, unlocking and closing are
// for safety or admin only (the database refuses them for anyone else).
export function incidentActions(status, { canLock = false, canEdit = false } = {}) {
  const out = [];
  if (status === 'open' && canEdit) out.push(['under_review', 'Send for review']);
  if (status === 'under_review' && canEdit) out.push(['open', 'Reopen']);
  if (canLock) {
    if (status === 'open' || status === 'under_review') out.push(['locked', 'Lock']);
    if (status === 'locked') out.push(['under_review', 'Unlock'], ['closed', 'Close']);
    if (status === 'closed') out.push(['under_review', 'Reopen']);
  }
  return out;
}

// Mirrors field.can_edit_incident: safety/admin always; otherwise the author or an
// editing collaborator while the incident is not locked or closed.
export function canEditIncident(inc, { email, isAdmin = false, isSafety = false, collaborators = [] } = {}) {
  if (!inc) return false;
  if (isSafety || isAdmin) return true;
  if (inc.status === 'locked' || inc.status === 'closed') return false;
  const me = String(email || '').toLowerCase();
  if (String(inc.created_by || '').toLowerCase() === me) return true;
  return collaborators.some((c) => c.incident_id === inc.id && String(c.email).toLowerCase() === me && c.can_edit);
}

export function validateIncident(f) {
  const errs = [];
  if (!f.occurred_at) errs.push('When did it happen?');
  if (!String(f.description || '').trim()) errs.push('Describe what happened.');
  if (!f.incident_type) errs.push('Pick a type.');
  return errs;
}

// Certification expiry: expired, due within `soonDays`, or fine. No date means it does not expire.
export function certState(expiresOn, today, soonDays = 30) {
  if (!expiresOn) return 'none';
  if (expiresOn < today) return 'expired';
  const d = (Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  return d <= soonDays ? 'soon' : 'ok';
}
export const CERT_STATE_TEXT = { expired: 'Expired', soon: 'Expires soon', ok: 'Current', none: 'No expiry' };

// Job notes that show as a banner on a card for that job on that day.
export function bannerNotes(notes, date) {
  const rank = { danger: 0, caution: 1, info: 2 };
  return (notes || [])
    .filter((n) => n.active !== false && n.show_banner)
    .filter((n) => (!n.starts_on || n.starts_on <= date) && (!n.ends_on || n.ends_on >= date))
    .sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3) || String(a.title).localeCompare(String(b.title)));
}

const num = (v) => (v === '' || v == null ? null : Number(v));

export function validateLocation(f) {
  const errs = [];
  if (!String(f.name || '').trim()) errs.push('Give the location a name.');
  if (f.kind === 'phase' && !String(f.phase_code || '').trim()) errs.push('A phase location needs a phase code.');
  const lat = num(f.latitude); const lng = num(f.longitude);
  if (lat != null && (Number.isNaN(lat) || lat < -90 || lat > 90)) errs.push('Latitude must be between -90 and 90.');
  if (lng != null && (Number.isNaN(lng) || lng < -180 || lng > 180)) errs.push('Longitude must be between -180 and 180.');
  if ((lat == null) !== (lng == null)) errs.push('Enter both latitude and longitude, or neither.');
  const b = num(f.begin_mp); const e = num(f.end_mp);
  if (b != null && e != null && e < b) errs.push('End milepoint is before the begin milepoint.');
  if (f.maps_url && !/^https?:\/\//i.test(String(f.maps_url).trim())) errs.push('The Maps link must start with http:// or https://.');
  return errs;
}

// A map link for a location: the saved link, else one built from the coordinates.
export function mapsLink(loc) {
  if (loc?.maps_url && /^https?:\/\//i.test(loc.maps_url)) return loc.maps_url;
  if (loc?.latitude != null && loc?.longitude != null) return `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`;
  return null;
}

// Location form -> row (numbers parsed, blanks to null).
export function locationRow(f, job) {
  const t = (v) => (String(v ?? '').trim() || null);
  return {
    job_number: job,
    kind: f.kind || 'job',
    phase_code: f.kind === 'phase' ? t(f.phase_code) : null,
    name: t(f.name),
    road_name: t(f.road_name),
    route_number: t(f.route_number),
    county: t(f.county),
    city: t(f.city),
    begin_mp: num(f.begin_mp),
    end_mp: num(f.end_mp),
    latitude: num(f.latitude),
    longitude: num(f.longitude),
    maps_url: t(f.maps_url),
    utility_notes: t(f.utility_notes),
  };
}

export const empName = (e) => (e ? `${e.last_name || ''}, ${e.first_name || ''}`.replace(/^, |, $/g, '').trim() || e.employee_no || '' : '');

// Safety meeting types. A meeting's topic is stored as "<Type> — <Subject>".
export const MEETING_TYPES = ['Allen Co Safety', 'MSHA 2022+', 'Toolbox Talk', 'Other'];
export const TOPIC_SEP = ' — ';

// "MSHA 2022+ — Lockout/Tagout" → { type: 'MSHA 2022+', subject: 'Lockout/Tagout' }.
// A topic with no separator (older meetings) has no type.
export function parseTopic(topic) {
  const t = String(topic || '');
  const i = t.indexOf(TOPIC_SEP);
  if (i < 0) return { type: '', subject: t };
  return { type: t.slice(0, i).trim(), subject: t.slice(i + TOPIC_SEP.length).trim() };
}
export const joinTopic = (type, subject) => [String(type || '').trim(), String(subject || '').trim()].filter(Boolean).join(TOPIC_SEP);

// The standard types plus any other type already used on a meeting.
export function meetingTypes(meetings = []) {
  const seen = new Set(MEETING_TYPES);
  const more = [];
  for (const m of meetings) {
    const { type } = parseTopic(m.topic);
    if (type && !seen.has(type)) { seen.add(type); more.push(type); }
  }
  return [...MEETING_TYPES, ...more.sort()];
}
