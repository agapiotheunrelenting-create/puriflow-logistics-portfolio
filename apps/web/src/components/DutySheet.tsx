import { useState } from 'react';
import { randText } from '@puriflow/shared';
import { endOfDay, sendVanCount, type DaySummary, type VanLine } from '../api/endpoints';
import { ApiError } from '../api/client';

/* ── The van's bottles, going on and off duty ────────────────────────
   Going on duty the driver says which store the van was loaded at and
   counts the full bottles loaded, per container and water. Going off
   duty they count what came back, full and empty. The office's bottle
   stock moves on these counts, so the store's book says what is on the
   floor without anyone walking round it.

   The count never blocks the day: duty switches on and off on the tap
   itself (so the phone's location prompt rides on the driver's own
   gesture), and this card follows; a driver who cannot count right now
   skips it, and the office sees the gap on their stock screen. */

/* The branch once called Fourways is Dainfern (Puriflow Ops v94). */
export const BRANCHES = ['Dainfern', 'Ferndale'];
const RENAMED: Record<string, string> = { Fourways: 'Dainfern' };
export const CONTAINERS = ['18.9L Dispenser', '20L Tap', '21L Dispenser', '25L Tap', '30L Tap', '10L', '5L', '1.5L'];
export const WATERS = ['Re-mineralised', 'Alkaline'];

const BRANCH_KEY = 'pf-van-branch';
const LOAD_KEY = 'pf-van-load';

function remembered<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* a private window; the count still goes to the server */
  }
}

interface Line { container: string; water: string; full: number; empty: number }
const blankLine = (): Line => ({ container: CONTAINERS[0], water: WATERS[0], full: 0, empty: 0 });

