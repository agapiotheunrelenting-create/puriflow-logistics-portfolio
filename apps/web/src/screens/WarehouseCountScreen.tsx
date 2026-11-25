import { useEffect, useMemo, useRef, useState } from 'react';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { getWarehouseItems, type WarehouseItem, type WarehouseItems, type WarehouseReceipt } from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';
import { OfflineNote } from '../components/OfflineNote';
import { PendingSyncCard } from '../components/PendingSyncCard';
import {
  dropDraft, dropRecount, keepDraft, keepRecount, readDraft, readRecount, unitsOf, useWarehouseCount,
  type RecountDraft, type Typed
} from '../state/warehouseCount';

/**
 * v105: the Warehouse count, for the Warehouse Coordinator.
 *
 * They go with the drivers to the Warehouse and count it here. The list is
 * Puriflow Inventory's items, the ones the Warehouse usually holds first;
 * bottles and other packed stock are counted as bales and loose, as on the
 * office's count sheet. It is a blind count: the phone never shows what the
 * book expects, so the figure typed is what is on the shelf. Sent, it fills
 * Inventory's Stock count for the Warehouse; the office sees the
 * differences (any far from the book are marked High and the managers are
 * told) and finishes it. Everything typed is kept on the phone as it is
 * typed, and a count sent with no signal goes by itself when there is.
 *
 * Ops v215: the office answers each send with its receipt, kept on the
 * phone: which send it was, how many items, and which items are far from
 * what it expects (names only, so the count stays blind). Those can be
 * counted again: the recount goes on the same count, beside the first, and
 * the office decides which figure stands. A count waiting for approval in
 * the office, or finished, is not changed from the phone.
 */

