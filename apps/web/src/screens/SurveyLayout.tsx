import { useMemo, useRef, useState } from 'react';
import {
  COVER_WORDS, hasOwnCover, shelterOf, sheltersOf, tidyCovers, withCover,
  KIND_WORDS, LAYOUT_KINDS, LAYOUT_MAX, PIPE_SIZES as SIZES, PIPE_TYPES as TYPES, TYPICAL_SETUPS, VESSEL_MEDIA, freeSpot, layoutGeometry, layoutSvg, partName, pipeSizesFor, specsFor, withCompanions, withPart,
  type Layout, type LayoutItem, type LayoutKind, type Pipe
} from '../siteVision/render';
import { NumberBox } from '../components/NumberBox';

/**
 * SiteVision Phase 2 (the owner's answers of 11 November: the layout): the site drawn on the phone — the parts placed
 * (tank, FRP vessel, BB20 housing, cartridge housing, UV, pump, RO, valve, non-return valve, gauge, bypass, drain, inlet,
 * outlet, a label), each with its model where its size is published, joined by pipes with their size, type and length
 * (measured or estimated), over a photo when one is chosen. A vessel says what it holds, and what goes with it is put
 * beside it and joined (the owner, 12 November: a softener its brine tank and salt, DMI-65 its dosing pump and tank, an
 * RO plant its dosing set and reject line), by the renderer's own rule. What is not on the lists is still drawn: Other
 * equipment under its own name, a size typed for a part with no model listed, a media typed for a vessel. As placed, or as the water runs (Schematic). Drawn by the one
 * renderer the office uses: the sizes, the materials, the typical setups and where a tap lands all come from it. Every
 * change is kept on the phone at once; Undo and Redo; two fingers zoom and move the sheet. "Parts and pipes" edits the
 * same drawing as a list.
 */
export const PIPE_SIZES: string[] = [...SIZES];
export const PIPE_TYPES: string[] = [...TYPES];
const W = 1000, H = 700;
const newId = () => crypto.randomUUID().slice(0, 8);
export const emptyLayout = (): Layout => ({ background: null, items: [], pipes: [] });
/** As many as the office keeps (Ops' notebook schema; the drawing's own limit, which what is attached to a part keeps to as well). */
export const MAX_ITEMS = LAYOUT_MAX.items, MAX_PIPES = LAYOUT_MAX.pipes;
const nameOf = partName;
/** A part added: an RO plant comes with what goes with it. */
const added = (layout: Layout, item: LayoutItem): Layout => { const next = { ...layout, items: [...(layout.items ?? []), item] }; return item.kind === 'roplant' ? withCompanions(next, item.id).layout : next; };
/** A part's kind changed: its model and media are the old kind's, so they go; a label is a note, so its pipes go. */
const ofKind = (layout: Layout, it: LayoutItem, k: LayoutKind): Layout => withPart({ ...layout, pipes: k === 'label' ? (layout.pipes ?? []).filter((p) => p.from !== it.id && p.to !== it.id) : layout.pipes ?? [] }, { ...it, kind: k, spec: null, media: null, size: null });

