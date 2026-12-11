import Icon from './Icon.jsx';

/*
 * Rate page save footer (HeavyJob 31, 32): Cancel / Copy / Import outlined at the left;
 * at the right "Apply rate changes starting from [date]" and a Save that stays disabled
 * until something changed and a start date is picked. dateLabel changes the words
 * (Workers' Comp: "These rates are effective").
 */
export const canSaveRates = (dirty, date) => Boolean(dirty && date);

export default function RateSaveBar({
  dirty = false, date = '', onDate, onSave, onCancel, onCopy, onImport, saving = false,
  dateLabel = 'Apply rate changes starting from', needDate = true, importLabel = 'Import', note,
}) {
  const ok = needDate ? canSaveRates(dirty, date) : Boolean(dirty);
  return (
    <div className="hj-save-bar">
      <div className="hj-save-bar-left">
        {onCancel && <button type="button" className="btn hj-btn outline" onClick={onCancel}><Icon name="close" size={12} />Cancel</button>}
        {onCopy && <button type="button" className="btn hj-btn outline" onClick={onCopy}><Icon name="copy" size={12} />Copy</button>}
        {onImport && <button type="button" className="btn hj-btn outline" onClick={onImport}><Icon name="cloud" size={12} />{importLabel}</button>}
        {note}
      </div>
      <div className="hj-save-bar-right">
        {onDate && (
          <label className="hj-save-date">{dateLabel}
            <input type="date" aria-label={dateLabel} value={date || ''} onChange={(e) => onDate(e.target.value)} />
          </label>
        )}
        <button type="button" className="btn hj-btn primary hj-save-btn" disabled={!ok || saving} onClick={onSave}>
          <Icon name="check" size={12} />{saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}