/** "14:32" today, "6 Nov, 14:32" another day, in South Africa. */
function whenSent(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tz = { timeZone: 'Africa/Johannesburg' } as const;
  const time = d.toLocaleTimeString('en-ZA', { ...tz, hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => x.toLocaleDateString('en-ZA', tz);
  return day(d) === day(new Date()) ? time : `${d.toLocaleDateString('en-ZA', { ...tz, day: 'numeric', month: 'short' })}, ${time}`;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const heldInOffice = (s: string | null | undefined) => s === 'submitted' || s === 'finished';

/** The office's answer to the last send (or asked again), for the month on screen. */
function ReceiptCard({ r, onRecount }: { r: WarehouseReceipt; onRecount: (() => void) | null }) {
  const sub = r.submission ?? null;
  const flagged = r.flagged ?? [];
  const words = r.monthWords ?? r.month;
  const afterRecount = sub?.kind === 'recount';
  return (
    <div className="card stack--sm" role="status" data-testid="wh-receipt" data-wh-receipt={r.recorded ? 'recorded' : r.repeat ? 'repeat' : 'status'}
      style={{ borderLeft: `3px solid var(${flagged.length ? '--pf-amber-line' : '--pf-green-line'})` }}>
      <div className="kicker">{r.recorded ? 'Received by the office' : r.repeat ? 'The office already had it' : 'The office has'}</div>
      <div style={{ font: '600 14px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="wh-receipt-line">
        {sub
          ? `${afterRecount ? 'Recount' : 'Count'} ${sub.seq} for ${words}: ${plural(sub.items, 'item')} · ${whenSent(sub.at)}`
          : `${words}: ${plural(r.holds?.lines ?? r.items ?? 0, 'item')} on the count`}
      </div>
      {!!sub?.skipped && (
        <div className="muted-text">{plural(sub.skipped, 'item')} no longer on the office's list {sub.skipped === 1 ? 'was' : 'were'} left out.</div>
      )}
      {sub && !sub.onCount && r.status === 'open' && <div className="muted-text">Kept beside the count: the office decides.</div>}
      {flagged.length > 0 && (
        <div className="stack--sm" data-testid="wh-flagged">
          <div style={{ font: '600 13px/1.4 Inter', color: 'var(--pf-ink)' }}>
            {afterRecount ? 'Still far from what the office expects. The office checks them.' : 'Count these again: far from what the office expects'}
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 2 }}>
            {flagged.map((f) => (
              <li key={f.itemId} data-wh-flagged={f.itemId} style={{ font: '500 13.5px/1.4 Inter', color: 'var(--pf-ink)' }}>
                {f.name} <span className="muted-text" style={{ fontSize: 11.5 }}>{f.sku}</span>
              </li>
            ))}
          </ul>
          {onRecount && (
            <button className="btn btn-primary" onClick={onRecount} data-testid="wh-recount">Recount {plural(flagged.length, 'item')}</button>
          )}
        </div>
      )}
    </div>
  );
}

export function WarehouseCountScreen() {
  const driver = useAuthStore((s) => s.driver);
  /* Once an hour is plenty: the list only changes when the office adds an item. */
  const list = useLiveData<WarehouseItems>('warehouse-items', getWarehouseItems, 60 * 60_000);
  const data = list.data;
  useHeader('Warehouse count', data?.place ?? 'Warehouse', false);

  const { waiting, sending, receipt, checking, checkSaid, load, send, flush, drop, check } = useWarehouseCount();
  const [month, setMonth] = useState<string>('');
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  /* A recount of the items the office flagged: its own figures, kept apart from the count's. */
  const [recount, setRecount] = useState<RecountDraft | null>(null);
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checkedMonth, setCheckedMonth] = useState('');
  const restored = useRef(false);

  useEffect(() => { void load(); }, [load]);
  /* What was typed before, on this phone, comes back: the count, and a recount under way. */
  useEffect(() => {
    if (restored.current || !data) return;
    restored.current = true;
    void Promise.all([readDraft(), readRecount()]).then(([d, rc]) => {
      const months = data.months.map((m) => m.month);
      if (d && months.includes(d.month)) { setMonth(d.month); setTyped(d.typed); }
      else setMonth(data.suggested);
      if (rc && months.includes(rc.month)) { setRecount(rc); setMonth(rc.month); }
    });
  }, [data]);
  useEffect(() => {
    if (!month) return;
    const t = setTimeout(() => void keepDraft({ month, typed }), 300);
    return () => clearTimeout(t);
  }, [month, typed]);
  useEffect(() => {
    if (!recount) return;
    const t = setTimeout(() => void keepRecount(recount), 300);
    return () => clearTimeout(t);
  }, [recount]);
  /* A send kept with no signal that has now reached the office: the form it came from starts clean. */
  const wasWaiting = useRef(waiting);
  useEffect(() => {
    const was = wasWaiting.current;
    wasWaiting.current = waiting;
    if (!was || was.refused || waiting) return;
    if (was.kind === 'recount') setRecount(null); else setTyped({});
  }, [waiting]);

  const items = data?.items ?? [];
  const chosen = data?.months.find((m) => m.month === month);
  const receiptHere = receipt && receipt.month === month ? receipt : null;
  /* The office's own word on the count wins: waiting for approval, or finished, is not changed from the phone. */
  const lockedAs = chosen?.status === 'finished' || receiptHere?.status === 'finished' ? 'finished'
    : heldInOffice(chosen?.status) || heldInOffice(receiptHere?.status) ? 'submitted' : null;
  const locked = lockedAs !== null;

  const s = q.trim().toLowerCase();
  const match = (i: WarehouseItem) => !s || `${i.name} ${i.sku} ${i.id} ${i.group}`.toLowerCase().includes(s);
  const usual = items.filter((i) => i.usual && match(i));
  const others = items.filter((i) => !i.usual && match(i));
  const lines = useMemo(() => items.flatMap((i) => {
    const n = unitsOf(typed[i.id], i.packQty);
    return n === null ? [] : [{ itemId: i.id, qty: n }];
  }), [items, typed]);
  const recountItems = useMemo<WarehouseItem[]>(() => (recount?.items ?? []).map((f) =>
    items.find((i) => i.id === f.itemId)
      ?? { id: f.itemId, sku: f.sku, name: f.name, section: '', group: '', unit: 'each', packQty: null, packName: null, usual: true }
  ), [recount, items]);
  const recountLines = useMemo(() => recountItems.flatMap((i) => {
    const n = unitsOf(recount?.typed[i.id], i.packQty);
    return n === null ? [] : [{ itemId: i.id, qty: n }];
  }), [recountItems, recount]);
  const recountWords = recount ? (data?.months.find((m) => m.month === recount.month)?.words ?? receipt?.monthWords ?? recount.month) : '';
  /* Sends from the phone the office holds for this month (an older Ops says only who sent): a send after the first is kept beside it. */
  const sendsHere = chosen?.sends ?? (chosen?.sentBy ? 1 : 0);
  const sentBefore = sendsHere > 0 || (receiptHere?.holds?.submissions ?? 0) > 0;

  const shown = recount ? recount.typed : typed;
  const type = (id: string, k: keyof Typed, v: string) => {
    const clean = v.replace(/[^0-9.,]/g, '');
    const next = (t: Record<string, Typed>) => ({ ...t, [id]: { bales: t[id]?.bales ?? '', loose: t[id]?.loose ?? '', [k]: clean } });
    if (recount) setRecount((rc) => (rc ? { ...rc, typed: next(rc.typed) } : rc));
    else setTyped(next);
  };

  /* The office's answer (or the count waiting for signal) sits at the top: after a send it is brought into view. */
  const showAnswer = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  async function sendIt() {
    setConfirming(false);
    const r = await send(month, lines);
    if (r === 'sent') setTyped({});
    showAnswer();
  }
  function startRecount(r: WarehouseReceipt) {
    if (!r.countId || !r.flagged?.length) return;
    const d: RecountDraft = { month: r.month, countId: r.countId, items: r.flagged, typed: {} };
    setRecount(d);
    setMonth(r.month);
    setConfirming(false);
    void keepRecount(d);
    window.scrollTo({ top: 0 });
  }
  function stopRecount() {
    setRecount(null);
    setConfirming(false);
    void dropRecount();
  }
  async function sendRecount() {
    if (!recount) return;
    setConfirming(false);
    const r = await send(recount.month, recountLines, { kind: 'recount', countId: recount.countId });
    if (r === 'sent') setRecount(null);
    showAnswer();
  }
  function askOffice() {
    setCheckedMonth(month);
    void check(month);
    void list.reload();
  }

  const row = (i: WarehouseItem) => {
    const t = shown[i.id];
    const n = unitsOf(t, i.packQty);
    return (
      <div key={i.id} className="card" data-wh-item={i.id} style={{ padding: '10px 12px', display: 'grid', gap: 6 }}>
        <div className="row row--between" style={{ alignItems: 'baseline', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ font: '600 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{i.name}</div>
            <div className="muted-text" style={{ fontSize: 11.5 }}>{i.sku}{i.group ? ` · ${i.group}` : ''}</div>
          </div>
          {n !== null && <span className="chip chip--completed" data-wh-total={i.id}>{n} {i.unit === 'each' ? '' : i.unit}</span>}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {i.packQty ? (
            <>
              <label className="field" style={{ flex: '1 1 120px' }}>
                <span className="kicker">{i.packName || 'Bales'} of {i.packQty}</span>
                <input className="input" inputMode="decimal" value={t?.bales ?? ''} aria-label={`${i.name}: ${i.packName || 'bales'}`}
                  disabled={locked} onChange={(e) => type(i.id, 'bales', e.target.value)} />
              </label>
              <label className="field" style={{ flex: '1 1 120px' }}>
                <span className="kicker">Loose</span>
                <input className="input" inputMode="decimal" value={t?.loose ?? ''} aria-label={`${i.name}: loose`}
                  disabled={locked} onChange={(e) => type(i.id, 'loose', e.target.value)} />
              </label>
            </>
          ) : (
            <label className="field" style={{ flex: '1 1 160px' }}>
              <span className="kicker">On the shelf{i.unit && i.unit !== 'each' ? ` (${i.unit})` : ''}</span>
              <input className="input" inputMode="decimal" value={t?.loose ?? ''} aria-label={`${i.name}: counted`}
                disabled={locked} onChange={(e) => type(i.id, 'loose', e.target.value)} />
            </label>
          )}
        </div>
      </div>
    );
  };

  /* A recount is offered for a count's flagged items while the count is still open in the office and nothing waits to send. */
  const canRecount = !!receiptHere && receiptHere.submission?.kind === 'count' && receiptHere.status === 'open'
    && !!receiptHere.countId && !!receiptHere.flagged?.length && !waiting && !recount;

  return (
    <div className="screen" data-testid="warehouse-count">
      <OfflineNote asOf={list.asOf} what="the item list" />
      {/* G1: work kept on this phone for a driver or technician (shown to whoever is signed in). */}
      <PendingSyncCard kind="driver" />
      {list.error && !data && <div className="card muted-text" role="status">{list.error}</div>}

      {waiting && (
        <div className="card stack--sm" role="status" data-testid="wh-waiting"
          style={{ borderLeft: `3px solid var(${waiting.refused ? '--pf-red-line' : '--pf-amber-line'})` }}>
          <div className="kicker">{waiting.refused ? 'Needs the office' : 'Waiting to send'}</div>
          <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
            {waiting.refused
              ? `The office did not take the ${waiting.kind === 'recount' ? 'recount' : 'count'}: ${waiting.refused}`
              : `Your ${waiting.kind === 'recount' ? 'recount' : 'count'} of ${plural(waiting.lines.length, 'item')} is saved on this phone and goes by itself when there is signal.`}
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {!waiting.refused && <button className="btn btn-outline-action" disabled={sending} onClick={() => void flush()}>{sending ? 'Sending…' : 'Try now'}</button>}
            {waiting.refused && <button className="btn btn-secondary" onClick={() => void drop()}>Put it away</button>}
          </div>
        </div>
      )}
      {receiptHere && !recount && <ReceiptCard r={receiptHere} onRecount={canRecount ? () => startRecount(receiptHere) : null} />}

      {recount ? (
        <div className="card stack--sm" data-testid="wh-recount-mode">
          <div style={{ font: '600 16px/1.35 Inter', color: 'var(--pf-ink)' }}>Recount for {recountWords}: {plural(recountItems.length, 'item')}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={stopRecount} data-testid="wh-recount-stop">Stop the recount</button>
          </div>
        </div>
      ) : (
        <div className="card stack--sm">
          <div style={{ font: '600 16px/1.35 Inter', color: 'var(--pf-ink)' }}>Hi {driver?.name?.split(' ')[0] ?? 'there'}: count what is on the shelf.</div>
          <div className="muted-text">
            Leave an item blank if you did not count it; type 0 if there is none.
          </div>
          {data && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="muted-text">The count for</span>
              <div className="seg" role="group" aria-label="Which month-end">
                {data.months.map((m) => (
                  <button key={m.month} className={`seg-btn ${month === m.month ? 'active' : ''}`} aria-pressed={month === m.month}
                    data-wh-month={m.month} onClick={() => { setMonth(m.month); setConfirming(false); }}>
                    {m.words}{heldInOffice(m.status) ? ' · locked' : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
          {sendsHere > 0 && !locked && (
            <div className="muted-text" data-testid="wh-sent-before">
              Already sent{chosen?.sentBy ? ` by ${chosen.sentBy}` : ''}. Sending again is kept beside it: the office decides.
            </div>
          )}
          {chosen && (chosen.status !== 'none' || receiptHere) && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-ghost" disabled={checking} onClick={askOffice} data-testid="wh-check">
                {checking ? 'Asking the office…' : 'What the office has'}
              </button>
              {checkSaid && checkedMonth === month && <span className="muted-text" role="status" data-testid="wh-check-said">{checkSaid}</span>}
            </div>
          )}
        </div>
      )}
      {lockedAs === 'finished' && (
        <div className="card muted-text" role="status" data-testid="wh-locked" style={{ color: 'var(--pf-red-ink)' }}>
          The office has finished and locked the {chosen?.words ?? receiptHere?.monthWords} warehouse count. Choose the other month, or ask a Senior Manager to reopen it.
        </div>
      )}
      {lockedAs === 'submitted' && (
        <div className="card muted-text" role="status" data-testid="wh-locked" style={{ color: 'var(--pf-red-ink)' }}>
          The {chosen?.words ?? receiptHere?.monthWords} warehouse count is waiting for approval in the office. It is not changed from the phone now.
        </div>
      )}

      {data && recount && <div className="stack--sm">{recountItems.map(row)}</div>}
      {data && !recount && (
        <>
          <input className="input" placeholder="Find an item" aria-label="Find an item" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="kicker" style={{ marginTop: 6 }}>Usually at the warehouse · {usual.length}</div>
          <div className="stack--sm">{usual.map(row)}</div>
          {usual.length === 0 && <div className="muted-text">Nothing listed as usual yet: open Everything else.</div>}
          <button className="btn btn-ghost" onClick={() => setShowAll((v) => !v)} data-testid="wh-show-all">
            {showAll || s ? 'Everything else' : `Show everything else (${others.length})`}
          </button>
          {(showAll || s) && <div className="stack--sm">{others.map(row)}</div>}
        </>
      )}

      {data && recount && (
        <div className="card stack--sm" style={{ position: 'sticky', bottom: 8 }}>
          <div className="muted-text" data-testid="wh-progress">{recountLines.length} of {recountItems.length} recounted</div>
          {!confirming ? (
            <button className="btn btn-primary" disabled={!recountLines.length || locked || !!waiting || sending}
              onClick={() => setConfirming(true)} data-testid="wh-recount-send">
              Send the recount
            </button>
          ) : (
            <>
              <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
                Send the recount of {plural(recountLines.length, 'item')} for {recountWords}? It goes beside the count; the office decides.
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" onClick={() => void sendRecount()} data-testid="wh-recount-confirm">Send it</button>
                <button className="btn btn-secondary" onClick={() => setConfirming(false)}>Keep counting</button>
              </div>
            </>
          )}
        </div>
      )}
      {data && !recount && (
        <div className="card stack--sm" style={{ position: 'sticky', bottom: 8 }}>
          <div className="muted-text" data-testid="wh-progress">{lines.length} of {items.length} items counted</div>
          {!confirming ? (
            <button className="btn btn-primary" disabled={!lines.length || locked || !!waiting || sending} onClick={() => setConfirming(true)} data-testid="wh-send">
              Send the count to the office
            </button>
          ) : (
            <>
              <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
                Send {plural(lines.length, 'item')} for {chosen?.words}?
                {sentBefore
                  ? ' It goes beside the count already sent; the office decides.'
                  : items.length - lines.length ? ` ${items.length - lines.length} left blank are not changed.` : ''}
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" onClick={() => void sendIt()} data-testid="wh-send-confirm">Send it</button>
                <button className="btn btn-secondary" onClick={() => setConfirming(false)}>Keep counting</button>
              </div>
            </>
          )}
          {Object.keys(typed).length > 0 && !confirming && (
            <button className="btn btn-ghost" onClick={() => { setTyped({}); void dropDraft(); }}>Clear what I typed</button>
          )}
        </div>
      )}
    </div>
  );
}