function PipeFields({ p, set, remove, items }: { p: Pipe; set: (p: Pipe) => void; remove: () => void; items: LayoutItem[] }) {
  return (
    <div className="stack--sm" data-testid="sv-pipe" data-pipe={p.id}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {/* A pipe joins two different parts (never a label): each list leaves out the other end. */}
        <select className="input" aria-label="From" value={p.from} data-testid="sv-pipe-from" onChange={(e) => set({ ...p, from: e.target.value })}>
          {items.filter((it) => it.kind !== 'label' && it.id !== p.to).map((it) => <option key={it.id} value={it.id}>{nameOf(it)}</option>)}
        </select>
        <select className="input" aria-label="To" value={p.to} data-testid="sv-pipe-to" onChange={(e) => set({ ...p, to: e.target.value })}>
          {items.filter((it) => it.kind !== 'label' && it.id !== p.from).map((it) => <option key={it.id} value={it.id}>{nameOf(it)}</option>)}
        </select>
        <select className="input" aria-label="Pipe size" value={p.size ?? ''} data-testid="sv-pipe-size" onChange={(e) => set({ ...p, size: e.target.value || null })}>
          <option value="">Size</option>{[...pipeSizesFor(p.type), ...(p.size && !PIPE_SIZES.includes(p.size) ? [p.size] : [])].map((x) => <option key={x}>{x}</option>)}
        </select>
        <select className="input" aria-label="Pipe type" value={p.type ?? ''} data-testid="sv-pipe-type" onChange={(e) => set({ ...p, type: e.target.value || null })}>
          <option value="">Type</option>{[...PIPE_TYPES, ...(p.type && !PIPE_TYPES.includes(p.type) ? [p.type] : [])].map((x) => <option key={x}>{x}</option>)}
        </select>
      </div>
      <span className="kicker">Length (mm)</span>
      <NumberBox value={p.mm} label="Pipe length in mm" disabled={false} testid="sv-pipe-mm" onChange={(v) => set({ ...p, mm: v, how: v == null ? null : p.how ?? 'measured' })} />
      {p.mm != null && (
        <div className="seg seg--full" role="group" aria-label="How the length was taken">
          {(['measured', 'estimated'] as const).map((h) => (
            <button key={h} className={`seg-btn ${p.how === h ? 'active' : ''}`} aria-pressed={p.how === h} data-how={h} onClick={() => set({ ...p, how: h })}>{h === 'measured' ? 'Measured' : 'Estimated'}</button>
          ))}
        </div>
      )}
      {/* Site works: a pipe laid in a trench (how deep), and the walls it passes through. */}
      <label style={CHECK}><input type="checkbox" checked={p.buried === true} data-testid="sv-pipe-buried" onChange={(e) => set({ ...p, buried: e.target.checked ? true : null, depth: e.target.checked ? p.depth ?? null : null })} /> Buried</label>
      {p.buried === true && <><span className="kicker">Depth (mm)</span><NumberBox value={p.depth ?? null} label="Trench depth in mm" disabled={false} testid="sv-pipe-depth" onChange={(v) => set({ ...p, depth: v == null ? null : Math.min(5000, Math.max(0, v)) })} /></>}
      <select className="input" aria-label="Walls it passes through" value={String(p.walls ?? 0)} data-testid="sv-pipe-walls" onChange={(e) => set({ ...p, walls: Number(e.target.value) || null })}>
        {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n === 0 ? 'Through no wall' : `Through ${n} wall${n === 1 ? '' : 's'}`}</option>)}
      </select>
      <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} data-testid="sv-pipe-remove" onClick={remove}>Remove the pipe</button>
    </div>
  );
}
const CHECK = { display: 'flex', alignItems: 'center', gap: 8, gridColumn: '1 / -1', font: '500 14px/1.3 Inter', minHeight: 36 } as const;

/** Where a part stands and what protects it: outdoors, under which roof or enclosure (its size, if measured), and for a
 *  vessel its own cover and its valve's weather cover. The drawing asks about a part outdoors under nothing. */
function ProtectFields({ layout, it, set, disabled }: { layout: Layout; it: LayoutItem; set: (l: Layout) => void; disabled?: boolean }) {
  if (['label', 'inlet', 'outlet', 'drain'].includes(it.kind)) return null;
  const shelter = shelterOf(layout, it.id);
  return (
    <>
      <label style={CHECK}><input type="checkbox" checked={it.out === true} disabled={disabled} data-testid="sv-item-out"
        onChange={(e) => set({ ...layout, items: layout.items.map((x) => (x.id === it.id ? { ...x, out: e.target.checked ? true : null } : x)) })} /> Outdoors</label>
      <select className="input" aria-label="Roof or enclosure" value={shelter?.id ?? ''} disabled={disabled} data-testid="sv-item-shelter" style={{ gridColumn: '1 / -1' }}
        onChange={(e) => set(withCover(layout, it.id, { under: e.target.value || null }))}>
        <option value="">No roof or enclosure</option>
        {sheltersOf(layout).map((c) => <option key={c.id} value={c.id}>{c.words}</option>)}
        <option value="new-roof">New roof or shade</option>
        <option value="new-box">New enclosure</option>
      </select>
      {shelter && <input className="input" aria-label="Its size, if measured" placeholder="Its size, if measured" maxLength={40} value={shelter.size ?? ''} disabled={disabled} data-testid="sv-cover-size"
        style={{ gridColumn: '1 / -1' }} onChange={(e) => set(withCover(layout, it.id, { size: e.target.value || null }))} />}
      {it.kind === 'frp' && (['jacket', 'valve'] as const).map((k) => (
        <label key={k} style={CHECK}><input type="checkbox" checked={hasOwnCover(layout, it.id, k)} disabled={disabled} data-testid={`sv-item-${k}`}
          onChange={(e) => set(withCover(layout, it.id, { own: k, on: e.target.checked }))} /> {COVER_WORDS[k]}</label>
      ))}
    </>
  );
}

