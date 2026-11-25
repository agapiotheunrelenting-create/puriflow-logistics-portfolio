import { useEffect, useMemo, useRef, useState } from 'react';
import { readNum } from '@puriflow/shared';
import { del, get, set } from 'idb-keyval';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { getCollections, type CollectionLine, type SupplyCollection } from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';
import { OfflineNote } from '../components/OfflineNote';
import { shrinkPhoto } from '../state/photo';
import { useSupplyCollections } from '../state/supplyCollections';

/**
 * Ops v195: Supply Collections — the driver fetches a purchase order from the supplier.
 *
 * The office sends the order's lines still to come. At the supplier the driver checks each line against the
 * supplier's delivery note: Got it, Short (how many), or Not there; types the note's number; takes a photo of the
 * note; and sends it. The office sees it at once. Nothing typed here moves stock: the office receives the goods
 * when they arrive.
 *
 * What is ticked is kept on the phone as it is ticked; an answer sent with no signal goes by itself when there is.
 */
type Mark = 'full' | 'short' | 'none';
interface Tick { mark: Mark | null; qty: string; note: string }
interface Draft { ticks: Record<string, Tick>; supplierRef: string; note: string; photos: string[] }
const EMPTY: Draft = { ticks: {}, supplierRef: '', note: '', photos: [] };
const MAX_PHOTOS = 3;

const qtyWords = (l: CollectionLine) => {
  const n = l.qty;
  const unit = l.unit && l.unit !== 'each' ? ` ${l.unit}` : '';
  if (l.packQty && n >= l.packQty) {
    const bales = Math.floor(n / l.packQty), loose = Math.round((n - bales * l.packQty) * 100) / 100;
    return `${n}${unit} (${bales} ${l.packName || 'bale'}${bales === 1 ? '' : 's'} of ${l.packQty}${loose ? ` + ${loose}` : ''})`;
  }
  return `${n}${unit}`;
};
/* Ops v219.2: one reader for what is typed (shared readNum): "1,250" is 1250, never 1.25. */
const num = (v: string) => { const n = readNum(v); return Number.isFinite(n) && n >= 0 ? n : null; };

export function SupplyCollectionsScreen() {
  const driver = useAuthStore((s) => s.driver);
  const list = useLiveData<{ collections: SupplyCollection[] }>('supply-collections', getCollections, 60_000);
  const { waiting, sending, said, load, send, flush, drop } = useSupplyCollections();
  const [openId, setOpenId] = useState<string | null>(null);
  const openOne = (list.data?.collections ?? []).find((k) => k.id === openId) ?? null;
  useHeader(openOne ? openOne.poRef : 'Collections', openOne ? openOne.supplier.name : 'From suppliers', false);
  useEffect(() => { void load(); }, [load]);

  const all = list.data?.collections ?? [];
  const toFetch = all.filter((k) => k.status === 'sent');
  const done = all.filter((k) => k.status !== 'sent');
  const open = all.find((k) => k.id === openId) ?? null;

  if (open) return <CollectionDetail k={open} onBack={() => { setOpenId(null); void list.reload(); }} send={send} sending={sending}
    waiting={waiting.find((w) => w.collectionId === open.id) ?? null} said={said[open.id] ?? ''} flush={flush} drop={drop} driverId={driver?.id ?? 'nobody'} />;

  return (
    <div className="screen" data-testid="collections">
      <OfflineNote asOf={list.asOf} what="the collections" />
      {list.error && !list.data && <div className="card muted-text" role="status">{list.error}</div>}
      {waiting.length > 0 && (
        <div className="card stack--sm" role="status" data-testid="col-waiting" style={{ borderLeft: '3px solid var(--pf-amber-line)' }}>
          <div className="kicker">Waiting to send</div>
          {waiting.map((w) => (
            <div key={w.collectionId} style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
              {w.ref}: {w.refused ? `the office did not take it: ${w.refused}` : 'saved on this phone; goes by itself when there is signal.'}
            </div>
          ))}
          <button className="btn btn-outline-action" disabled={sending} onClick={() => void flush()}>{sending ? 'Sending…' : 'Try now'}</button>
        </div>
      )}
      {list.data && toFetch.length === 0 && <div className="card muted-text" data-testid="col-none">Nothing to collect.</div>}
      {toFetch.map((k) => (
        <button key={k.id} className="card stack--sm" data-testid="col-item" data-col={k.ref} onClick={() => setOpenId(k.id)}
          style={{ textAlign: 'left', width: '100%', cursor: 'pointer' }}>
          <div className="row row--between" style={{ gap: 8, alignItems: 'baseline' }}>
            <span style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)' }}>{k.supplier.name}</span>
            <span className="chip">{k.lines.length} line{k.lines.length === 1 ? '' : 's'}</span>
          </div>
          <div className="muted-text" style={{ fontSize: 12.5 }}>{[k.poRef, k.ref, k.collectOn ? `collect ${k.collectOn}` : '', k.branch].filter(Boolean).join(' · ')}</div>
          {k.supplier.address && <div className="muted-text" style={{ fontSize: 12.5 }}>{k.supplier.address}</div>}
        </button>
      ))}
      {done.length > 0 && <div className="kicker" style={{ marginTop: 8 }}>Sent this week</div>}
      {done.map((k) => (
        <div key={k.id} className="card row row--between" data-testid="col-done" data-col={k.ref} style={{ gap: 8 }}>
          <span style={{ minWidth: 0 }}>{k.supplier.name} · {k.poRef}</span>
          <span className={`chip ${k.status === 'collected' ? 'chip--completed' : ''}`}>{k.statusWords}</span>
        </div>
      ))}
    </div>
  );
}

