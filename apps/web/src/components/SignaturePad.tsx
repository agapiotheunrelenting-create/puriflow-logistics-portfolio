import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

export interface SignaturePadHandle {
  clear: () => void;
  /** Takes the last stroke back. */
  undo: () => void;
  isEmpty: () => boolean;
  toDataURL: () => string;
}

/**
 * The signature box (the office, 1 October: "make the signature boxes
 * slightly bigger and allow the signing to be more controlled and fluent").
 *
 * What changed, and why it signs better:
 *  · the drawing surface is the size of the box on the screen, times the
 *    screen's pixel density — it used to be a fixed 760 × 230 stretched
 *    into whatever the box was, so on a phone every stroke was squashed
 *    sideways and soft;
 *  · each movement draws only its own new piece of line, as a curve
 *    through the midpoints — it used to redraw the whole stroke on every
 *    movement (the line thickened as it went and lagged on long names)
 *    and joined fast movements with straight corners;
 *  · every point the screen saw is used (the browser's coalesced events),
 *    so a quick flourish is not cut into straight segments;
 *  · the line is a little thinner when moving fast and fuller when slow,
 *    like a pen (a stylus's own pressure when it has one), smoothed so it
 *    never jumps;
 *  · one finger at a time — a palm or a second finger does not draw — and
 *    a tap leaves a dot (an initial's full stop);
 *  · Undo takes back the last stroke; the image saved is drawn afresh
 *    from the strokes at a fixed resolution, the same on every phone.
 */
type Pt = { x: number; y: number; t: number; w: number };

const INK = '#0E2233';
const MIN_W = 1.5;
const MAX_W = 3.4;
/** Points closer than this (CSS px) are the hand trembling, not the pen moving. */
const MIN_STEP = 0.75;
/** The saved image: at most this wide, and at most twice the box. */
const EXPORT_MAX_W = 1200;

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: (a.t + b.t) / 2, w: (a.w + b.w) / 2 });

function widthFor(prev: Pt | null, x: number, y: number, t: number, pressure: number, pen: boolean): number {
  if (pen && pressure > 0) return MIN_W + (MAX_W - MIN_W) * Math.min(1, pressure * 1.15);
  if (!prev) return (MIN_W + MAX_W) / 2 + 0.4;
  const dt = Math.max(1, t - prev.t);
  const v = Math.hypot(x - prev.x, y - prev.y) / dt; // CSS px per ms
  const target = Math.max(MIN_W, Math.min(MAX_W, MAX_W - v * 1.1));
  return prev.w * 0.72 + target * 0.28;
}

/* The curve, one piece at a time: piece k runs from where piece k-1
   ended to the midpoint of points k and k+1, bent towards point k. The
   live drawing and a redraw (Undo, a resize, the saved image) draw the
   very same pieces. */
function piece(c: CanvasRenderingContext2D, from: Pt, ctrl: Pt, to: Pt) {
  c.beginPath();
  c.lineWidth = (from.w + to.w) / 2;
  c.moveTo(from.x, from.y);
  c.quadraticCurveTo(ctrl.x, ctrl.y, to.x, to.y);
  c.stroke();
}
function dot(c: CanvasRenderingContext2D, p: Pt, r: number) {
  c.beginPath();
  c.arc(p.x, p.y, r, 0, Math.PI * 2);
  c.fill();
}
function pen(c: CanvasRenderingContext2D) {
  c.strokeStyle = INK;
  c.fillStyle = INK;
  c.lineCap = 'round';
  c.lineJoin = 'round';
}

/* One stroke, drawn whole (a redraw, or the saved image). */
function drawStroke(c: CanvasRenderingContext2D, pts: Pt[]) {
  if (!pts.length) return;
  pen(c);
  if (pts.length === 1) return dot(c, pts[0], pts[0].w * 0.75);
  let from = pts[0];
  for (let k = 0; k <= pts.length - 2; k++) {
    const to = mid(pts[k], pts[k + 1]);
    piece(c, from, pts[k], to);
    from = to;
  }
  const last = pts[pts.length - 1];
  piece(c, from, mid(from, last), last);
}

export const SignaturePad = forwardRef<
  SignaturePadHandle,
  { onStrokeStart?: () => void; onInkChange?: (hasInk: boolean) => void; label?: string }