/** A part's model, where its maker publishes its size (the drawing then draws it to that size and writes it under it). */
function ModelSelect({ it, set, label, disabled, wide }: { it: LayoutItem; set: (it: LayoutItem) => void; label: string; disabled?: boolean; wide?: boolean }) {
  return (
    <select className="input" aria-label={label} value={it.spec ?? ''} disabled={disabled} data-testid="sv-item-spec" style={wide ? { gridColumn: '1 / -1' } : undefined}
      onChange={(e) => set({ ...it, spec: e.target.value || null })}>
      <option value="">Model</option>
      {/* A plant is listed under the price book's own name for it (two lines of one output are two choices). */}
      {specsFor(it.kind).map((s) => <option key={s.key} value={s.key}>{s.list ?? `${s.words}${s.size ? ` · ${s.size}` : ''}`}</option>)}
    </select>
  );
}
/** What a vessel holds. Choosing it puts what goes with it beside the vessel (the caller's `set` does, by withPart).
 *  "Something else" opens a box for a media that is not on the list, kept in the technician's own words. */
function MediaSelect({ it, set, label, disabled }: { it: LayoutItem; set: (it: LayoutItem) => void; label: string; disabled?: boolean }) {
  const listed = VESSEL_MEDIA.some((m) => m.key === it.media), typed = !!it.media && !listed;
  const [other, setOther] = useState(typed);
  return (<>
    <select className="input" aria-label={label} value={listed ? it.media! : other || typed ? OTHER : ''} disabled={disabled} data-testid="sv-item-media" style={{ gridColumn: '1 / -1' }}
      onChange={(e) => { const v = e.target.value; setOther(v === OTHER); set({ ...it, media: v === OTHER ? (typed ? it.media : null) : v || null }); }}>
      <option value="">What it holds</option>
      {VESSEL_MEDIA.map((m) => <option key={m.key} value={m.key}>{m.words}</option>)}
      <option value={OTHER}>Something else</option>
    </select>
    {(other || typed) && !listed && <input className="input" aria-label={`${label}: typed`} placeholder="What it holds" maxLength={40} value={typed ? it.media! : ''} disabled={disabled}
      data-testid="sv-item-media-typed" style={{ gridColumn: '1 / -1' }} onChange={(e) => set({ ...it, media: e.target.value || null })} />}
  </>);
}
const OTHER = '\u0000other';
/** A part's size in the technician's own words, for one with no model on the list ("32 × 72 in"). */
function SizeBox({ it, set, label, disabled }: { it: LayoutItem; set: (it: LayoutItem) => void; label: string; disabled?: boolean }) {
  if (it.kind === 'label' || it.spec) return null;
  return <input className="input" aria-label={label} placeholder="Size, if not on the list" maxLength={40} value={it.size ?? ''} disabled={disabled} data-testid="sv-item-size"
    style={{ gridColumn: '1 / -1' }} onChange={(e) => set({ ...it, size: e.target.value || null })} />;
}

