import Icon from '../hj/Icon.jsx';

/*
 * HeavyJob's ring gauge: a 116 px circle, 12 px stroke on a light track, the value arc in the
 * given tone (Allen colors only), the center left blank. Under it: icon, bold percent, caption.
 * value null shows "—" and an optional note (e.g. "Office only").
 */
export default function RingGauge({ value, label, icon, tone = 'primary', note = '', size = 116, stroke = 12 }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = value == null ? 0 : Math.max(0, Math.min(100, Number(value) || 0));
  const text = value == null ? '—' : `${Math.round(Number(value) || 0)}%`;
  return (
    <figure className={`fa-gauge fa-gauge-${tone}`} aria-label={`${text} ${label}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="fa-gauge-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        {pct > 0 && (
          <circle className="fa-gauge-arc" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none"
            strokeDasharray={`${(pct / 100) * c} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      <figcaption>
        {icon && <Icon name={icon} size={16} className="fa-gauge-icon" />}
        <b>{text}</b> <span>{label}</span>
        {note && <small className="fa-muted">{note}</small>}
      </figcaption>
    </figure>
  );
}
