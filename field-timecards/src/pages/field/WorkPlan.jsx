import { useRef } from 'react';
import { useSession } from '../../lib/session.jsx';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { workPlanSections } from '../../lib/fieldApp.js';
import { useField } from '../../components/field/context.js';
import FieldTopBar from '../../components/field/FieldTopBar.jsx';
import FieldInfoHeader from '../../components/field/FieldInfoHeader.jsx';
import FieldFooter from '../../components/field/FieldFooter.jsx';
import CircleTile from '../../components/field/CircleTile.jsx';

export const FROM_FIELD_KEY = 'taccon.field.from';
// A Planning tile opens a desktop page; the header's Field App button then reads "Back to Field App".
export const markLeftField = () => { try { sessionStorage.setItem(FROM_FIELD_KEY, '1'); } catch { /* private mode */ } };

// Pull down more than 70 px at the top of a list to refresh (touch only, no library).
export function usePullToRefresh(onRefresh, threshold = 70) {
  const start = useRef(null);
  return {
    onTouchStart: (e) => { start.current = e.currentTarget.scrollTop <= 0 ? e.touches[0].clientY : null; },
    onTouchEnd: (e) => {
      if (start.current == null) return;
      const dy = (e.changedTouches[0]?.clientY ?? start.current) - start.current;
      start.current = null;
      if (dy > threshold) onRefresh();
    },
  };
}

/*
 * Work Plan (HeavyJob Field home): manager tools as solid circles (office, PM, superintendent),
 * then MORE FIELD TOOLS: Field Entry, Safety Reporting and Planning as ring circles.
 * The ☰ button shows the same tools as a grouped list.
 */
export default function WorkPlan() {
  const { isOffice } = useSession();
  const { caps } = useMyCapabilities();
  const f = useField();
  const sections = workPlanSections({ isOffice, caps });
  const pull = usePullToRefresh(() => f.refresh());
  const list = f.view === 'list';
  return (
    <div className="fa-page fa-workplan">
      <FieldTopBar />
      <FieldInfoHeader />
      <div className="fa-scroll" data-view={list ? 'list' : 'grid'} {...pull}>
        {sections.map((s) => (
          <section key={s.key} className={`fa-section fa-section-${s.key}`} aria-label={s.label ? s.label.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : 'Manager tools'}>
            {s.key === 'field' && <div className="fa-band">MORE FIELD TOOLS</div>}
            {s.label && <h2 className="fa-section-label">{s.label}</h2>}
            <div className={list ? 'fa-list' : `fa-grid fa-grid-${s.key}`}>
              {s.tiles.map(({ key, leaves, ...t }) => (
                <CircleTile key={key} {...t} variant={s.variant} view={list ? 'list' : 'grid'} onClick={leaves ? markLeftField : undefined} />
              ))}
            </div>
          </section>
        ))}
      </div>
      <FieldFooter />
    </div>
  );
}
