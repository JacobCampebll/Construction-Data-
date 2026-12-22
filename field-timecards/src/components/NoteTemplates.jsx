import { useState } from 'react';
import { NOTE_TEMPLATES, insertTemplate, templateText } from '../lib/noteTemplates.js';

/*
 * One-tap note templates for a notes box. inputRef: the textarea; onInsert(next): takes the new
 * text (what was typed, a blank line, then the headings). The cursor goes to the first heading,
 * so leaving the box saves it the way typing does.
 *   insert(text, key, max): how to add it (default insertTemplate); null means no room.
 */
export default function NoteTemplates({ inputRef, onInsert, max, label = 'Note templates', insert = insertTemplate }) {
  const [msg, setMsg] = useState('');
  function add(key) {
    const el = inputRef.current;
    if (!el || el.disabled || el.readOnly) return;
    const next = insert(el.value, key, max);
    if (next === null) { setMsg('Not enough room left for this template. Nothing was changed.'); return; }
    setMsg('');
    onInsert(next);
    const block = templateText(key);
    const firstLine = block.split('\n').slice(0, 2).join('\n').length;
    const at = next.lastIndexOf(block) + firstLine;
    setTimeout(() => { if (inputRef.current) { inputRef.current.focus(); inputRef.current.setSelectionRange?.(at, at); } }, 0);
  }
  return (
    <div className="note-templates" role="group" aria-label={label}>
      <span className="note-templates-label">Templates</span>
      {NOTE_TEMPLATES.map((t) => (
        <button key={t.key} type="button" className="note-template-chip" onClick={() => add(t.key)}>{t.label}</button>
      ))}
      {msg && <span className="note-templates-msg" role="status">{msg}</span>}
    </div>
  );
}
