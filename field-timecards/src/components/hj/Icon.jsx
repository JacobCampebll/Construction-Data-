// Small stroke icon set used by the shell and shared components.
const P = {
  dashboard: <><rect x="3" y="3" width="7" height="9" /><rect x="14" y="3" width="7" height="5" /><rect x="14" y="12" width="7" height="9" /><rect x="3" y="16" width="7" height="5" /></>,
  controls: <><rect x="5" y="4" width="14" height="17" /><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3" /></>,
  digest: <><path d="M4 4h13v16H6a2 2 0 0 1-2-2z" /><path d="M17 8h3v10a2 2 0 0 1-2 2M7 8h7M7 12h7M7 16h4" /></>,
  timecard: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  quantities: <><path d="M3 21h18M6 17V9M11 17V5M16 17v-6M21 17v-3" /></>,
  tools: <><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" /></>,
  reports: <><path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4M9 17v-3M12 17v-6M15 17v-4" /></>,
  setup: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  right: <path d="M9 6l6 6-6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  up: <path d="M6 15l6-6 6 6" />,
  collapse: <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />,
  expand: <path d="M13 17l5-5-5-5M6 17l5-5-5-5" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" /></>,
  funnel: <path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  cloud: <><path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18" /><path d="M12 12v8M9 15l3-3 3 3" /></>,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></>,
  print: <><path d="M7 8V3h10v5" /><rect x="3" y="8" width="18" height="9" /><path d="M7 14h10v7H7z" /></>,
  star: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  columns: <><rect x="3" y="4" width="18" height="16" /><path d="M9 4v16M15 4v16" /></>,
  excel: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 11l5 6M14 11l-5 6" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  jobs: <><rect x="3" y="7" width="18" height="13" /><path d="M8 7V4h8v3M3 13h18" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a7 7 0 0 1 4 6.5" /></>,
  code: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />,
  status: <><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></>,
  options: <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />,
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  signout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
  refresh: <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />,
  equipment: <><path d="M3 17h13l-2-6H6z" /><circle cx="7" cy="18" r="2" /><circle cx="14" cy="18" r="2" /><path d="M16 13l4-6 1 1" /></>,
  file: <><path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4" /></>,
  plane: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  dollar: <path d="M12 3v18M16.5 7.5C16 6 14.3 5 12 5c-2.8 0-4.5 1.4-4.5 3.3 0 4.4 9 2.6 9 7.2 0 1.9-1.9 3.5-4.5 3.5-2.5 0-4.3-1.1-4.8-2.8" />,
  circle: <circle cx="12" cy="12" r="8" />,
  x: <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>,
  pin: <path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7" />,
  unpin: <><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7" /><path d="M3 3l18 18" /></>,
  more: <path d="M6 9l6 6 6-6" />,
  chart: <><path d="M3 21h18M5 17l4-6 4 3 6-8" /></>,
  phone: <path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z" />,
  copy: <><rect x="8" y="8" width="13" height="13" /><path d="M16 8V3H3v13h5" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" />,
  back: <path d="M15 6l-6 6 6 6" />,
  cone: <><path d="M10 3h4l5 16H5z" /><path d="M8.2 10h7.6M7 14.5h10M3 21h18" /></>,
  left: <path d="M15 6l-6 6 6 6" />,
  briefcase: <><rect x="3" y="7" width="18" height="13" rx="1" /><path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 12h18M11 12v2h2v-2" /></>,
  newspaper: <><path d="M4 5h13v14a1 1 0 0 0 1 1H6a2 2 0 0 1-2-2z" /><path d="M17 9h3v10a1 1 0 0 1-2 0M7 8h7v4H7zM7 15h7" /></>,
  calculator: <><rect x="5" y="3" width="14" height="18" rx="1" /><path d="M8 7h8v3H8zM8.5 14h.01M12 14h.01M15.5 14h.01M8.5 17.5h.01M12 17.5h.01M15.5 17.5h.01" /></>,
  wrench: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  pencil: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  ban: <><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></>,
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  sigma: <path d="M18 5H6l6 7-6 7h12" />,
  play: <path d="M7 4l12 8-12 8z" />,
  keyboard: <><rect x="2" y="6" width="20" height="12" rx="1" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>,
  photo: <><rect x="3" y="5" width="18" height="14" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-8 8" /></>,
  // Pencil on a square: HeavyJob's "Create a New Time Card" art.
  editdoc: <><path d="M20 13v7H4V4h7" /><path d="M10 14h3l8-8-3-3-8 8z" /><path d="M16 5l3 3" /></>,
  pluscircle: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  checkcircle: <><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></>,
  checkcirclefill: <><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M8 12.5l3 3 5-6" stroke="#fff" /></>,
  ring: <circle cx="12" cy="12" r="9" />,
  // Three people: HeavyJob's foreman avatar.
  people: <><circle cx="12" cy="8" r="3" /><path d="M6.5 20a5.5 5.5 0 0 1 11 0" /><circle cx="5" cy="10" r="2.2" /><path d="M1.5 18.5a4 4 0 0 1 4.5-3.9" /><circle cx="19" cy="10" r="2.2" /><path d="M22.5 18.5a4 4 0 0 0-4.5-3.9" /></>,
  mobile: <><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="1.5" /><path d="M3.5 6.5 12 13l8.5-6.5" /></>,
  // Safety module menu and pages.
  gauge: <><path d="M3.5 17a9 9 0 1 1 17 0" /><path d="M12 13l4-5" /><circle cx="12" cy="14" r="1.6" /><path d="M6 17h12" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  clipboard: <><rect x="5" y="4" width="14" height="18" rx="1" /><path d="M9 4V2.5h6V4M8.5 11l2 2 4-4M8.5 17h7" /></>,
  scan: <><path d="M6 3h9l4 4v6" /><path d="M6 3v18h6" /><circle cx="16" cy="17" r="3" /><path d="M18.2 19.2L21 22" /></>,
  paperclip: <path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1L13 4.3a3.4 3.4 0 0 1 4.8 4.8L9.6 17.3a1.7 1.7 0 0 1-2.4-2.4L15 7.2" />,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  alert: <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" /></>,
  qr: <><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></>,
  minus: <path d="M5 12h14" />,
  book: <><path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z" /><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3M8 7h8" /></>,
  camera: <><path d="M3 8h4l2-3h6l2 3h4v12H3z" /><circle cx="12" cy="13.5" r="3.5" /></>,
  tag: <><path d="M3 12V3h9l9 9-9 9z" /><circle cx="7.5" cy="7.5" r="1.4" /></>,
  thumbup: <path d="M7 11v9H3v-9zM7 11l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2.3l-1.2 6.5A2 2 0 0 1 17.8 20H7" />,
  thumbdown: <path d="M7 13V4H3v9zM7 13l4 8a2 2 0 0 0 2-2v-4h6a2 2 0 0 0 2-2.3l-1.2-6.5A2 2 0 0 0 17.8 4H7" />,
  cloudq: <><path d="M7 19a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 19z" /><path d="M10.4 12.6a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.8.6-.8 1.1M12 17.2v.01" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></>,
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
  partsun: <><path d="M8 3v1.5M3.5 8H2M4.3 4.3l1 1M12.7 4.3l-1 1" /><path d="M5.4 10.5a3.5 3.5 0 0 1 6.2-3.1" /><path d="M8 20a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.5 1.4A3.3 3.3 0 0 1 17.5 20z" /></>,
  partmoon: <><path d="M10.5 6.5A4 4 0 0 1 4 10a4.5 4.5 0 0 0 6.5-3.5z" /><path d="M8 20a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.5 1.4A3.3 3.3 0 0 1 17.5 20z" /></>,
  overcast: <path d="M7 19a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 19z" />,
  fog: <><path d="M7 13a4.5 4.5 0 0 1 .4-6 6 6 0 0 1 10.4 2.5" /><path d="M3 15h18M5 18.5h14M8 22h8" /></>,
  rain: <><path d="M7 15a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 15z" /><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3" /></>,
  snow: <><path d="M7 15a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 15z" /><path d="M8 18.5v.01M12 20v.01M16 18.5v.01M10 22v.01M14 22v.01" strokeWidth="2.6" /></>,
  thunder: <><path d="M7 15a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 15z" /><path d="M12.5 13l-2.5 4.5h3.5L11 22" /></>,
  // Setup menu leaves (A3).
  sitemap: <><rect x="9" y="3" width="6" height="5" /><rect x="3" y="16" width="6" height="5" /><rect x="15" y="16" width="6" height="5" /><path d="M12 8v4M6 16v-4h12v4" /></>,
  medkit: <><rect x="3" y="7" width="18" height="13" rx="1" /><path d="M9 7V4h6v3M12 10.5v6M9 13.5h6" /></>,
  handshake: <><path d="M2 11l4-4 4 2 3-2 4 1 5 3" /><path d="M6 7v6l5 5a1.5 1.5 0 0 0 2-2M10 16l2 2a1.5 1.5 0 0 0 2-2l-1-1M13 15l1.5 1.5a1.5 1.5 0 0 0 2-2L13 11M18 9v5" /></>,
  power: <><path d="M12 3v8" /><path d="M6.3 6.3a8 8 0 1 0 11.4 0" /></>,
  mappin: <><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  move: <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></>,
  grip: <><path d="M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01" strokeWidth="3.2" /></>,
};

export default function Icon({ name, size = 14, className = '', title }) {
  const body = P[name];
  if (!body) return null;
  return (
    <svg
      className={`hj-icon ${className}`}
      width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      {body}
    </svg>
  );
}

export const ICON_NAMES = Object.keys(P);
