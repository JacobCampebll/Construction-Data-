import { useEffect, useState } from 'react';

/*
 * Read-only Allen data on the Field App (Crew Schedule, QC Tests, Fleet). load() returns
 * readSource's { rows, state, note }; rows are never made up. Reloads on deps and Field refresh.
 */
export function useAllenRead(load, deps) {
  const [res, setRes] = useState(null);
  useEffect(() => {
    let live = true;
    setRes(null);
    load().then((r) => live && setRes(r || { rows: [], state: 'empty', note: '' }),
      () => live && setRes({ rows: [], state: 'blocked', note: 'Could not read this data right now. Try again in a few minutes.' }));
    return () => { live = false; };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return res;
}

// Loading / access note / empty text, or the children when there are rows.
export function AllenBody({ res, empty, children }) {
  if (!res) return <p className="fa-muted">Loading…</p>;
  if (res.state === 'blocked') return <p className="fa-empty fa-allen-note" role="note">{res.note}</p>;
  if (res.state !== 'ok') return <p className="fa-empty" role="note">{empty}</p>;
  return children;
}
