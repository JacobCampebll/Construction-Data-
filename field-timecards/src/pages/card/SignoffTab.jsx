import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { empName } from '../../lib/cards.js';

const ANSWERS = [['yes', 'Yes'], ['no', 'No'], ['waived', 'Waived']];

export default function SignoffTab({ full, refs, editable, setErr }) {
  const { card, emps } = full;
  const qs = refs.questions;
  const [ans, setAns] = useState(() => Object.fromEntries(full.signs.map((s) => [`${s.card_employee_id}|${s.question_id}`, s])));

  async function set(e, q, answer) {
    const k = `${e.id}|${q.id}`;
    const cur = ans[k];
    try {
      let row;
      if (cur) row = must(await db.from('card_signoff').update({ answer }).eq('id', cur.id).select().single());
      else row = must(await db.from('card_signoff').insert({ card_id: card.id, card_employee_id: e.id, question_id: q.id, answer }).select().single());
      setAns((a) => ({ ...a, [k]: row }));
      setErr('');
    } catch (err) { setErr(friendly(err)); }
  }

  async function allYes(e) {
    for (const q of qs) if (ans[`${e.id}|${q.id}`]?.answer !== 'yes') await set(e, q, 'yes');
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
              const a = ans[`${e.id}|${q.id}`]?.answer;
              return (
                <div key={q.id} className="sign-q">
                  <span>{q.prompt}</span>
                  <span className={`tc-sign-answer a-${a || 'none'}`}>{label[a] || '—'}</span>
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
            const a = ans[`${e.id}|${q.id}`]?.answer;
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
