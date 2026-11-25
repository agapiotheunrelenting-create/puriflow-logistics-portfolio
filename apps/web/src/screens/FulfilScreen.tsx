import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { balanceShort, balanceText, balanceTone, closingBalance, deliveredWords, isBottleLine, packsWithVisit, randText, toPayOf } from '@puriflow/shared';
import type { Customer, DriverCustomer, Order } from '@puriflow/shared';
import { useHeader } from '../state/chromeStore';
import { useLabel } from '../state/contentLabelsStore';
import { keepDraftNow, useDraftStore } from '../state/draftStore';
import { countsProblem, goodsProblem } from '../state/completionCheck';
import { getOrderDetail, getOrdersByKind, PAYMENT_METHODS } from '../api/endpoints';
import { RemovedByOffice } from '../components/RemovedByOffice';
import { OfflineNote } from '../components/OfflineNote';
import { loadWithCopy } from '../state/offlineCopy';
import { lockedUntil, RescheduledNote } from '../components/Rescheduled';
import { shrinkPhoto } from '../state/photo';
import { ToPayCard } from '../components/ToPayCard';

export function FulfilScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const labelQuota = useLabel('quota');
  const labelBottles = useLabel('bottles');
  const labelDelivered = useLabel('delivered');
  const labelCollected = useLabel('collected');
  const labelBalance = useLabel('balance');
  const labelNotes = useLabel('notes');

  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [failed, setFailed] = useState('');
  const draft = useDraftStore();
  const photoInputRef = useRef<HTMLInputElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);
  /* Release 13 (the owner, 12 November: a card payment "doesn't open camera or allow access to open the camera and take a
     picture of the receipts if it's a speed point"): a picker with no camera flag opens the files only inside the
     Android app; Take a photo opens the camera, Choose a screenshot the gallery. */
  const receiptCameraRef = useRef<HTMLInputElement>(null);
  /* "They handed back empties" on a delivery that asked for none (v89). */
  const [collectAnyway, setCollectAnyway] = useState(false);

  useHeader('Fulfil order', customer?.name ?? '');

  useEffect(() => {
    if (!orderId) return;
    /* With no signal, the job as the phone last had it — enough to count
       it and have it signed; the completion waits on the phone. */
    loadWithCopy(`order:${orderId}`, () => getOrderDetail(orderId)).then(({ data: r, asOf: at }) => {
      setAsOf(at);
      setOrder(r.order);
      setCustomer(r.customer);
      if (draft.orderId !== orderId) {
        /* v111: each line starts at what was ordered and is counted down to what was handed
           over. The bottle order's own line is the Bottles count below, not a second one. */
        const lines = r.order.items;
        const items = lines.map((i, ix) => ({
          id: i.id, productName: i.productName, qty: i.qtyOrdered, ordered: i.qtyOrdered,
          bottles: isBottleLine(lines, ix, !!r.order.hasBottles)
        }));
        /* Start from what the office asked for — deliver and collect — where it said. Without
           that, delivered starts at the bottle line (or the lines' total) and collected at nought. */
        const expected = r.order.bottlesExpected ?? null;
        const bottleLine = items.find((i) => i.bottles);
        const totalBottles = r.order.hasBottles ? (expected ? expected.deliver : bottleLine ? bottleLine.qty : items.reduce((a, i) => a + i.qty, 0)) : 0;
        draft.start(
          orderId,
          r.order.category,
          items,
          totalBottles,
          r.customer.bottleBalance,
          r.order.hasBottles && expected ? expected.collect : 0,
          !!r.order.dispenserServiceDue
        );
        draft.patch({
          label: `${r.order.reference} · ${r.customer.name}`,
          hasBottles: !!r.order.hasBottles,
          collectOnly: !!expected && expected.deliver === 0
        });
        /* v112 (REF-04): the packs of water that go with this refill visit,
           from the Refills list (the phone's copy with no signal). */
        if (r.order.kind === 'refill' && r.order.hasBottles) {
          void loadWithCopy('orders:refill:', () => getOrdersByKind('refill')).then(({ data }) => {
            const packs = packsWithVisit(r.order, (data?.orders ?? []).map((x) => x.order));
            if (!packs.length || useDraftStore.getState().orderId !== orderId) return;
            draft.patch({
              extras: packs.map((p) => ({
                orderId: p.id, reference: p.reference,
                items: p.items.map((i) => ({ id: i.id, productName: i.productName, qty: i.qtyOrdered, ordered: i.qtyOrdered, bottles: false }))
              }))
            });
          }).catch(() => { /* no list and no copy: the packs stay their own stop */ });
        }
      }
    }).catch(() => setFailed('No signal, and this job is not saved on this phone yet. Open it again when there is signal.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  if (!order || !customer) {
    return <div className="screen">{failed && <div className="card" data-testid="offline-empty"><div className="muted-text">{failed}</div></div>}</div>;
  }
  /* v107 (DRV-09/10): cancelled, or recorded by the office, since it was listed. */
  if (order.status === 'cancelled') {
    if (draft.orderId === order.id) draft.clear();
    return <RemovedByOffice order={order} back={order.kind === 'other' && (order.category === 'installation' || order.category === 'filter_service') ? '/technician' : '/run-sheet'} />;
  }

  const expected = order.bottlesExpected ?? null;
  /* v99: the rental's own bottles this visit places are not owed (the office's rule). */
  const closing = order.hasBottles ? closingBalance(draft.opening, draft.delivered, draft.collected, expected?.place ?? 0, expected?.placeOnSwap ?? 0) : 0;
  const tone = balanceTone(closing);
  const openingTone = balanceTone(draft.opening);
  const deliveredNote = deliveredWords(expected, draft.delivered, draft.collected);
  const collectOnly = !!expected && expected.deliver === 0;
  /* v89 — the office, 30 September: "for new rental customers we're not
     doing an exchange, we're just simply dropping off the bottles and the
     dispenser, so there shouldn't be a section to select how many were
     collected." Where the office asked for nothing back, the count is not
     asked for. A first delivery (it carries the dispenser) never has one;
     any other delivery-only order keeps a quiet way to record empties a
     customer hands over anyway. */
  const nothingToCollect = !!expected && expected.deliver > 0 && expected.collect === 0;
  const firstDelivery = nothingToCollect && draft.items.some((i) => /^Dispenser\b/i.test(i.productName));
  const askCollected = !nothingToCollect || draft.collected > 0 || (collectAnyway && !firstDelivery);
  const countsMessage = countsProblem({ hasBottles: order.hasBottles, collectOnly, delivered: draft.delivered, collected: draft.collected })
    ?? goodsProblem({ hasBottles: order.hasBottles, items: draft.items });
  /* v111: goods handed over short — the office is told and settles it. */
  const shortGoods = draft.items.filter((i) => !i.bottles && typeof i.ordered === 'number' && i.qty < i.ordered);
  const fulfilBlocked = countsMessage !== null;
  const serviceUnanswered = !!order.dispenserServiceDue && draft.serviced === null;
  /* Ops v148: a faulty dispenser collected — was a working one left? */
  const faultyUnanswered = order.kind === 'rental' && draft.faulty && draft.faultySwapped === null;
  const payAmount = Number(String(draft.payAmount).replace(',', '.')) || 0;
  const toPay = toPayOf(order);
  /* v136 (the owner, 18 October): money taken by card or in cash needs its receipt — a photo or a screenshot of
     the slip; for a card, the card machine may email it to the office instead. EFT is the bank's to confirm. */
  const receiptMissing = payAmount > 0 && (draft.payMethod === 'Card' ? !draft.payReceipt && !draft.payReceiptEmailed
    : draft.payMethod === 'Cash' ? !draft.payReceipt : false);

  function onPhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    void shrinkPhoto(f).then((photo) => draft.patch({ photo }));
  }
  function onReceiptPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    void shrinkPhoto(f).then((payReceipt) => draft.patch({ payReceipt, payReceiptEmailed: false }));
  }

  return (
    <div className="screen">
      <div className="card">
        <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>
          {order.reference} · {order.typeLabel}
        </div>
        <div style={{ font: '600 17px/1.3 Inter', color: 'var(--pf-ink)', marginTop: 5 }}>{customer.name}</div>
        <div style={{ font: '400 13px/1.45 Inter', color: 'var(--pf-ink-2)', marginTop: 4 }}>{customer.address}</div>
      </div>

      <div className="card stack--lg" style={{ display: 'flex', flexDirection: 'column' }}>
        {/* v111: goods are what to hand over, not a bottle quota. */}
        {/* v112: a refill customer has no monthly quota — the visit's own bottles,
            or, on a collection, the empties the driver fetches from them. */}
        <div className="kicker">{!order.hasBottles ? 'What to hand over'
          : order.kind !== 'refill' ? labelQuota
          : order.bottlesExpected && order.bottlesExpected.deliver === 0 ? 'Empties to collect from the customer' : 'Bottles on this visit'}</div>
        {draft.items.map((item, ix) => {
          const ordered = typeof item.ordered === 'number' ? item.ordered : item.qty;
          const short = !item.bottles && item.qty < ordered;
          return (
            <div key={item.id ?? `${ix}-${item.productName}`} className="row row--between" data-testid="fulfil-line" data-short={short ? 'yes' : 'no'}
              style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 12, gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              {/* The name keeps the width it needs; on a phone the count drops below it. */}
              <div style={{ minWidth: 0, flex: '1 1 190px' }}>
                <div style={{ font: '500 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{item.productName}</div>
                {item.bottles ? (
                  <div style={{ font: '400 12px/1.45 Inter', color: 'var(--pf-muted)', marginTop: 2 }}>Ordered {ordered} · count them under {labelBottles} below</div>
                ) : short ? (
                  <div data-testid="line-short" style={{ font: '500 12px/1.45 Inter', color: 'var(--pf-amber-ink)', marginTop: 2 }}>
                    {item.qty} of {ordered} handed over · {ordered - item.qty} short. The office is told and settles it.
                  </div>
                ) : (
                  <div style={{ font: '400 12px/1.45 Inter', color: 'var(--pf-muted)', marginTop: 2 }}>Ordered {ordered} · lower it if fewer were handed over</div>
                )}
              </div>
              {item.bottles ? (
                <div style={{ flexShrink: 0, font: '600 20px Inter', color: 'var(--pf-ink)' }}>× {ordered}</div>
              ) : (
                <div className="row" style={{ flexShrink: 0, marginLeft: 'auto' }}>
                  <button className="stepper-btn" aria-label={`One fewer ${item.productName}`} data-testid="line-minus"
                    disabled={item.qty <= 0} onClick={() => draft.setItemQty(ix, item.qty - 1)}>−</button>
                  {/* Typed as well as stepped: 580 of 600 is not twenty taps. */}
                  <input data-testid="line-count" className="input" inputMode="numeric" aria-label={`${item.productName} handed over`}
                    value={String(item.qty)} onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => draft.setItemQty(ix, Number(e.target.value.replace(/\D/g, '')) || 0)}
                    style={{ width: 64, textAlign: 'center', font: '600 18px Inter', padding: '6px 4px', color: short ? 'var(--pf-amber-ink)' : 'var(--pf-ink)' }} />
                  <button className="stepper-btn" aria-label={`One more ${item.productName}`} data-testid="line-plus"
                    disabled={item.qty >= ordered} onClick={() => draft.setItemQty(ix, item.qty + 1)}>+</button>
                </div>
              )}
            </div>
          );
        })}
        {shortGoods.length > 0 && (
          <div data-testid="short-summary" style={{ border: '1px solid var(--pf-amber-line)', background: 'var(--pf-amber-bg)', borderRadius: 8, padding: '10px 12px', font: '500 13px/1.45 Inter', color: 'var(--pf-amber-ink)' }}>
            Short delivery: {shortGoods.map((i) => `${i.qty} of ${i.ordered} ${i.productName}`).join(' · ')}. The customer signs for what was handed over; say why in the notes.
          </div>
        )}
        {draft.items.length === 0 && <div className="muted-text">No line items on this order.</div>}
      </div>

      {draft.extras.length > 0 && (
        <div className="card stack--lg" data-testid="visit-packs-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div>
            <div className="kicker">Packs of water with this visit</div>
            <div className="muted-text" style={{ marginTop: 6 }}>The customer signs for both at once.</div>
          </div>
          {draft.extras.map((x, e) => x.items.map((item, ix) => {
            const ordered = typeof item.ordered === 'number' ? item.ordered : item.qty;
            const short = item.qty < ordered;
            return (
              <div key={`${x.orderId}-${ix}`} className="row row--between" data-testid="pack-line"
                style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 12, gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0, flex: '1 1 190px' }}>
                  <div style={{ font: '500 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{item.productName}</div>
                  <div style={{ font: short ? '500 12px/1.45 Inter' : '400 12px/1.45 Inter', color: short ? 'var(--pf-amber-ink)' : 'var(--pf-muted)', marginTop: 2 }}>
                    {short ? `${item.qty} of ${ordered} handed over · ${ordered - item.qty} short` : `Ordered ${ordered} · ${x.reference}`}
                  </div>
                </div>
                <div className="row" style={{ flexShrink: 0, marginLeft: 'auto' }}>
                  <button className="stepper-btn" aria-label={`One fewer ${item.productName}`} disabled={item.qty <= 0}
                    onClick={() => draft.setExtraQty(e, ix, item.qty - 1)}>−</button>
                  <input className="input" inputMode="numeric" aria-label={`${item.productName} handed over`} data-testid="pack-count"
                    value={String(item.qty)} onFocus={(ev) => ev.currentTarget.select()}
                    onChange={(ev) => draft.setExtraQty(e, ix, Number(ev.target.value.replace(/\D/g, '')) || 0)}
                    style={{ width: 64, textAlign: 'center', font: '600 18px Inter', padding: '6px 4px', color: short ? 'var(--pf-amber-ink)' : 'var(--pf-ink)' }} />
                  <button className="stepper-btn" aria-label={`One more ${item.productName}`} disabled={item.qty >= ordered}
                    onClick={() => draft.setExtraQty(e, ix, item.qty + 1)}>+</button>
                </div>
              </div>
            );
          }))}
          {draft.extras.some((x) => x.items.every((i) => i.qty === 0)) && (
            <div className="muted-text" data-testid="packs-left-open">Packs at nought stay open on your list: use Couldn't deliver on them, with the reason.</div>
          )}
        </div>
      )}

      {order.dispenserServiceDue && (
        <div className="card stack" data-testid="dispenser-service-card">
          <div className="row row--between" style={{ alignItems: 'baseline' }}>
            <div className="kicker">Dispenser service</div>
            <span className="chip chip--service">Due</span>
          </div>
          <div style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)' }}>
            The free dispenser service is due on this rental. Service the dispenser, then say whether it was done.
          </div>
          <div className="choice-pair" role="group" aria-label="Was the dispenser serviced?">
            <button
              type="button"
              className={draft.serviced === true ? 'btn btn-primary' : 'btn-outline-action btn'}
              aria-pressed={draft.serviced === true}
              onClick={() => draft.patch({ serviced: true })}
            >
              Serviced
            </button>
            <button
              type="button"
              className={draft.serviced === false ? 'btn btn-primary' : 'btn-outline-action btn'}
              aria-pressed={draft.serviced === false}
              onClick={() => draft.patch({ serviced: false })}
            >
              Not done
            </button>
          </div>
          {draft.serviced === false && (
            <div className="muted-text">The office keeps it due, and it comes with next month's exchange. Say why in the notes.</div>
          )}
        </div>
      )}

      {order.kind === 'rental' && (
        <div className="card stack" data-testid="faulty-dispenser-card">
          <button type="button" data-testid="faulty-dispenser" aria-pressed={draft.faulty}
            className={draft.faulty ? 'btn btn-primary' : 'btn-outline-action btn'}
            onClick={() => draft.patch(draft.faulty ? { faulty: false, faultyFault: '', faultySwapped: null } : { faulty: true })}>
            Faulty dispenser collected
          </button>
          {draft.faulty && (
            <>
              <label className="field">
                <span className="kicker">Fault</span>
                <input className="input" maxLength={500} value={draft.faultyFault} data-testid="faulty-fault"
                  onChange={(e) => draft.patch({ faultyFault: e.target.value })} />
              </label>
              <div className="kicker">Working one left?</div>
              <div className="choice-pair" role="group" aria-label="Working one left?">
                <button type="button" data-testid="faulty-swapped-yes" aria-pressed={draft.faultySwapped === true}
                  className={draft.faultySwapped === true ? 'btn btn-primary' : 'btn-outline-action btn'}
                  onClick={() => draft.patch({ faultySwapped: true })}>Yes</button>
                <button type="button" data-testid="faulty-swapped-no" aria-pressed={draft.faultySwapped === false}
                  className={draft.faultySwapped === false ? 'btn btn-primary' : 'btn-outline-action btn'}
                  onClick={() => draft.patch({ faultySwapped: false })}>No</button>
              </div>
            </>
          )}
        </div>
      )}

      {order.hasBottles && (
        <div className="card stack--lg">
          <div>
            <div className="kicker">{labelBottles}</div>
          </div>
          <div className="row row--between" style={{ background: 'var(--pf-inset)', borderRadius: 8, padding: '12px 14px' }}>
            <div style={{ font: '500 13px Inter', color: 'var(--pf-ink-2)' }}>Opening position</div>
            <div style={{ font: '600 15px Inter', color: openingTone === 'brand' ? 'var(--pf-brand)' : openingTone === 'red' ? 'var(--pf-red-ink)' : 'var(--pf-green-ink)' }}>
              {balanceShort(draft.opening)}
            </div>
          </div>
          <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 12 }}>
            <div>
              <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)' }}>{labelDelivered}</div>
              {expected && <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)', marginTop: 2 }}>Office asked for {expected.deliver}</div>}
              {deliveredNote && (
                <div data-testid="delivered-note" style={{ font: '500 12px/1.45 Inter', color: 'var(--pf-ink-2)', marginTop: 4, maxWidth: 360 }}>{deliveredNote}</div>
              )}
            </div>
            <div className="row" style={{ flexShrink: 0 }}>
              <button className="stepper-btn" onClick={() => draft.patch({ delivered: Math.max(0, draft.delivered - 1) })}>−</button>
              <div style={{ minWidth: 38, textAlign: 'center', font: '600 19px Inter', color: 'var(--pf-ink)' }}>{draft.delivered}</div>
              <button className="stepper-btn" onClick={() => draft.patch({ delivered: draft.delivered + 1 })}>+</button>
            </div>
          </div>
          {askCollected ? (
          <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 12 }} data-testid="collected-row">
            <div>
              <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)' }}>{labelCollected}</div>
              {expected && <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)', marginTop: 2 }}>Office asked for {expected.collect}</div>}
            </div>
            <div className="row" style={{ flexShrink: 0 }}>
              <button className="stepper-btn" onClick={() => draft.patch({ collected: Math.max(0, draft.collected - 1) })}>−</button>
              <div style={{ minWidth: 38, textAlign: 'center', font: '600 19px Inter', color: 'var(--pf-ink)' }}>{draft.collected}</div>
              <button className="stepper-btn" onClick={() => draft.patch({ collected: draft.collected + 1 })}>+</button>
            </div>
          </div>
          ) : (
          <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 12, alignItems: 'center', gap: 12 }} data-testid="nothing-to-collect">
            <div>
              <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)' }}>Nothing to collect</div>
              <div style={{ font: '400 12px/1.45 Inter', color: 'var(--pf-muted)', marginTop: 2 }}>
                {firstDelivery
                  ? 'First delivery: drop off the bottles and the dispenser. This is their monthly water, not an exchange.'
                  : (expected?.place ?? 0) > 0
                    ? 'A delivery, not an exchange: the rental\'s own bottles go to the customer.'
                    : 'The office asked for delivery only.'}
              </div>
            </div>
            {!firstDelivery && (
              <button className="btn btn-ghost" style={{ flexShrink: 0 }} onClick={() => setCollectAnyway(true)} data-testid="collect-anyway">
                They handed back empties
              </button>
            )}
          </div>
          )}
          <div className={`balance-card balance-card--${tone}`}>
            <div style={{ font: '500 11px Inter', letterSpacing: '.1em', textTransform: 'uppercase', opacity: 0.75 }}>{labelBalance}</div>
            <div style={{ font: '700 26px Inter', marginTop: 6 }}>{closing > 0 ? `+${closing}` : String(closing)}</div>
            <div style={{ font: '500 14px/1.4 Inter', marginTop: 4 }}>{balanceText(closing)}</div>
          </div>
        </div>
      )}

      <div className="card stack">
        <div className="kicker">{labelNotes}</div>
        <textarea className="textarea" rows={2} placeholder="Anything the office should know" value={draft.notes} onChange={(e) => draft.patch({ notes: e.target.value })} />
        <input ref={photoInputRef} type="file" accept="image/*" capture="environment" onChange={onPhotoPick} style={{ display: 'none' }} />
        <button className="btn-outline-action btn" onClick={() => { keepDraftNow(); photoInputRef.current?.click(); }}>
          {draft.photo ? 'Retake delivery photo' : 'Take delivery photo (optional)'}
        </button>
        {draft.photo && (
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div role="img" aria-label="Delivery photo" style={{ width: 92, height: 92, borderRadius: 6, backgroundImage: `url("${draft.photo}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
            <button className="btn-danger-outline btn" onClick={() => draft.patch({ photo: null })}>Remove photo</button>
          </div>
        )}
        <div className="muted-text">Optional.</div>
      </div>

      {/* Money taken at the door. Most accounts are invoiced monthly and this stays empty;
          a cash sale or a card payment at the door is recorded here and lands on the
          customer's account in the office against this order. */}
      <div className="card stack">
        <div className="kicker">Money taken at the door</div>
        <ToPayCard order={order} testid="fulfil-to-pay" />
        {toPay?.state === 'due' && toPay.due > 0 && Number(String(draft.payAmount).replace(',', '.')) !== toPay.due && (
          <button type="button" className="btn-outline-action btn" data-testid="pay-take-due"
            onClick={() => draft.patch({ payAmount: toPay.due.toFixed(2), payReference: draft.payReference || toPay.invoice })}>
            {`Taken in full: ${randText(toPay.due)}`}
          </button>
        )}
        <div className="muted-text">Leave empty if nothing was paid.</div>
        <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input"
            inputMode="decimal"
            aria-label="Amount taken"
            placeholder="R 0.00"
            value={draft.payAmount}
            onChange={(e) => draft.patch({ payAmount: e.target.value.replace(/[^\d.,]/g, '') })}
            style={{ width: 130 }}
          />
          <div className="seg" role="group" aria-label="How it was paid">
            {PAYMENT_METHODS.map((m) => (
              <button key={m} type="button" className={`seg-btn${draft.payMethod === m ? ' active' : ''}`} aria-pressed={draft.payMethod === m} onClick={() => draft.patch({ payMethod: m })}>
                {m}
              </button>
            ))}
          </div>
        </div>
        {payAmount > 0 && (
          <input
            className="input"
            aria-label="Receipt or reference"
            placeholder={draft.payMethod === 'Cash' ? 'Receipt number (optional)' : 'Reference on the slip or the transfer'}
            value={draft.payReference}
            onChange={(e) => draft.patch({ payReference: e.target.value })}
          />
        )}
        {payAmount > 0 && draft.payMethod !== 'EFT' && (
          <div className="stack" data-testid="pay-receipt">
            <input ref={receiptCameraRef} type="file" accept="image/*" capture="environment" onChange={onReceiptPick} style={{ display: 'none' }}
              aria-label="Receipt photo" data-testid="pay-receipt-camera-input" />
            <input ref={receiptInputRef} type="file" accept="image/*" onChange={onReceiptPick} style={{ display: 'none' }} aria-label="Receipt screenshot"
              data-testid="pay-receipt-file-input" />
            {draft.payReceipt ? (
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div role="img" aria-label="Receipt" style={{ width: 92, height: 92, borderRadius: 6, backgroundImage: `url("${draft.payReceipt}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
                <button className="btn-danger-outline btn" onClick={() => draft.patch({ payReceipt: null })}>Remove receipt</button>
              </div>
            ) : (
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <button className="btn-outline-action btn" data-testid="pay-receipt-photo" onClick={() => { keepDraftNow(); receiptCameraRef.current?.click(); }}>Take a photo of the receipt</button>
                <button className="btn-outline-action btn" data-testid="pay-receipt-add" onClick={() => { keepDraftNow(); receiptInputRef.current?.click(); }}>Choose a screenshot</button>
              </div>
            )}
            {draft.payMethod === 'Card' && !draft.payReceipt && (
              <label className="row" style={{ alignItems: 'center', gap: 8, font: '500 13px/1.4 Inter' }}>
                <input type="checkbox" data-testid="pay-receipt-emailed" checked={draft.payReceiptEmailed} onChange={(e) => draft.patch({ payReceiptEmailed: e.target.checked })} />
                The card machine emailed it to the office
              </label>
            )}
          </div>
        )}
      </div>

      {fulfilBlocked && (
        <div style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
          {countsMessage}
        </div>
      )}
      {serviceUnanswered && (
        <div style={{ border: '1px solid var(--pf-amber-line)', background: 'var(--pf-amber-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-amber-ink)' }}>
          Say whether the dispenser was serviced before continuing.
        </div>
      )}
      {lockedUntil(order) && <RescheduledNote day={lockedUntil(order)!} why={order.opensWhy} />}
      {receiptMissing && (
        <div data-testid="pay-receipt-needed" style={{ border: '1px solid var(--pf-amber-line)', background: 'var(--pf-amber-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-amber-ink)' }}>
          Add the receipt: it is required for card and cash.
        </div>
      )}
      <button className="btn btn-primary" disabled={serviceUnanswered || faultyUnanswered || fulfilBlocked || receiptMissing || !!lockedUntil(order)} onClick={() => navigate(`/sign/${order.id}`)}>
        Continue to signatures
      </button>
      {/* v96: nobody at the gate, not let in … back to the office, with the reason. */}
      {(order.status === 'pending' || order.status === 'in_progress') && !lockedUntil(order) && (
        <button className="btn btn-danger-outline" style={{ width: '100%' }} onClick={() => navigate(`/customer/${order.id}#couldnt`)} data-testid="fulfil-not-delivered">
          Couldn't deliver
        </button>
      )}
    </div>
  );
}