import { useBackLayer } from '../hooks/useBackLayer';
export function DutySheet({ mode, onDone, onCancel }: {
  mode: 'load' | 'return';
  /** The count is in (or skipped); for a return, the day's summary as the office received it. */
  onDone: (summary?: DaySummary) => void;
  onCancel: () => void;
}) {
  /* v140: Back closes the sheet. */
  useBackLayer(true, onCancel);
  const [branch, setBranch] = useState<string>(() => {
    /* A tablet that last counted at "Fourways" picks Dainfern, the same shop. */
    const last = remembered<string>(BRANCH_KEY, BRANCHES[0]);
    const now = RENAMED[last] ?? last;
    return BRANCHES.includes(now) ? now : BRANCHES[0];
  });
  const [lines, setLines] = useState<Line[]>(() => {
    const last = remembered<Line[]>(LOAD_KEY, []);
    if (mode === 'return') return last.length ? last.map((l) => ({ ...l, full: 0, empty: 0 })) : [blankLine()];
    return last.length ? last.map((l) => ({ ...l, empty: 0 })) : [blankLine()];
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const patch = (i: number, p: Partial<Line>) => { setTouched(true); setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...p } : l))); };
  /* A line is a count once a figure has been typed, 0 included: an empty van
     back at the store is a real answer. Untouched lines are not. */
  const [touched, setTouched] = useState(false);
  const counted = mode === 'return' ? touched : lines.some((l) => l.full > 0 || l.empty > 0);
  const num = (v: string) => Math.max(0, Math.min(10_000, Math.floor(Number(v) || 0)));

  async function send(skip: boolean) {
    setBusy(true);
    setErr('');
    try {
      if (!skip && counted) {
        const kept = lines.filter((l) => l.full > 0 || l.empty > 0);
        const payload: VanLine[] = (kept.length ? kept : lines.slice(0, 1))
          .map((l) => (mode === 'load' ? { container: l.container, water: l.water, full: l.full } : { container: l.container, water: l.water, full: l.full, empty: l.empty }));
        await sendVanCount(mode === 'load' ? 'van-load' : 'van-return', branch, payload);
        remember(BRANCH_KEY, branch);
        if (mode === 'load') remember(LOAD_KEY, lines.filter((l) => l.full > 0));
      }
      if (mode === 'return') {
        const r = await endOfDay().catch(() => null);
        onDone(r?.summary);
      } else {
        onDone();
      }
    } catch (e) {
      setErr(e instanceof ApiError && e.status !== 0 ? e.message : 'No connection — the count could not be sent. You can skip it and tell the office.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack" data-testid={`duty-${mode}`}>
      <div>
        <div className="kicker">{mode === 'load' ? 'On duty — what did you load?' : 'Off duty — what came back?'}</div>
        <div className="muted-text" style={{ marginTop: 4 }}>
          {mode === 'load'
            ? 'Count the full bottles loaded, per container and water. The store’s stock moves on this.'
            : 'Count the full bottles and empties back at the store. Then the day’s summary goes to the office.'}
        </div>
      </div>
      <label className="field">
        <span className="kicker">Loaded at</span>
        <div className="seg" role="group" aria-label="Branch">
          {BRANCHES.map((b) => (
            <button key={b} type="button" className={`seg-btn${branch === b ? ' active' : ''}`} aria-pressed={branch === b} onClick={() => setBranch(b)}>
              {b}
            </button>
          ))}
        </div>
      </label>
      {lines.map((l, i) => (
        <div key={i} className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
          <label className="field" style={{ flex: '1 1 140px' }}>
            <span className="muted-text">Container</span>
            <select className="input" aria-label="Container" value={l.container} onChange={(e) => patch(i, { container: e.target.value })}>
              {CONTAINERS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="field" style={{ flex: '1 1 120px' }}>
            <span className="muted-text">Water</span>
            <select className="input" aria-label="Water" value={l.water} onChange={(e) => patch(i, { water: e.target.value })}>
              {WATERS.map((w) => <option key={w}>{w}</option>)}
            </select>
          </label>
          <label className="field" style={{ width: 84 }}>
            <span className="muted-text">Full</span>
            <input className="input" inputMode="numeric" aria-label={`Full ${l.container} ${l.water}`} value={l.full || ''} placeholder="0" onChange={(e) => patch(i, { full: num(e.target.value) })} />
          </label>
          {mode === 'return' && (
            <label className="field" style={{ width: 84 }}>
              <span className="muted-text">Empty</span>
              <input className="input" inputMode="numeric" aria-label={`Empty ${l.container} ${l.water}`} value={l.empty || ''} placeholder="0" onChange={(e) => patch(i, { empty: num(e.target.value) })} />
            </label>
          )}
          <button type="button" className="btn-ghost btn" aria-label="Remove line" onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))} disabled={lines.length === 1}>
            ×
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="btn-outline-action btn" onClick={() => setLines((prev) => [...prev, blankLine()])}>Add a container</button>
      </div>
      {err && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }}>{err}</div>}
      {!counted && !busy && (
        <div className="muted-text" data-testid="count-hint">
          {mode === 'load' ? 'Type the full bottles loaded, then Save the count.' : 'Type each count — 0 for an empty van — and the day can be sent.'}
        </div>
      )}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button className="btn btn-primary" disabled={busy || !counted} onClick={() => send(false)}>
          {mode === 'load' ? 'Save the count' : 'Send the count and the day'}
        </button>
        {/* No way to send the day without the count: given one, it would be
            taken every time (the office, 27 September). An empty van is a
            count of 0, typed. */}
        {mode === 'load' && <button className="btn-outline-action btn" disabled={busy} onClick={() => send(true)}>Not now — remind me</button>}
        {mode === 'load' && <button className="btn-ghost btn" disabled={busy} onClick={onCancel}>Close</button>}
      </div>
    </div>
  );
}

/** The day as the office received it, shown once the driver is off duty. */
export function DaySummaryCard({ summary, onClose }: { summary: DaySummary; onClose: () => void }) {
  const money = (n: number) => randText(n);
  const tiles = [
    { label: 'Stops signed for', value: String(summary.stops) },
    { label: 'Bottles out', value: String(summary.bottlesOut) },
    { label: 'Empties back', value: String(summary.bottlesBack) },
    { label: 'Cash taken', value: money(summary.cash) },
    { label: 'Card and EFT taken', value: money(summary.card) }
  ];
  return (
    <div className="card stack" data-testid="day-summary">
      <div className="kicker">Your day, as sent to the office</div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
        {tiles.map((t) => (
          <div key={t.label} style={{ flex: '1 1 110px', padding: '2px 0 2px 13px', borderLeft: '3px solid var(--pf-action-ink)' }}>
            <div style={{ font: '600 22px Inter', color: 'var(--pf-ink)' }}>{t.value}</div>
            <div className="muted-text" style={{ marginTop: 2 }}>{t.label}</div>
          </div>
        ))}
      </div>
      <div className="muted-text">From today's signed deliveries{summary.cash > 0 ? ' — hand the cash in with this figure' : ''}.</div>
      <div><button className="btn-outline-action btn" onClick={onClose}>Done</button></div>
    </div>
  );
}
