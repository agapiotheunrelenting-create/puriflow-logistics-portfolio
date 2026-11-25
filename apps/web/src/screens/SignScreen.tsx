import { useEffect, useRef, useState } from 'react';
import type { Order } from '@puriflow/shared';
import { technicianPath } from '@puriflow/shared';
import { getOrderDetail } from '../api/endpoints';
import { RemovedByOffice, stillOpenOnServer } from '../components/RemovedByOffice';
import { useNavigate, useParams } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { useDraftStore } from '../state/draftStore';
import { completionMissing } from '../state/completionCheck';
import { SignaturePad, type SignaturePadHandle } from '../components/SignaturePad';
import { submitCompletion } from '../state/offlineQueue';
import { ApiError } from '../api/client';

/* The position is a nicety on the record, never a condition of it. The browser's own timeout
   only starts once location is allowed, so a location prompt left unanswered used to hold
   "Complete delivery" for ever; six seconds is the most a delivery waits for it. */
function getPositionOnce(): Promise<{ lat: number; lng: number; accuracyM: number | null } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    const giveUp = setTimeout(() => resolve(null), 6000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(giveUp);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy ?? null });
      },
      () => {
        clearTimeout(giveUp);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 15000 }
    );
  });
}

export function SignScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const driver = useAuthStore((s) => s.driver);
  const draft = useDraftStore();

  useHeader('Proof of delivery', 'Signatures');

  const custRef = useRef<SignaturePadHandle>(null);
  const drvRef = useRef<SignaturePadHandle>(null);
  const [custInk, setCustInk] = useState(false);
  const [drvInk, setDrvInk] = useState(false);
  const [signeeName, setSigneeName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /* v107 (DRV-09): the office cancelled it, or recorded the visit, while it was open here. */
  const [removed, setRemoved] = useState<Order | null>(null);
  useEffect(() => {
    if (!orderId) return;
    stillOpenOnServer(() => getOrderDetail(orderId)).then((o) => { if (o?.status === 'cancelled') { setRemoved(o); draft.clear(); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const missing = completionMissing(draft, { customer: custInk, driver: drvInk });
  const payAmount = Number(String(draft.payAmount).replace(',', '.')) || 0;

  async function complete() {
    if (!orderId || missing.length > 0) return;
    setBusy(true);
    setErr('');
    try {
      /* v107 (DRV-09): asked again at the last moment — never sent once the office has
         cancelled or recorded it. No signal: it waits on the phone, as before. */
      const live = await stillOpenOnServer(() => getOrderDetail(orderId));
      if (live?.status === 'cancelled') { setRemoved(live); draft.clear(); return; }
      const position = await getPositionOnce();
      const result = await submitCompletion(orderId, {
        /* v111: each line with what was handed over, by its own id. The bottle line is the
           bottle count (the server reads it from bottles too). */
        items: draft.items.map((i) => ({
          ...(i.id ? { itemId: i.id } : {}),
          productName: i.productName,
          qtyDelivered: i.bottles ? (draft.collectOnly ? draft.collected : draft.delivered) : i.qty
        })),
        bottlesDelivered: draft.delivered,
        bottlesCollected: draft.collected,
        signeeName: signeeName || 'Signed on site',
        customerSignature: custRef.current?.toDataURL() ?? '',
        driverSignature: drvRef.current?.toDataURL() ?? '',
        photo: draft.photo,
        notes: draft.notes,
        position,
        ...(draft.serviceDue ? { dispenserServiced: draft.serviced === true } : {}),
        /* Ops v148: booked in at the workshop in Ops. */
        ...(draft.faulty ? { faultyDispenser: { fault: draft.faultyFault.trim(), swapped: draft.faultySwapped === true } } : {}),
        ...(payAmount > 0 ? { payment: { amount: Math.round(payAmount * 100) / 100, method: draft.payMethod, reference: draft.payReference.trim(),
          /* v136: the receipt (card or cash), or a card's slip emailed to the office by the card machine. */
          ...(draft.payMethod !== 'EFT' && draft.payReceipt ? { receipt: draft.payReceipt } : {}),
          ...(draft.payMethod === 'Card' && !draft.payReceipt && draft.payReceiptEmailed ? { receiptEmailed: true } : {}) } } : {})
      }, draft.label ?? undefined);
      /* v112 (REF-04): the packs that went with the visit, signed for in the
         same breath — each closes its own order in the office. Packs at
         nought stay open for Couldn't deliver. */
      for (const x of draft.extras) {
        if (!x.items.some((i) => i.qty > 0)) continue;
        await submitCompletion(x.orderId, {
          items: x.items.map((i) => ({ ...(i.id ? { itemId: i.id } : {}), productName: i.productName, qtyDelivered: i.qty })),
          bottlesDelivered: 0,
          bottlesCollected: 0,
          signeeName: signeeName || 'Signed on site',
          customerSignature: custRef.current?.toDataURL() ?? '',
          driverSignature: drvRef.current?.toDataURL() ?? '',
          photo: null,
          notes: `With the refill visit ${draft.label?.split(' · ')[0] ?? ''}`.trim(),
          position
        }, `${x.reference} · packs with ${draft.label ?? 'the visit'}`);
      }
      const category = draft.category;
      draft.clear();
      const queuedFallback = technicianPath(category);
      navigate(result.queued ? queuedFallback : `/summary/${orderId}`);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not complete the delivery. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (removed) return <RemovedByOffice order={removed} back={removed.kind === 'other' && (removed.category === 'installation' || removed.category === 'filter_service') ? '/technician' : '/run-sheet'} />;

  return (
    <div className="screen">
      <div className="muted-text">Both signatures are required.</div>

      <div className="card stack--sm">
        <div className="row row--between" style={{ alignItems: 'baseline' }}>
          <div className="kicker">Customer signature</div>
          <span className={`chip ${custInk ? 'chip--completed' : 'chip--pending'}`}>{custInk ? 'Captured' : 'Awaiting signature'}</span>
        </div>
        <input className="input" placeholder="Name of person signing" value={signeeName} onChange={(e) => setSigneeName(e.target.value)} />
        <SignaturePad ref={custRef} label="Customer signature" onInkChange={setCustInk} />
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn-ghost btn" disabled={!custInk} onClick={() => custRef.current?.undo()}>Undo</button>
          <button className="btn-ghost btn" disabled={!custInk} onClick={() => custRef.current?.clear()}>Clear</button>
          <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}>Sign with a finger or stylus</div>
        </div>
      </div>

      <div className="card stack--sm">
        <div className="row row--between" style={{ alignItems: 'baseline' }}>
          <div className="kicker">Driver signature — {driver?.name}</div>
          <span className={`chip ${drvInk ? 'chip--completed' : 'chip--pending'}`}>{drvInk ? 'Captured' : 'Awaiting signature'}</span>
        </div>
        <div className="muted-text">By signing you confirm the quantities and bottle counts recorded above are accurate.</div>
        <SignaturePad ref={drvRef} label="Driver signature" onInkChange={setDrvInk} />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn-ghost btn" disabled={!drvInk} onClick={() => drvRef.current?.undo()}>Undo</button>
          <button className="btn-ghost btn" disabled={!drvInk} onClick={() => drvRef.current?.clear()}>Clear</button>
        </div>
      </div>

      {err && (
        <div style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
          {err}
        </div>
      )}
      {missing.length > 0 && (
        <div style={{ border: '1px solid var(--pf-border-strong)', background: 'var(--pf-surface)', borderRadius: 8, padding: '14px 16px' }}>
          <div className="kicker">Still required</div>
          <div style={{ font: '500 14px/1.5 Inter', color: 'var(--pf-red-ink)', marginTop: 6 }}>This delivery still needs {missing.join(', ')}.</div>
        </div>
      )}
      <button className="btn btn-primary" disabled={busy || missing.length > 0} onClick={complete}>
        Complete delivery
      </button>
    </div>
  );
}