function CollectionDetail({ k, onBack, send, sending, waiting, said, flush, drop, driverId }: {
  k: SupplyCollection; onBack: () => void; sending: boolean; said: string; driverId: string;
  send: ReturnType<typeof useSupplyCollections.getState>['send'];
  flush: () => Promise<void>; drop: (id: string) => Promise<void>;
  waiting: { refused?: string } | null;
}) {
  const draftKey = `pf-collection-draft:${driverId}:${k.id}`;
  const [d, setD] = useState<Draft>(EMPTY);
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState(false);
  const restored = useRef(false);
  useEffect(() => {
    void get(draftKey).then((x) => { if (x) setD(x as Draft); restored.current = true; }).catch(() => { restored.current = true; });
  }, [draftKey]);
  useEffect(() => {
    if (!restored.current) return;
    const t = setTimeout(() => { void set(draftKey, d).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [d, draftKey]);

  const tick = (id: string) => d.ticks[id] ?? { mark: null, qty: '', note: '' };
  const setTick = (id: string, x: Partial<Tick>) => setD((v) => ({ ...v, ticks: { ...v.ticks, [id]: { ...tick(id), ...x } } }));
  const lines = useMemo(() => k.lines.map((l) => {
    const t = tick(l.lineId);
    const qty = t.mark === 'full' ? l.qty : t.mark === 'short' ? num(t.qty) : t.mark === 'none' ? 0 : null;
    return { l, t, qty };
  }), [k.lines, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const unmarked = lines.filter((x) => x.t.mark === null).length;
  const badShort = lines.some((x) => x.t.mark === 'short' && (x.qty === null || x.qty >= x.l.qty));
  const anyGot = lines.some((x) => (x.qty ?? 0) > 0);
  const full = lines.filter((x) => x.t.mark === 'full').length;
  const short = lines.filter((x) => x.t.mark === 'short').length;
  const none = lines.filter((x) => x.t.mark === 'none').length;
  const why = unmarked ? `${unmarked} line${unmarked === 1 ? '' : 's'} not checked yet`
    : badShort ? 'Type how many came for each short line'
    : anyGot && !d.photos.length ? 'Take a photo of the delivery note'
    : '';

  async function addPhoto(file: File | undefined) {
    if (!file) return;
    setProblem('');
    try {
      const p = await shrinkPhoto(file);
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(p)) throw new Error('That picture could not be used. Take it again.');
      setD((v) => ({ ...v, photos: [...v.photos, p].slice(0, MAX_PHOTOS) }));
    } catch (err) { setProblem(err instanceof Error ? err.message : 'That picture could not be used.'); }
  }

  async function sendIt() {
    setConfirming(false);
    const r = await send(k.id, k.ref, {
      supplierRef: d.supplierRef.trim() || undefined, note: d.note.trim() || undefined, photos: d.photos,
      lines: lines.map((x) => ({ lineId: x.l.lineId, got: (x.qty ?? 0) > 0, qty: x.qty ?? 0, note: x.t.note.trim() || undefined }))
    });
    if (r !== 'refused') { await del(draftKey).catch(() => {}); }
    if (r === 'sent') onBack();
  }

  return (
    <div className="screen" data-testid="collection" data-col={k.ref}>
      <button className="btn btn-ghost" style={{ width: 'auto', alignSelf: 'flex-start' }} onClick={onBack} data-testid="col-back">All collections</button>
      {waiting && (
        <div className="card stack--sm" role="status" data-testid="col-detail-waiting"
          style={{ borderLeft: `3px solid var(${waiting.refused ? '--pf-red-line' : '--pf-amber-line'})` }}>
          <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
            {waiting.refused ? `The office did not take it: ${waiting.refused}` : 'Saved on this phone. It goes by itself when there is signal.'}
          </div>
          <div className="row" style={{ gap: 8 }}>
            {!waiting.refused && <button className="btn btn-outline-action" disabled={sending} onClick={() => void flush()}>{sending ? 'Sending…' : 'Try now'}</button>}
            {waiting.refused && <button className="btn btn-secondary" onClick={() => void drop(k.id)}>Put it away</button>}
          </div>
        </div>
      )}
      {said && <div className="card" role="status">{said}</div>}

      <div className="card stack--sm">
        <div style={{ font: '600 16px/1.35 Inter', color: 'var(--pf-ink)' }}>{k.supplier.name}</div>
        {k.supplier.address && <div className="muted-text">{k.supplier.address}</div>}
        {(k.supplier.contact || k.supplier.phone) && (
          <div className="muted-text">{[k.supplier.contact, k.supplier.phone].filter(Boolean).join(' · ')}</div>
        )}
        <div className="muted-text" style={{ fontSize: 12.5 }}>Quote {k.poRef} at the counter · {k.ref}</div>
        {k.notes && <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="col-office-note">{k.notes}</div>}
      </div>

      <div className="kicker">Check each line against their delivery note</div>
      {lines.map(({ l, t }) => (
        <div key={l.lineId} className="card stack--sm" data-col-line={l.lineId}>
          <div style={{ font: '600 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{l.name}</div>
          <div className="muted-text" style={{ fontSize: 12 }}>{[l.supplierCode ? `Their code ${l.supplierCode}` : '', l.sku].filter(Boolean).join(' · ')}</div>
          <div style={{ font: '500 14px/1.4 Inter' }}>Collect {qtyWords(l)}</div>
          <div className="seg" role="group" aria-label={`${l.name}: what came`}>
            {([['full', 'Got it all'], ['short', 'Short'], ['none', 'Not there']] as const).map(([m, w]) => (
              <button key={m} className={`seg-btn ${t.mark === m ? 'active' : ''}`} aria-pressed={t.mark === m} data-mark={m}
                onClick={() => setTick(l.lineId, { mark: m, ...(m !== 'short' ? { qty: '' } : {}) })}>{w}</button>
            ))}
          </div>
          {t.mark === 'short' && (
            <label className="field">
              <span className="kicker">How many came</span>
              <input className="input" inputMode="decimal" value={t.qty} aria-label={`${l.name}: how many came`} data-testid="col-short-qty"
                onChange={(e) => setTick(l.lineId, { qty: e.target.value.replace(/[^0-9.,]/g, '') })} />
            </label>
          )}
          {(t.mark === 'short' || t.mark === 'none') && (
            <input className="input" placeholder="Why (optional)" aria-label={`${l.name}: why`} value={t.note}
              onChange={(e) => setTick(l.lineId, { note: e.target.value })} />
          )}
        </div>
      ))}

      <div className="card stack--sm">
        <label className="field">
          <span className="kicker">Their delivery note number</span>
          <input className="input" value={d.supplierRef} data-testid="col-supplier-ref" onChange={(e) => setD((v) => ({ ...v, supplierRef: e.target.value }))} />
        </label>
        <div className="field">
          <span className="kicker">Photo of the delivery note</span>
          {d.photos.length < MAX_PHOTOS && (
            <label className="btn btn-ghost" style={{ justifyContent: 'center' }}>
              {d.photos.length ? 'Add another page' : 'Take a photo'}
              <input type="file" accept="image/*" capture="environment" data-testid="col-photo" style={{ display: 'none' }}
                onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {d.photos.map((p, n) => (
              <div key={n} style={{ position: 'relative' }}>
                <img src={p} alt={`Delivery note, page ${n + 1}`} style={{ height: 110, borderRadius: 8, border: '1px solid var(--pf-hairline)' }} />
                <button className="btn btn-ghost" style={{ width: 'auto', padding: '2px 8px' }} aria-label={`Remove page ${n + 1}`}
                  onClick={() => setD((v) => ({ ...v, photos: v.photos.filter((_, i) => i !== n) }))}>Remove</button>
              </div>
            ))}
          </div>
        </div>
        <label className="field">
          <span className="kicker">Note for the office (optional)</span>
          <input className="input" value={d.note} onChange={(e) => setD((v) => ({ ...v, note: e.target.value }))} />
        </label>
        {problem && <div role="alert" className="muted-text" style={{ color: 'var(--pf-danger, #b42318)' }}>{problem}</div>}
      </div>

      <div className="card stack--sm" style={{ position: 'sticky', bottom: 8 }}>
        {why && <div className="muted-text" data-testid="col-why">{why}</div>}
        {!confirming ? (
          <button className="btn btn-primary" disabled={!!why || sending || (!!waiting && !waiting.refused)} onClick={() => setConfirming(true)} data-testid="col-send">
            Send to the office
          </button>
        ) : (
          <>
            <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="col-summary">
              {[full ? `${full} in full` : '', short ? `${short} short` : '', none ? `${none} not there` : ''].filter(Boolean).join(', ')}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={() => void sendIt()} data-testid="col-send-confirm">Send it</button>
              <button className="btn btn-secondary" onClick={() => setConfirming(false)}>Back</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