/** "Parts and pipes": the same drawing as a list, for anyone who would rather not draw. */
export function SurveyPartsPipes({ layout, set, readOnly }: { layout: Layout; set: (l: Layout) => void; readOnly: boolean }) {
  const [kind, setKind] = useState<LayoutKind>('bb20');
  const items = layout.items ?? [], pipes = layout.pipes ?? [];
  const setItem = (it: LayoutItem) => set(withPart({ ...layout, items, pipes }, it));
  return (
    <div className="stack--sm" data-testid="sv-parts-pipes">
      {items.map((it, i) => (
        <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'center' }} data-testid="sv-layout-row" data-item={it.id}>
          <select className="input" aria-label={`Part ${i + 1}: kind`} value={it.kind} disabled={readOnly} onChange={(e) => {
            set(ofKind({ ...layout, items, pipes }, it, e.target.value as LayoutKind));
          }}>
            {LAYOUT_KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
          </select>
          <input className="input" aria-label={`Part ${i + 1}: name`} placeholder={nameOf({ ...it, label: null })} maxLength={60} value={it.label ?? ''} disabled={readOnly}
            onChange={(e) => setItem({ ...it, label: e.target.value || null })} />
          {!readOnly && <button className="btn btn-ghost" aria-label={`Remove part ${i + 1}`} onClick={() => set(tidyCovers({ ...layout, items: items.filter((x) => x.id !== it.id), pipes: pipes.filter((p) => p.from !== it.id && p.to !== it.id) }))}>Remove</button>}
          {specsFor(it.kind).length > 0 && <ModelSelect it={it} label={`Part ${i + 1}: model`} disabled={readOnly} set={setItem} wide />}
          <SizeBox it={it} label={`Part ${i + 1}: size`} disabled={readOnly} set={setItem} />
          {it.kind === 'frp' && <MediaSelect it={it} label={`Part ${i + 1}: what it holds`} disabled={readOnly} set={setItem} />}
          <ProtectFields layout={{ ...layout, items, pipes }} it={it} set={set} disabled={readOnly} />
        </div>
      ))}
      {!readOnly && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
          <select className="input" aria-label="Kind of part to add" value={kind} data-testid="sv-add-part-kind" onChange={(e) => setKind(e.target.value as LayoutKind)}>
            {LAYOUT_KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
          </select>
          <button className="btn btn-outline-action" data-testid="sv-add-part" disabled={items.length >= MAX_ITEMS} onClick={() => set(added({ ...layout, items, pipes }, { id: newId(), kind, ...freeSpot(items) }))}>Add a part</button>
        </div>
      )}
      {pipes.map((p, i) => (
        <div key={p.id} className="card stack--sm"><span className="kicker">Pipe {i + 1}</span>
          {readOnly ? <span>{nameOf(items.find((x) => x.id === p.from))} → {nameOf(items.find((x) => x.id === p.to))}</span>
            : <PipeFields p={p} items={items} set={(np) => set({ ...layout, pipes: pipes.map((x) => (x.id === p.id ? np : x)) })} remove={() => set({ ...layout, pipes: pipes.filter((x) => x.id !== p.id) })} />}
        </div>
      ))}
      {!readOnly && items.filter((x) => x.kind !== 'label').length >= 2 && (
        <button className="btn btn-outline-action" data-testid="sv-add-pipe" disabled={pipes.length >= MAX_PIPES}
          onClick={() => { const ends = items.filter((x) => x.kind !== 'label'); set({ ...layout, pipes: [...pipes, { id: newId(), from: ends[0]!.id, to: ends[1]!.id }] }); }}>Add a pipe</button>
      )}
    </div>
  );
}

