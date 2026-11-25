import { useMemo, useState } from 'react';
import type { JobCardMaterial } from '@puriflow/shared';
import type { JobPlan, JobPlanLine, SurveyCatalogueItem } from '../api/endpoints';
import { layoutSvg } from '../siteVision/render';

/** What a plan part's own name on the card does not say: the fittings its line names, and its note. (How many, and which
 *  pipe, are in its name already, as the office wrote it: "Install 2 each · 22 mm · Copper".) */
export function planLineWords(l: JobPlanLine): string {
  return [l.fittings, l.note].filter((x) => x && String(x).trim()).join(' · ');
}
/** The words under each plan part of the tick list, by the part's key ("plan:<line>"). */
export const planWordsByKey = (plan: JobPlan | null | undefined): Record<string, string> =>
  Object.fromEntries((plan?.lines ?? []).map((l) => [l.key, planLineWords(l)]));

/**
 * SiteVision Phase 4: the drawing the office approved, on the job card. Read-only; drawn on the phone by the same code
 * as the office's, from the copy kept with the job, so it is there with no signal. Layout, or the flow diagram.
 */
export function JobPlanDrawing({ plan }: { plan: JobPlan }) {
  const [mode, setMode] = useState<'layout' | 'schematic'>('layout');
  const svg = useMemo(() => {
    if (!plan.layout || !plan.layout.items?.length) return '';
    return layoutSvg(plan.layout, { mode, sheet: mode === 'schematic' || !plan.layout.background, text: 2.2, facts: { hardness: plan.hardness }, id: `plan-${mode}` })
      .replace(/ width="\d+" height="\d+"/, ' width="100%" style="display:block;height:auto"');
  }, [plan, mode]);
  if (!svg) return null;
  return (
    <div className="card stack--sm" data-testid="jobcard-plan-drawing">
      <div className="row row--between" style={{ alignItems: 'baseline' }}>
        <div className="kicker">Approved drawing · {plan.survey.ref}</div>
        <div className="row" style={{ gap: 6 }}>
          {(['layout', 'schematic'] as const).map((m) => (
            <button key={m} type="button" className={`btn ${mode === m ? '' : 'btn-ghost'}`} aria-pressed={mode === m} data-testid={`jobcard-plan-${m}`}
              style={{ width: 'auto', minHeight: 32, padding: '4px 10px', font: '600 12.5px Inter' }} onClick={() => setMode(m)}>
              {m === 'layout' ? 'Layout' : 'Flow'}
            </button>
          ))}
        </div>
      </div>
      <div style={{ overflowX: 'auto', borderRadius: 10, background: '#fff' }} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * "What changed": a part used beyond the plan, picked from the office's price book (names and codes, never a price), so
 * the office can take it off stock. Typed words still work for something the book does not hold.
 */
export function ExtraPartPicker({ items, onPick }: { items: SurveyCatalogueItem[]; onPick: (m: JobCardMaterial) => void }) {
  const [q, setQ] = useState('');
  const found = useMemo(() => {
    const w = words(q);
    if (!w.length) return [];
    return items.filter((it) => { const have = words(`${it.name} ${it.code ?? ''}`); return w.every((x) => have.some((y) => y.startsWith(x))); }).slice(0, 6);
  }, [q, items]);
  return (
    <div className="stack--sm" data-testid="jobcard-extra-picker">
      <input className="input" placeholder="Find a part in the price book" value={q} onChange={(e) => setQ(e.target.value)} data-testid="jobcard-extra-search" />
      {found.map((it) => (
        <button key={it.id} type="button" className="btn btn-ghost" data-testid="jobcard-extra-option" style={{ justifyContent: 'flex-start', textAlign: 'left', minHeight: 44 }}
          onClick={() => { onPick({ description: it.name, partModel: it.code ?? '', qty: 1, unit: it.unit ?? '', productId: it.id }); setQ(''); }}>
          <span style={{ flex: 1, minWidth: 0 }}>{it.name}</span>
          {it.code && <span className="muted-text" style={{ flexShrink: 0, marginLeft: 8 }}>{it.code}</span>}
        </button>
      ))}
    </div>
  );
}