>(function SignaturePad({ onStrokeStart, onInkChange, label = 'Signature' }, ref) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Pt[][]>([]);
  const active = useRef<{ id: number; pts: Pt[]; drawnTo: Pt | null } | null>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const [hasInk, setHasInk] = useState(false);

  const setInk = useCallback((v: boolean) => {
    setHasInk(v);
    onInkChange?.(v);
  }, [onInkChange]);

  const context = () => canvasRef.current?.getContext('2d') ?? null;

  const redraw = useCallback(() => {
    const c = context();
    if (!c) return;
    const { w, h, dpr } = size.current;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w * dpr, h * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const s of strokes.current) drawStroke(c, s);
    if (active.current) drawStroke(c, active.current.pts);
  }, []);

  /* The surface follows the box: its size on screen, at the screen's density. */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (r.width === size.current.w && r.height === size.current.h && dpr === size.current.dpr) return;
      size.current = { w: r.width, h: r.height, dpr };
      el.width = Math.round(r.width * dpr);
      el.height = Math.round(r.height * dpr);
      redraw();
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [redraw]);

  useImperativeHandle(ref, () => ({
    clear() {
      strokes.current = [];
      active.current = null;
      redraw();
      setInk(false);
    },
    undo() {
      strokes.current = strokes.current.slice(0, -1);
      redraw();
      setInk(strokes.current.length > 0);
    },
    isEmpty() {
      return strokes.current.length === 0;
    },
    toDataURL() {
      const { w, h } = size.current;
      if (!w || !h) return canvasRef.current?.toDataURL('image/png') ?? '';
      const scale = Math.min(2, EXPORT_MAX_W / w);
      const out = document.createElement('canvas');
      out.width = Math.round(w * scale);
      out.height = Math.round(h * scale);
      const c = out.getContext('2d');
      if (!c) return '';
      c.setTransform(scale, 0, 0, scale, 0, 0);
      for (const s of strokes.current) drawStroke(c, s);
      return out.toDataURL('image/png');
    }
  }), [redraw, setInk]);

  function at(e: PointerEvent, prev: Pt | null): Pt | null {
    const el = canvasRef.current!;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (prev && Math.hypot(x - prev.x, y - prev.y) < MIN_STEP) return null;
    const t = e.timeStamp || performance.now();
    return { x, y, t, w: widthFor(prev, x, y, t, e.pressure, e.pointerType === 'pen') };
  }

  /* Only the new piece of the stroke is drawn (see piece()); at the end,
     the last stretch to the point the finger lifted at. */
  function drawTail(finish = false) {
    const a = active.current;
    const c = context();
    if (!a || !c) return;
    c.setTransform(size.current.dpr, 0, 0, size.current.dpr, 0, 0);
    pen(c);
    const n = a.pts.length;
    if (n < 2) return;
    const from = a.drawnTo ?? a.pts[0];
    if (finish) {
      const last = a.pts[n - 1];
      piece(c, from, mid(from, last), last);
      a.drawnTo = last;
      return;
    }
    const to = mid(a.pts[n - 2], a.pts[n - 1]);
    piece(c, from, a.pts[n - 2], to);
    a.drawnTo = to;
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (active.current) return; // one finger at a time
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const el = canvasRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* some browsers refuse capture at the very edge — harmless */
    }
    const p = at(e.nativeEvent, null)!;
    active.current = { id: e.pointerId, pts: [p], drawnTo: null };
    /* The first touch shows at once, as a dot. */
    const c = context();
    if (c) {
      c.setTransform(size.current.dpr, 0, 0, size.current.dpr, 0, 0);
      pen(c);
      dot(c, p, p.w * 0.5);
    }
    if (!hasInk) {
      onStrokeStart?.();
      setInk(true);
    }
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const a = active.current;
    if (!a || e.pointerId !== a.id) return;
    e.preventDefault();
    const native = e.nativeEvent;
    const samples = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    for (const s of samples.length ? samples : [native]) {
      const p = at(s, a.pts[a.pts.length - 1]);
      if (!p) continue;
      a.pts.push(p);
      drawTail();
    }
  }

  function end(e: React.PointerEvent<HTMLCanvasElement>) {
    const a = active.current;
    if (!a || e.pointerId !== a.id) return;
    if (a.pts.length > 1) drawTail(true);
    strokes.current = [...strokes.current, a.pts];
    active.current = null;
    if (a.pts.length === 1) redraw(); // the tap's dot, at its full size
  }

  return (
    <div ref={wrapRef} className="sig-wrap" data-testid="signature-pad">
      <canvas
        ref={canvasRef}
        aria-label={label}
        role="img"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        className="sig-canvas"
      />
      {/* A line to sign on. Not part of the saved image. */}
      <div className="sig-guide" aria-hidden="true">
        <span className="sig-guide__x">×</span>
        {!hasInk && <span className="sig-guide__hint">Sign above the line</span>}
      </div>
    </div>
  );
});
