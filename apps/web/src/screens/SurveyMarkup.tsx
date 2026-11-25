import { useEffect, useRef, useState } from 'react';
import { marksSvg, type Mark, type MarkKind } from '../siteVision/render';
import { NumberBox } from '../components/NumberBox';

/**
 * SiteVision Phase 2 (the owner's answers of 11 November: photo marking): mark a site photo — an arrow, a circle, a
 * label, a measurement in mm (measured or estimated). Drawn by the one renderer the office uses (siteVision/render.ts),
 * so the office sees what was marked, where it was marked. Every change is kept on the phone at once (the notebook);
 * Undo and Redo. No prices.
 */
export interface MarkedPhoto { id: string; caption?: string; w?: number | null; h?: number | null; marks?: Mark[] }
const TOOLS: [MarkKind, string][] = [['arrow', 'Arrow'], ['circle', 'Circle'], ['label', 'Label'], ['measure', 'Measure']];
const markId = () => crypto.randomUUID().slice(0, 8);
/** As many as the office keeps on a photo (Ops' notebook schema). */
const MAX_MARKS = 60;

/* How far (in the picture's own units) a point is from a mark, to pick it with a finger. */
function distance(m: Mark, x: number, y: number, W: number, H: number): number {
  const ax = m.x1 * W, ay = m.y1 * H;
  if (m.kind === 'label') return Math.hypot(x - ax, y - ay);
  if (m.kind === 'circle') return Math.abs(Math.hypot(x - ax, y - ay) - (m.r ?? 0.05) * Math.max(W, H));
  const bx = (m.x2 ?? m.x1) * W, by = (m.y2 ?? m.y1) * H;
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

export function SurveyMarkup({ src, photo, readOnly, onChange, onClose }: {
  src: string; photo: MarkedPhoto; readOnly: boolean; onChange: (p: MarkedPhoto) => void; onClose: () => void;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(photo.w && photo.h ? { w: photo.w, h: photo.h } : null);
  const [marks, setMarks] = useState<Mark[]>(photo.marks ?? []);
  const [past, setPast] = useState<Mark[][]>([]);
  const [future, setFuture] = useState<Mark[][]>([]);
  const [tool, setTool] = useState<MarkKind | null>(null);
  const [drawing, setDrawing] = useState<Mark | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  /* An older photo kept no size: read it from the picture. Nothing is marked until it is known (marks are fractions of it). */
  const [unreadable, setUnreadable] = useState(false);
  useEffect(() => {
    if (size) return;
    const img = new Image();
    img.onload = () => { if (img.naturalWidth && img.naturalHeight) setSize({ w: img.naturalWidth, h: img.naturalHeight }); else setUnreadable(true); };
    img.onerror = () => setUnreadable(true);
    img.src = src;
  }, [src, size]);
  const canMark = !readOnly && !!size;
  const W = size?.w ?? 1000, H = size?.h ?? 750;

  const commit = (next: Mark[]) => {
    setPast((p) => [...p.slice(-49), marks]);
    setFuture([]);
    setMarks(next);
    onChange({ ...photo, w: W, h: H, marks: next });
  };
  const undo = () => { if (!past.length) return; const prev = past[past.length - 1]!; setFuture((f) => [marks, ...f]); setPast((p) => p.slice(0, -1)); setMarks(prev); setSelected(null); onChange({ ...photo, w: W, h: H, marks: prev }); };
  const redo = () => { if (!future.length) return; const next = future[0]!; setPast((p) => [...p, marks]); setFuture((f) => f.slice(1)); setMarks(next); setSelected(null); onChange({ ...photo, w: W, h: H, marks: next }); };

  /* Where a finger is, in the picture's own units: from the pad's box on the screen (the box has the picture's shape). */
  const at = (e: React.PointerEvent): { x: number; y: number } | null => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return { x: Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)), y: Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H)) };
  };
  const down = (e: React.PointerEvent) => {
    if (!canMark) return;
    const p = at(e); if (!p) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (!tool) {
      /* About a fingertip (22 px on the screen) from a mark picks it. */
      const r = svgRef.current?.getBoundingClientRect();
      const reach = r && r.width ? Math.max((22 * W) / r.width, Math.max(W, H) * 0.02) : Math.max(W, H) * 0.04;
      const near = marks.map((m) => ({ m, d: distance(m, p.x, p.y, W, H) })).filter((x) => x.d < reach).sort((a, b) => a.d - b.d)[0];
      setSelected(near ? near.m.id : null);
      return;
    }
    if (marks.length >= MAX_MARKS) return;
    const base: Mark = { id: markId(), kind: tool, x1: p.x / W, y1: p.y / H };
    if (tool === 'label') { commit([...marks, { ...base, text: '' }]); setSelected(base.id); setTool(null); return; }
    setDrawing(tool === 'circle' ? { ...base, r: 0.02 } : { ...base, x2: p.x / W, y2: p.y / H, ...(tool === 'measure' ? { how: 'measured' as const } : {}) });
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = at(e); if (!p) return;
    if (drawing.kind === 'circle') setDrawing({ ...drawing, r: Math.min(1, Math.hypot(p.x - drawing.x1 * W, p.y - drawing.y1 * H) / Math.max(W, H)) });
    else setDrawing({ ...drawing, x2: p.x / W, y2: p.y / H });
  };
  const up = () => {
    if (!drawing) return;
    const long = drawing.kind === 'circle' ? (drawing.r ?? 0) > 0.015 : Math.hypot(((drawing.x2 ?? 0) - drawing.x1) * W, ((drawing.y2 ?? 0) - drawing.y1) * H) > Math.max(W, H) * 0.02;
    if (long) { commit([...marks, drawing]); setSelected(drawing.id); setTool(null); }
    setDrawing(null);
  };
  const sel = marks.find((m) => m.id === selected) ?? null;
  const setSel = (patch: Partial<Mark>) => sel && commit(marks.map((m) => (m.id === sel.id ? { ...m, ...patch } : m)));
  const close = () => {
    /* A label left with no words is not kept (only where the notebook can still be changed). */
    const empty = readOnly ? [] : marks.filter((m) => m.kind === 'label' && !String(m.text ?? '').trim());
    if (empty.length) commit(marks.filter((m) => !empty.includes(m)));
    onClose();
  };
  const shown = drawing ? [...marks, drawing] : marks;

  return (
    <div role="dialog" aria-modal="true" aria-label="Mark up the photo" data-testid="sv-markup"
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: '#0B1F2C', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 12px', color: '#fff' }}>
        <button className="btn btn-primary" style={{ minHeight: 40, flex: '0 0 auto', width: 'auto', padding: '0 22px' }} data-testid="sv-markup-done" onClick={close}>Done</button>
        <span style={{ flex: 1, minWidth: 0, font: '600 15px/1.2 Inter', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{photo.caption || ''}</span>
        {!readOnly && <button className="btn btn-ghost" style={{ color: '#fff', background: 'transparent', minHeight: 40, flex: '0 0 auto', width: 'auto', border: '1px solid rgba(255,255,255,0.45)', opacity: past.length ? 1 : 0.45 }} disabled={!past.length} data-testid="sv-markup-undo" onClick={undo}>Undo</button>}
        {!readOnly && <button className="btn btn-ghost" style={{ color: '#fff', background: 'transparent', minHeight: 40, flex: '0 0 auto', width: 'auto', border: '1px solid rgba(255,255,255,0.45)', opacity: future.length ? 1 : 0.45 }} disabled={!future.length} data-testid="sv-markup-redo" onClick={redo}>Redo</button>}
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 8 }}>
        <div style={{ position: 'relative', width: '100%', maxWidth: `calc((100vh - 230px) * ${W / H})`, aspectRatio: `${W} / ${H}` }}>
          <img src={src} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
          <div aria-hidden="true" data-testid="sv-markup-drawing" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
            dangerouslySetInnerHTML={{ __html: marksSvg(shown, { width: W, height: H, fit: 'contain' }) }} />
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" data-testid="sv-markup-pad"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none' }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrawing(null)}>
            {sel && <circle cx={sel.x1 * W} cy={sel.y1 * H} r={Math.max(W, H) * 0.018} fill="none" stroke="#FFFFFF" strokeWidth={Math.max(W, H) * 0.004} strokeDasharray="6 4" />}
          </svg>
        </div>
      </div>
      {!readOnly && (
        <div style={{ background: '#fff', padding: 12, display: 'grid', gap: 10 }}>
          {sel ? (
            <div className="stack--sm" data-testid="sv-markup-selected" data-kind={sel.kind}>
              {sel.kind === 'measure' && (<>
                <span className="kicker">Length (mm)</span>
                <NumberBox value={sel.mm} label="Length in mm" disabled={false} testid="sv-markup-mm" onChange={(v) => setSel({ mm: v })} />
                <div className="seg seg--full" role="group" aria-label="How it was taken">
                  {(['measured', 'estimated'] as const).map((h) => (
                    <button key={h} className={`seg-btn ${sel.how === h ? 'active' : ''}`} aria-pressed={sel.how === h} data-how={h} onClick={() => setSel({ how: h })}>{h === 'measured' ? 'Measured' : 'Estimated'}</button>
                  ))}
                </div>
              </>)}
              <input className="input" placeholder={sel.kind === 'label' ? 'What it says' : 'A note (optional)'} aria-label="The words on the mark" maxLength={80}
                autoFocus={sel.kind === 'label'} value={sel.text ?? ''} data-testid="sv-markup-text" onChange={(e) => setSel({ text: e.target.value })} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-outline-action" style={{ flex: 1 }} onClick={() => setSelected(null)}>Keep</button>
                <button className="btn btn-ghost" data-testid="sv-markup-delete" onClick={() => { commit(marks.filter((m) => m.id !== sel.id)); setSelected(null); }}>Remove</button>
              </div>
            </div>
          ) : (
            unreadable ? <span className="muted-text" data-testid="sv-markup-unreadable">This photo could not be read on this phone.</span> : (
            <div className="seg seg--full" role="group" aria-label="Draw">
              {TOOLS.map(([k, label]) => (
                <button key={k} className={`seg-btn ${tool === k ? 'active' : ''}`} aria-pressed={tool === k} data-tool={k} disabled={!canMark || marks.length >= MAX_MARKS}
                  onClick={() => setTool(tool === k ? null : k)}>{label}</button>
              ))}
            </div>)
          )}
        </div>
      )}
    </div>
  );
}