export function SurveyLayout({ layout: start, photos, photoSrc, readOnly, hardness, onChange, onClose }: {
  layout: Layout; photos: { id: string; caption?: string }[]; photoSrc: (id: string) => string | null; readOnly: boolean;
  /** the notebook's hardness reading (mg/L), which the drawing's checks read */
  hardness?: number | null;
  onChange: (l: Layout) => void; onClose: () => void;
}) {
  /* The whole layout as it was kept, its roofs, enclosures and covers with it: the editor opened again never drops them. */
  const [layout, setLayout] = useState<Layout>({ ...start, background: start.background ?? null, items: start.items ?? [], pipes: start.pipes ?? [] });
  const [past, setPast] = useState<Layout[]>([]);
  const [future, setFuture] = useState<Layout[]>([]);
  const [mode, setMode] = useState<'move' | 'add' | 'pipe'>('move');
  const [kind, setKind] = useState<LayoutKind>('bb20');
  const [from, setFrom] = useState<string | null>(null);
  const [sel, setSel] = useState<{ t: 'item' | 'pipe'; id: string } | null>(null);
  const [view, setView] = useState<'layout' | 'schematic'>('layout');
  const [zoom, setZoom] = useState({ s: 1, tx: 0, ty: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ id: string | null; pid: number; sx: number; sy: number; lx: number; ly: number; moved: boolean; before: Layout; now: Layout } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number; z: typeof zoom } | null>(null);

  const commit = (next: Layout, from0: Layout = layout) => { setPast((p) => [...p.slice(-49), from0]); setFuture([]); setLayout(next); onChange(next); };
  const undo = () => { if (!past.length) return; const prev = past[past.length - 1]!; setFuture((f) => [layout, ...f]); setPast((p) => p.slice(0, -1)); setLayout(prev); setSel(null); onChange(prev); };
  const redo = () => { if (!future.length) return; const next = future[0]!; setPast((p) => [...p, layout]); setFuture((f) => f.slice(1)); setLayout(next); setSel(null); onChange(next); };

  /* A phone's narrow screen reads the words larger (the drawing is the office's). */
  const svg = useMemo(() => layoutSvg(layout, { mode: view, sheet: !(view === 'layout' && layout.background), text: 2.2, facts: { hardness }, id: 'edit' }), [layout, view, hardness]);
  const total = Number(/viewBox="0 0 \d+ (\d+)"/.exec(svg)?.[1] ?? H);
  /* Where each part and each pipe's run is on the sheet, from the renderer: a tap lands on what is drawn. */
  const geo = useMemo(() => layoutGeometry(layout, { mode: view, text: 2.2 }), [layout, view]);
  const bg = view === 'layout' && layout.background ? photoSrc(layout.background) : null;
  const editable = !readOnly && view === 'layout';

  /* Where a finger is, in the drawing's own units: from the pad's box on the screen (true under the zoom too). */
  const at = (cx: number, cy: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return { x: ((cx - r.left) / r.width) * W, y: ((cy - r.top) / r.height) * total };
  };
  /* A part or a pipe's number is found within about a fingertip (22 px on the screen, whatever the zoom). */
  const reach = () => { const r = svgRef.current?.getBoundingClientRect(); return r && r.width ? (22 * W) / r.width : 34; };
  /* A part: within its own outline, grown by half a fingertip (a valve is small); the nearest when two are under the finger. */
  const hitItem = (x: number, y: number) => {
    const r = Math.max(14, reach() / 2);
    return layout.items.flatMap((it) => { const b = geo.boxes.get(it.id); return b && Math.abs(x - b.x) <= b.w / 2 + r && Math.abs(y - b.y) <= b.h / 2 + r ? [{ it, d: Math.hypot(x - b.x, y - b.y) }] : []; })
      .sort((a, b) => a.d - b.d)[0]?.it ?? null;
  };
  /* A pipe: its number, or anywhere along its run. */
  const hitPipe = (x: number, y: number) => {
    const r = Math.max(20, reach());
    const along = (pts: { x: number; y: number }[]) => Math.min(...pts.slice(1).map((b, i) => {
      const a = pts[i]!, l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / l2)) : 0;
      return Math.hypot(x - (a.x + (b.x - a.x) * t), y - (a.y + (b.y - a.y) * t));
    }));
    return layout.pipes.flatMap((p) => { const rt = geo.routes.get(p.id); if (!rt) return []; const d = Math.min(Math.hypot(x - rt.tag.x, y - rt.tag.y), along(rt.pts) * 1.8); return d < r ? [{ p, d }] : []; })
      .sort((a, b) => a.d - b.d)[0]?.p ?? null;
  };
  /* A pipe's number under the finger wins over a part it merely stands near (a part's outline is grown for the finger;
     inside the part's own outline the part still wins). */
  const hitTag = (x: number, y: number) => layout.pipes.find((p) => { const t = geo.routes.get(p.id)?.tag; return !!t && Math.hypot(x - t.x, y - t.y) <= 12 * 2.2 + 4; }) ?? null;
  const within = (it: LayoutItem, x: number, y: number) => { const b = geo.boxes.get(it.id); return !!b && Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2; };
  const pick = (x: number, y: number): { it: LayoutItem | null; pipe: Pipe | null } => {
    const near = hitItem(x, y), tag = hitTag(x, y);
    if (tag && (!near || !within(near, x, y))) return { it: null, pipe: tag };
    return { it: near, pipe: near ? null : hitPipe(x, y) };
  };
  /* A point on the screen from the sheet's own corner as it sits unzoomed (8 px in from the stage's). */
  const stagePoint = (cx: number, cy: number) => { const r = stageRef.current?.getBoundingClientRect(); return { x: cx - (r?.left ?? 0) - 8, y: cy - (r?.top ?? 0) - 8 }; };

  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      /* A second finger: zoom. A part being dragged goes back where it was (the pinch was meant). */
      const g = drag.current;
      if (g?.id && g.moved) setLayout(g.before);
      drag.current = null;
      const [a, b] = [...touches.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const m = stagePoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: m.x, my: m.y, z: zoom };
      return;
    }
    const p = at(e.clientX, e.clientY);
    const it = p ? pick(p.x, p.y).it : null;
    drag.current = { id: editable && mode === 'move' ? it?.id ?? null : null, pid: e.pointerId, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY,
      moved: false, before: layout, now: layout };
  };
  const move = (e: React.PointerEvent) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && touches.current.size === 2) {
      const [a, b] = [...touches.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y), m = stagePoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      const z0 = pinch.current.z, s = Math.max(1, Math.min(4, z0.s * d / Math.max(1, pinch.current.d)));
      /* The point under the fingers stays under them. */
      /* At the whole sheet (1×) it stays put: nothing to move to, and no Fit to bring it back. */
      setZoom(s <= 1 ? { s: 1, tx: 0, ty: 0 } : { s, tx: m.x - (pinch.current.mx - z0.tx) * (s / z0.s), ty: m.y - (pinch.current.my - z0.ty) * (s / z0.s) });
      return;
    }
    const g = drag.current;
    if (!g || g.pid !== e.pointerId) return;
    if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6) g.moved = true;
    const dx = e.clientX - g.lx, dy = e.clientY - g.ly;
    g.lx = e.clientX; g.ly = e.clientY;
    if (!g.moved) return;
    if (g.id) {
      const p = at(e.clientX, e.clientY); if (!p) return;
      g.now = { ...g.now, items: g.now.items.map((x) => (x.id === g.id ? { ...x, x: Math.max(0, Math.min(1, p.x / W)), y: Math.max(0, Math.min(1, p.y / H)) } : x)) };
      setLayout(g.now);
    } else if (zoom.s > 1) {
      setZoom((z) => ({ ...z, tx: z.tx + dx, ty: z.ty + dy }));
    }
  };
  /* A touch the phone took back (a call, a swipe from the edge): nothing is placed, joined or moved. */
  const cancel = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const g = drag.current;
    drag.current = null;
    if (g?.id && g.moved && g.pid === e.pointerId) setLayout(g.before);
  };
  const up = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const g = drag.current;
    drag.current = null;
    if (!g || g.pid !== e.pointerId) return;
    if (g.id && g.moved) { commit(g.now, g.before); return; }
    if (g.moved) return;
    /* A tap (a finger lifted where it went down). */
    const p = at(e.clientX, e.clientY); if (!p) return;
    /* Adding a part or joining two, a part is a part wherever its outline reaches; choosing, a pipe's number comes first. */
    const choosing = !(editable && (mode === 'add' || mode === 'pipe'));
    const { it, pipe } = choosing ? pick(p.x, p.y) : { it: hitItem(p.x, p.y), pipe: null };
    if (editable && mode === 'add' && !it && p.y <= H) {
      if (layout.items.length >= MAX_ITEMS) return;
      const item: LayoutItem = { id: newId(), kind, x: Math.max(0, Math.min(1, p.x / W)), y: Math.max(0, Math.min(1, p.y / H)) };
      commit(added(layout, item));
      setSel({ t: 'item', id: item.id }); setMode('move');
      return;
    }
    if (editable && mode === 'pipe') {
      /* A pipe joins two parts; a label is a note, not a part the water runs through. */
      if (!it || it.kind === 'label' || layout.pipes.length >= MAX_PIPES) return;
      if (!from) { setFrom(it.id); return; }
      if (from !== it.id) {
        const np: Pipe = { id: newId(), from, to: it.id, how: null };
        commit({ ...layout, pipes: [...layout.pipes, np] });
        setSel({ t: 'pipe', id: np.id }); setFrom(null); setMode('move');
      }
      return;
    }
    if (it) setSel({ t: 'item', id: it.id });
    else if (pipe) setSel({ t: 'pipe', id: pipe.id });
    else setSel(null);
  };

  /* A ring round a part: its own outline, a little out. */
  const ring = (id: string, colour: string, testid: string) => { const b = geo.boxes.get(id); return b ? <rect data-testid={testid} x={b.x - b.w / 2 - 8} y={b.y - b.h / 2 - 8} width={b.w + 16} height={b.h + 16} rx={10} fill="none" stroke={colour} strokeWidth={3} strokeDasharray="6 4" /> : null; };
  const selItem = sel?.t === 'item' ? layout.items.find((x) => x.id === sel.id) ?? null : null;
  const selPipe = sel?.t === 'pipe' ? layout.pipes.find((x) => x.id === sel.id) ?? null : null;
  const pipeNo = selPipe ? layout.pipes.indexOf(selPipe) + 1 : 0;

  return (
    <div role="dialog" aria-modal="true" aria-label="The layout" data-testid="sv-layout-editor"
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: '#F4F8FB', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'grid', gap: 8, padding: '10px 12px', background: '#fff', borderBottom: '1px solid var(--pf-hairline)' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn btn-primary" style={{ minHeight: 40, flex: '0 0 auto', width: 'auto', padding: '0 22px' }} data-testid="sv-layout-done" onClick={onClose}>Done</button>
          <span style={{ flex: 1 }} />
          {!readOnly && <button className="btn btn-ghost" style={{ minHeight: 40, flex: '0 0 auto', width: 'auto' }} disabled={!past.length} data-testid="sv-layout-undo" onClick={undo}>Undo</button>}
          {!readOnly && <button className="btn btn-ghost" style={{ minHeight: 40, flex: '0 0 auto', width: 'auto' }} disabled={!future.length} data-testid="sv-layout-redo" onClick={redo}>Redo</button>}
        </div>
        <div className="seg seg--full" role="group" aria-label="View">
          {([['layout', 'As placed'], ['schematic', 'Schematic']] as const).map(([k, label]) => (
            <button key={k} className={`seg-btn ${view === k ? 'active' : ''}`} aria-pressed={view === k} data-view={k} onClick={() => { setView(k); setSel(null); setFrom(null); }}>{label}</button>
          ))}
        </div>
      </div>
      <div ref={stageRef} style={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative', touchAction: 'none' }}>
        <div style={{ position: 'absolute', left: 8, right: 8, top: 8, transform: `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.s})`, transformOrigin: '0 0', background: '#fff', borderRadius: 8, overflow: 'hidden' }}>
          {bg && <img src={bg} alt="" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: `${(H / total) * 100}%`, objectFit: 'cover', opacity: 0.45 }} />}
          <div aria-hidden="true" data-testid="sv-layout-drawing" data-mode={view} style={{ position: 'relative' }}
            dangerouslySetInnerHTML={{ __html: svg.replace(/ width="\d+" height="\d+"/, ' width="100%" style="display:block;height:auto"') }} />
          <svg ref={svgRef} viewBox={`0 0 ${W} ${total}`} data-testid="sv-layout-pad" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none' }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
            {from && ring(from, '#E4572E', 'sv-ring-from')}
            {selItem && ring(selItem.id, '#1E7FA8', 'sv-ring-item')}
            {selPipe && geo.routes.get(selPipe.id) && <polyline data-testid="sv-ring-pipe" points={geo.routes.get(selPipe.id)!.pts.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#E4572E" strokeWidth={4} strokeDasharray="8 6" strokeLinejoin="round" />}
          </svg>
        </div>
        {zoom.s > 1 && <button className="btn btn-ghost" data-testid="sv-layout-fit" style={{ position: 'absolute', right: 12, bottom: 12, background: '#fff' }} onClick={() => setZoom({ s: 1, tx: 0, ty: 0 })}>Fit</button>}
      </div>
      {!readOnly && (
        <div style={{ background: '#fff', padding: 12, display: 'grid', gap: 10, maxHeight: '45vh', overflowY: 'auto', borderTop: '1px solid var(--pf-hairline)' }}>
          {view === 'schematic' ? null
            : selItem ? (
              <div className="stack--sm" data-testid="sv-layout-selected" data-item={selItem.id}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <select className="input" aria-label="Kind" value={selItem.kind} data-testid="sv-item-kind" onChange={(e) => {
                    commit(ofKind(layout, selItem, e.target.value as LayoutKind));
                  }}>
                    {LAYOUT_KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
                  </select>
                  <input className="input" aria-label="Name" placeholder={nameOf({ ...selItem, label: null })} maxLength={60} value={selItem.label ?? ''} data-testid="sv-item-label"
                    onChange={(e) => commit({ ...layout, items: layout.items.map((x) => (x.id === selItem.id ? { ...x, label: e.target.value || null } : x)) })} />
                  {specsFor(selItem.kind).length > 0 && <ModelSelect it={selItem} label="Model" wide set={(it) => commit(withPart(layout, it))} />}
                  <SizeBox it={selItem} label="Size" set={(it) => commit(withPart(layout, it))} />
                  {selItem.kind === 'frp' && <MediaSelect key={selItem.id} it={selItem} label="What it holds" set={(it) => commit(withPart(layout, it))} />}
                  <ProtectFields layout={layout} it={selItem} set={commit} />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-outline-action" style={{ flex: 1 }} onClick={() => setSel(null)}>Keep</button>
                  <button className="btn btn-ghost" data-testid="sv-item-remove" onClick={() => { commit(tidyCovers({ ...layout, items: layout.items.filter((x) => x.id !== selItem.id), pipes: layout.pipes.filter((p) => p.from !== selItem.id && p.to !== selItem.id) })); setSel(null); }}>Remove</button>
                </div>
              </div>
            ) : selPipe ? (
              <div className="stack--sm" data-testid="sv-layout-selected-pipe"><span className="kicker">Pipe {pipeNo}</span>
                <PipeFields p={selPipe} items={layout.items} set={(np) => commit({ ...layout, pipes: layout.pipes.map((x) => (x.id === np.id ? np : x)) })}
                  remove={() => { commit({ ...layout, pipes: layout.pipes.filter((x) => x.id !== selPipe.id) }); setSel(null); }} />
                <button className="btn btn-outline-action" onClick={() => setSel(null)}>Keep</button>
              </div>
            ) : (<>
              <div className="seg seg--full" role="group" aria-label="What a tap does">
                {([['move', 'Move'], ['add', 'Add a part'], ['pipe', 'Join with a pipe']] as const).map(([k, label]) => (
                  <button key={k} className={`seg-btn ${mode === k ? 'active' : ''}`} aria-pressed={mode === k} data-mode={k} onClick={() => { setMode(k); setFrom(null); }}>{label}</button>
                ))}
              </div>
              {mode === 'add' && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Part to add">
                  {LAYOUT_KINDS.map((k) => (
                    <button key={k} className={`chip ${kind === k ? 'chip--on' : ''}`} aria-pressed={kind === k} data-kind={k} onClick={() => setKind(k)}
                      style={{ border: `1px solid ${kind === k ? '#1E7FA8' : 'var(--pf-hairline)'}`, background: kind === k ? '#EAF5FB' : '#fff', borderRadius: 999, padding: '6px 12px', font: '500 13px/1 Inter' }}>{KIND_WORDS[k]}</button>
                  ))}
                </div>
              )}
              {mode === 'pipe' && <span className="muted-text" data-testid="sv-pipe-hint">{from ? 'Now tap the part it runs to.' : 'Tap the part the water comes from.'}</span>}
              {layout.items.length === 0 && (
                <div className="stack--sm" data-testid="sv-setups">
                  <span className="kicker">Start from</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Start from a typical setup">
                    {TYPICAL_SETUPS.map((t) => (
                      <button key={t.key} className="chip" data-setup={t.key} onClick={() => { commit({ ...t.layout, background: layout.background ?? null }); setMode('move'); }}
                        style={{ border: '1px solid var(--pf-hairline)', background: '#fff', borderRadius: 999, padding: '8px 12px', font: '500 13px/1 Inter' }}>{t.words}</button>
                    ))}
                  </div>
                </div>
              )}
              {photos.length > 0 && (
                <select className="input" aria-label="Photo under the drawing" value={layout.background ?? ''} data-testid="sv-layout-background"
                  onChange={(e) => commit({ ...layout, background: e.target.value || null })}>
                  <option value="">No photo under the drawing</option>
                  {photos.map((p, i) => <option key={p.id} value={p.id}>{p.caption || `Photo ${i + 1}`}</option>)}
                </select>
              )}
            </>)}
        </div>
      )}
    </div>
  );
}
