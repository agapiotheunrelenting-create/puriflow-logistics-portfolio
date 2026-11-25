import type { Order, OrderItem } from '@puriflow/shared';

/**
 * The parts Puriflow Ops put on this job card — the lines that carry the
 * office's key for the part. A job raised here, or one from before the
 * key existed, has none, and the job card works exactly as it did.
 */
export function officeParts(order: Order | null): OrderItem[] {
  return (order?.items ?? []).filter((it) => !!it.ref);
}
/** SiteVision Phase 4: a line of the approved plan on the card ("plan:<line>"): answered Fitted or Not used. */
export const isPlanPart = (it: Pick<OrderItem, 'ref'>): boolean => String(it.ref ?? '').startsWith('plan:');

/** The words for the list, by the kind of job. */
export function partsWording(category: string | null) {
  return category === 'installation'
    ? {
        title: 'Parts to fit',
        hint: 'Tick each part you fitted. Only ticked parts count as installed at the office.',
        done: 'Fitted',
        notDone: 'Not fitted',
        none: 'No parts ticked — the office will see that nothing on this job card was fitted.'
      }
    : {
        title: 'Parts to replace',
        hint: 'Tick each part you replaced. Only ticked parts are marked as replaced at the office.',
        done: 'Replaced',
        notDone: 'Not replaced',
        none: 'No parts ticked — the office will see that nothing on this job card was replaced.'
      };
}

/**
 * The tick list. One large row per part, because this is tapped on a
 * phone in a plant room: the whole row is the target, and it says in
 * words what a tick means rather than relying on the box alone.
 *
 * Read-only once the card is closed — the answer has gone to the office.
 */
export function JobCardPartsChecklist({
  order,
  partsDone,
  onToggle,
  readOnly = false,
  isPlan = false,
  planWords
}: {
  order: Order;
  partsDone: string[];
  onToggle?: (itemId: string) => void;
  readOnly?: boolean;
  /** the approved plan's lines (Fitted / Not used), listed apart from the system's own parts */
  isPlan?: boolean;
  /** how many and which pipe, by the plan part's key (from the approved plan) */
  planWords?: Record<string, string>;
}) {
  const all = officeParts(order);
  if (all.length === 0) return null;
  const plan = all.filter(isPlanPart), own = all.filter((p) => !isPlanPart(p));
  if (plan.length && !isPlan) {
    /* The system's own parts, then the approved plan's lines: a plan part not used never holds the installation back. */
    return (<>
      {own.length > 0 && <JobCardPartsChecklist order={{ ...order, items: own }} partsDone={partsDone} onToggle={onToggle} readOnly={readOnly} />}
      <JobCardPartsChecklist order={{ ...order, items: plan }} partsDone={partsDone} onToggle={onToggle} readOnly={readOnly} isPlan planWords={planWords} />
    </>);
  }
  const parts = all;
  const words = isPlan ? { title: 'Plan', hint: '', done: 'Fitted', notDone: 'Not used', none: '' } : partsWording(order.category);
  const done = new Set(partsDone);
  const count = parts.filter((p) => done.has(p.id)).length;
  const detail = (p: OrderItem) => (isPlan && p.ref ? planWords?.[p.ref] ?? '' : '');

  return (
    <div className="card stack--sm" data-parts-checklist={isPlan ? 'plan' : ''}>
      <div className="row row--between" style={{ alignItems: 'baseline' }}>
        <div className="kicker">{words.title}</div>
        <span className={`chip ${count === parts.length ? 'chip--completed' : count ? 'chip--inprogress' : 'chip--pending'}`}>
          {count} of {parts.length} {words.done.toLowerCase()}
        </span>
      </div>
      {!readOnly && words.hint && <div className="muted-text">{words.hint}</div>}
      {parts.map((p) => {
        const on = done.has(p.id);
        if (readOnly) {
          return (
            <div key={p.id} className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 9, gap: 12 }}>
              <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)' }}>{p.productName}
                {detail(p) && <div className="muted-text" style={{ font: '400 12.5px Inter' }}>{detail(p)}</div>}
              </div>
              <span className={`chip ${on ? 'chip--completed' : 'chip--pending'}`}>{on ? words.done : words.notDone}</span>
            </div>
          );
        }
        return (
          <button
            key={p.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => onToggle?.(p.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 52,
              padding: '10px 12px', textAlign: 'left', cursor: 'pointer', borderRadius: 10,
              border: `1px solid ${on ? 'var(--pf-brand)' : 'var(--pf-border)'}`,
              background: on ? 'var(--pf-brand-tint, var(--pf-inset))' : 'var(--pf-surface)',
              font: '500 15px/1.35 Inter', color: 'var(--pf-ink)'
            }}
          >
            <span
              aria-hidden="true"
              style={{
                flexShrink: 0, width: 26, height: 26, borderRadius: 6, display: 'grid', placeItems: 'center',
                border: `2px solid ${on ? 'var(--pf-navy)' : 'var(--pf-border-strong)'}`,
                background: on ? 'var(--pf-navy)' : 'transparent', color: 'var(--pf-on-navy)', font: '700 16px Inter'
              }}
            >
              {on ? '✓' : ''}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>{p.productName}
              {detail(p) && <span data-plan-words="" style={{ display: 'block', font: '400 12.5px Inter', color: 'var(--pf-muted)' }}>{detail(p)}</span>}
            </span>
            <span style={{ font: '600 12px Inter', color: on ? 'var(--pf-brand)' : 'var(--pf-muted)', flexShrink: 0 }}>
              {on ? words.done : words.notDone}
            </span>
          </button>
        );
      })}
      {!readOnly && count === 0 && words.none && <div className="muted-text">{words.none}</div>}
    </div>
  );
}
