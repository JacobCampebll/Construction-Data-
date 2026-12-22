// Curated outside references for the field (Safety, Field Links and the Field App).
// Every address is the agency's or vendor's own page. Allen's own fueling portal has no public
// address, so it stays an admin setting (Field Links: comdata) and shows only once it is set.
import { safeUrl } from './integrations.js';

export const REFERENCE_SECTIONS = [
  {
    key: 'road', title: 'Road work standards', links: [
      { key: 'kytc_drawings', name: 'KYTC Standard Drawings', note: 'Kentucky Transportation Cabinet standard drawings.', url: 'https://transportation.ky.gov/Highway-Design/Pages/Standard-Drawings.aspx' },
      { key: 'mutcd', name: 'MUTCD / Traffic Control', note: 'Signs, markings and work zone traffic control (FHWA).', url: 'https://mutcd.fhwa.dot.gov/' },
    ],
  },
  {
    key: 'safety', title: 'Safety regulations', links: [
      { key: 'osha_1926', name: 'OSHA 1926 Construction Regulations', note: 'Construction safety and health standards, by subpart.', url: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1926' },
      { key: 'msha', name: 'MSHA Part 46 / Part 48 Training & Safety Regulations', note: 'Mine and quarry training and safety standards.', url: 'https://www.msha.gov/regulations/standards-regulations' },
    ],
  },
  {
    key: 'cards', title: 'Fuel cards and expenses', links: [
      { key: 'expensetrack', name: 'Comdata ExpenseTrack', note: 'Sign in to code and submit card expenses.', url: 'https://www.expensetrack.com/' },
    ],
  },
];

// The sections, plus Allen's fueling portal when an admin has set its address.
export function referenceSections(fieldLinks = null) {
  const fuel = safeUrl(fieldLinks?.comdata);
  if (!fuel) return REFERENCE_SECTIONS;
  return REFERENCE_SECTIONS.map((s) => (s.key === 'cards'
    ? { ...s, links: [...s.links, { key: 'comdata', name: 'Comdata Fueling', note: "Allen's Comdata fueling portal.", url: fuel }] } : s));
}
