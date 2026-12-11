import { useEffect, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { empName } from '../../lib/cards.js';
import { useSession } from '../../lib/session.jsx';

const ANSWERS = [['yes', 'Yes'], ['no', 'No'], ['waived', 'Waived']];

/*
 * Free-form questions: signoff_question.answer_type 'free' (the old setting signoff_answer_types
 * only for a question with no answer_type). The employee's words go in card_signoff.answer_text;
 * answer is 'yes' once text is given (the column only takes yes / no / waived), or 'waived'.
 */
export const isFreeQuestion = (q, legacy) => {
  if (q?.answer_type === 'free' || q?.answer_type === 'yesno') return q.answer_type === 'free';
  return Boolean(q && legacy && typeof legacy === 'object' && legacy[q.id] === 'free');
};
export function freeAnswerRow(text) {
  const t = String(text ?? '').trim();
  return t ? { answer: 'yes', answer_text: t } : null;
}

export default function SignoffTab({ full, refs, editable, setErr }) {
  const { card, emps } = full;
  const { settings } = useSession() || {};
  const [types, setTypes] = useState({});
  const qs = refs.questions.map((q) => ({ ...q, ...(types[q.id] ? { answer_type: types[q.id] } : {}) }));
  const [ans, setAns] = useState(() => Object.fromEntries(full.signs.map((s) => [`${s.card_employee_id}|${s.question_id}`, s])));
  const free = (q) => isFreeQuestion(q, settings?.signoff_answer_types);

  // Answer types, when the questions were loaded without them.
  const qKey = refs.questions.map((q) => q.id).join();
  useEffect(() => {
    const need = refs.questions.filter((q) => !('answer_type' in q)).map((q) => q.id);
    if (!need.length || !db) return undefined;
    let live = true;
    Promise.resolve(db.from('signoff_question').select('id,answer_type').in('id', need))
      .then(({ data }) => { if (live && Array.isArray(data)) setTypes(Object.fromEntries(data.filter((r) => r.answer_type).map((r) => [r.id, r.answer_type]))); }, () => {});
    return () => { live = false; };
  }, [qKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // patch: { answer } or { answer, answer_text }.
  async function save(e, q, patch) {
    const k = `${e.id}|${q.id}`;
    const cur = ans[k];
    try {
      let row;
      if (cur) row = must(await db.from('card_signoff').update(patch).eq('id', cur.id).select().single());
      else row = must(await db.from('card_signoff').insert({ card_id: card.id, card_employee_id: e.id, question_id: q.id, ...patch }).select().single());
      setAns((a) => ({ ...a, [k]: row || { ...cur, ...patch } }));
      setErr('');
    } catch (err) { setErr(friendly(err)); }
  }
  const set = (e, q, answer) => save(e, q, free(q) ? { answer, answer_text: answer === 'waived' ? null : ans[`${e.id}|${q.id}`]?.answer_text ?? null } : { answer });
  async function saveText(e, q, text) {
    const k = `${e.id}|${q.id}`;
    const row = freeAnswerRow(text);
    if ((ans[k]?.answer_text || '') === (row?.answer_text || '')) return;
    if (row) await save(e, q, row);
    else if (ans[k]) await save(e, q, { answer: 'waived', answer_text: null });
  }

  async function allYes(e) {
    for (const q of qs) if (!free(q) && ans[`${e.id}|${q.id}`]?.answer !== 'yes') await set(e, q, 'yes');
  }

  if (!qs.length) return <section className="panel"><p className="muted">No sign-off questions are set up.</p></section>;
  if (!emps.length) return <section className="panel"><p className="muted">Add employees to the grid first.</p></section>;

  const missing = emps.reduce((n, e) => n + qs.filter((q) => !ans[`${e.id}|${q.id}`]).length, 0);

  // Submitted, approved and sent cards: the answers as plain text, no buttons, no warning.
  if (!editable) {
    const label = Object.fromEntries(ANSWERS);
    return (
      <section className="panel stack tc-sign-read">
        {emps.map((e) => (
          <div key={e.id} className="sign-card">
            <b>{empName(e.employee)}</b>
            {qs.map((q) => {
              const s = ans[`${e.id}|${q.id}`];
              const a = s?.answer;
              const text = free(q) && a !== 'waived' ? s?.answer_text : null;
              return (
                <div key={q.id} className="sign-q">
                  <span>{q.prompt}</span>
                  <span className={`tc-sign-answer a-${text ? 'text' : a || 'none'}`}>{text || label[a] || '—'}</span>
                </div>
              );
            })}
          </div>
        ))}
      </section>
    );
  }

  return (
    <section className="panel stack">
      <p className={missing ? 'warn small' : 'ok small'}>{missing ? `${missing} answer(s) still needed before submitting.` : 'All sign-offs answered.'}</p>
      {emps.map((e) => (
        <div key={e.id} className="sign-card">
          <div className="row-between">
            <b>{empName(e.employee)}</b>
            <button className="btn small ghost" onClick={() => allYes(e)}>All yes</button>
          </div>
          {qs.map((q) => {
            const s = ans[`${e.id}|${q.id}`];
            const a = s?.answer;
            if (free(q)) {
              return (
                <div key={q.id} className="sign-q sign-free">
                  <span>{q.prompt}</span>
                  <input
                    key={`${s?.id || 'n'}:${s?.answer_text ?? ''}`}
                    aria-label={`${q.prompt} answer for ${empName(e.employee)}`}
                    defaultValue={a === 'waived' ? '' : s?.answer_text || ''}
                    placeholder="Answer"
                    onBlur={(ev) => saveText(e, q, ev.target.value)}
                  />
                  <div className="seg">
                    <button className={a === 'waived' ? 'on a-waived' : ''} onClick={() => set(e, q, 'waived')}>Waived</button>
                  </div>
                </div>
              );
            }
            return (
              <div key={q.id} className="sign-q">
                <span>{q.prompt}</span>
                <div className="seg">
                  {ANSWERS.map(([v, label]) => (
                    <button key={v} className={a === v ? `on a-${v}` : ''} onClick={() => set(e, q, v)}>{label}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
