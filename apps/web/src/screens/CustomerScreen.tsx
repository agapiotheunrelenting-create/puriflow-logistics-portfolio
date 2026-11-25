import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { balanceShort, balanceText, balanceTone, googleMapsUrl, numText, notDeliveredLabel, notesShown, opensWords, packsWithVisit, wazeUrl, waterTypeLabel, TECHNICIAN_SUMMARY_LABEL } from '@puriflow/shared';
import type { Customer, DriverCustomer, Order, TechnicianCategory } from '@puriflow/shared';
import { useHeader } from '../state/chromeStore';
import { useAppStore } from '../state/appStore';
import { useAuthStore } from '../state/authStore';
import { getOrderDetail, getOrdersByKind } from '../api/endpoints';
import { orderDisplayStatus, StatusChip } from '../components/StatusChip';
import { OfflineNote, WaitingChip } from '../components/OfflineNote';
import { loadWithCopy } from '../state/offlineCopy';
import { notDeliveredWaiting, usePendingCompletions } from '../state/offlineQueue';
import { NotDeliveredSheet } from '../components/NotDeliveredSheet';
import { roleHomePath } from '../components/ProtectedRoute';
import { lockedUntil, RescheduledNote } from '../components/Rescheduled';
import { handledByOther, HandledByLine } from '../components/HandledBy';

import { noteRecentJob } from '../state/recentJobs';
import { ToPayCard } from '../components/ToPayCard';
export function CustomerScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const navApp = useAppStore((s) => s.navApp);
  const role = useAuthStore((s) => s.driver?.role);
  const meId = useAuthStore((s) => s.driver?.id);

  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  /* v185 (Ops Part 3 §11): the packs of water riding this refill visit — one
     stop, so what to load is read here, before setting off, not only on the
     fulfil screen. */
  const [packs, setPacks] = useState<Order[]>([]);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [failed, setFailed] = useState('');
  /* v96: "Couldn't deliver" — the reasons open in place. */
  const location = useLocation();
  const [asking, setAsking] = useState(() => location.hash === '#couldnt');
  const [queuedNd, setQueuedNd] = useState(false);
  /* Its completion is on this phone, waiting for signal: not a second time. */
  /* G1 (Stage C round 2): a "couldn't deliver" waiting does not stop a delivery after all (the delivery overtakes it). */
  const waiting = usePendingCompletions((s) => (orderId ? s.pending.some((p) => p.orderId === orderId && !p.refused && p.kind !== 'not-delivered') : false));

  useEffect(() => {
    if (!orderId) return;
    loadWithCopy(`order:${orderId}`, () => getOrderDetail(orderId)).then(({ data: r, asOf: at }) => {
      setOrder(r.order);
      setCustomer(r.customer);
      setAsOf(at);
      /* v185: the packs that go with this visit, from the Refills list (the
         phone's copy with no signal), exactly as the fulfil screen reads them. */
      if (r.order.kind === 'refill' && r.order.hasBottles && r.order.status !== 'completed') {
        void loadWithCopy('orders:refill:', () => getOrdersByKind('refill')).then(({ data }) => {
          setPacks(packsWithVisit(r.order, (data?.orders ?? []).map((x) => x.order)));
        }).catch(() => { /* no list and no copy: the fulfil screen still counts them */ });
      }
      /* v140: Home's Recently opened. */
      noteRecentJob(meId, { orderId, name: r.customer?.name ?? '', reference: r.order.reference, path: `/customer/${orderId}` });
    }).catch(() => setFailed('No signal, and this job is not saved on this phone yet. Open it again when there is signal.'));
    /* Said with no signal and still on the phone: shown as said. */
    void notDeliveredWaiting(orderId).then((p) => {
      if (!p) return;
      setQueuedNd(true);
      setOrder((o) => (o && o.status !== 'completed' ? { ...o, status: 'not_delivered', notDelivered: { reason: p.reason, label: notDeliveredLabel(p.reason), note: p.note ?? null, at: '', count: (o.attempts ?? 0) + 1 } } : o));
    });
  }, [orderId]);

  useHeader('Customer', customer?.name ?? '');

  if (!order || !customer) {
    return <div className="screen">{failed && <div className="card" data-testid="offline-empty"><div className="muted-text">{failed}</div></div>}</div>;
  }

  const status = orderDisplayStatus(order.status);
  const nd = order.status === 'not_delivered' ? order.notDelivered ?? null : null;
  /* v99: rescheduled to a later day — shown, not workable, until then. */
  const lockDay = lockedUntil(order);
  const canReport = role !== 'technician' && !waiting && !lockDay && (order.status === 'pending' || order.status === 'in_progress');
  const mapsUrl = googleMapsUrl(customer.address, customer.area);
  const wUrl = wazeUrl(customer.address, customer.area);
  const tone = balanceTone(customer.bottleBalance);

  return (
    <div className="screen">
      <OfflineNote asOf={asOf} what="this job" />
      {waiting && order.status !== 'completed' && (
        <div className="card" data-testid="job-waiting">
          <WaitingChip />
          <div className="muted-text" style={{ marginTop: 8 }}>
            Recorded and signed. It is sent by itself when there is signal.
          </div>
        </div>
      )}
      {nd && (
        <div className="card stack" data-testid="not-delivered-card" style={{ borderLeft: '3px solid var(--pf-red-line)' }}>
          <div className="row row--between" style={{ alignItems: 'baseline' }}>
            <div className="kicker">Not delivered</div>
            {queuedNd && <WaitingChip />}
          </div>
          <div style={{ font: '600 15px/1.4 Inter', color: 'var(--pf-red-ink)' }}>{nd.label}</div>
          {nd.note && <div style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)' }}>“{nd.note}”</div>}
          <div className="muted-text">
            {queuedNd
              ? 'Saved on this phone. It goes to the office by itself when there is signal.'
              : 'The office has been told. They will agree a new day with the customer and send it to you again.'}
          </div>
        </div>
      )}
      <div className="card">
        <div className="kicker">Delivery address</div>
        <div style={{ font: '600 19px/1.35 Inter', color: 'var(--pf-ink)', marginTop: 8 }}>{customer.address}</div>
        <div style={{ font: '600 13px Inter', color: 'var(--pf-blue-ink)', marginTop: 8, letterSpacing: '.02em', textTransform: 'uppercase' }} data-testid="customer-place">{customer.place || customer.area}</div>
        <div style={{ font: '500 11px Inter', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--pf-muted)', marginTop: 16 }}>Navigate with</div>
        <div className="row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={navApp !== 'waze' ? 'btn-outline-action' : undefined} style={navApp === 'waze' ? { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 8, font: '500 13px Inter', background: 'transparent', color: 'var(--pf-ink-2)', border: '1px solid var(--pf-hairline)' } : { display: 'inline-flex', alignItems: 'center' }}>
            Google Maps
          </a>
          <a href={wUrl} target="_blank" rel="noreferrer" className={navApp === 'waze' ? 'btn-outline-action' : undefined} style={navApp !== 'waze' ? { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 8, font: '500 13px Inter', background: 'transparent', color: 'var(--pf-ink-2)', border: '1px solid var(--pf-hairline)' } : { display: 'inline-flex', alignItems: 'center' }}>
            Waze
          </a>
        </div>
      </div>

      <div className="card">
        {[
          { label: 'Customer', value: customer.name },
          { label: 'Area', value: customer.place || customer.area },
          // Rental-account attributes (quota, water type, bottle position) don't apply to a
          // technician servicing a filter — that account belongs to the delivery round, not
          // to any particular job on it.
          ...(role === 'technician'
            ? []
            : [
                { label: 'Monthly quota', value: `${numText(customer.monthlyQuota, 0, 2)} × 18.9L` },
                { label: 'Water type', value: waterTypeLabel(customer.waterType) },
                { label: 'Bottle position', value: balanceShort(customer.bottleBalance) }
              ]),
          { label: 'Delivery notes', value: customer.deliveryNotes || 'None recorded' }
        ].map((f) => (
          <div key={f.label} className="row row--between" style={{ alignItems: 'baseline', borderBottom: '1px solid var(--pf-hairline)', paddingBottom: 10, marginBottom: 10 }}>
            <div style={{ font: '500 12px Inter', letterSpacing: '.04em', color: 'var(--pf-muted)', flexShrink: 0 }}>{f.label}</div>
            <div style={{ font: '500 14px/1.4 Inter', color: 'var(--pf-ink)', textAlign: 'right' }}>{f.value}</div>
          </div>
        ))}
        <div className="muted-text">Corrections go to the office.</div>
      </div>

      <div className="card" style={{ borderLeft: '3px solid var(--pf-green)' }}>
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>{order.reference}</div>
            <div style={{ font: '600 17px Inter', color: 'var(--pf-brand)', marginTop: 4 }}>{order.typeLabel}</div>
          </div>
          <StatusChip status={status} />
        </div>
        {handledByOther(order, meId) && <div style={{ marginTop: 8 }}><HandledByLine name={handledByOther(order, meId)!} /></div>}
        {order.items.map((i) => (
          <div key={i.id} className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 10, marginTop: 10 }}>
            <div style={{ font: '500 14px/1.4 Inter', color: 'var(--pf-ink)' }}>{i.productName}</div>
            <div style={{ font: '600 15px Inter', color: 'var(--pf-brand)', flexShrink: 0 }}>× {i.qtyOrdered}</div>
          </div>
        ))}
        {/* v185 (Ops Part 3 §11): the packs riding this visit — loaded with it,
            counted and signed with it on the fulfil screen. */}
        {packs.length > 0 && (
          <div data-testid="detail-visit-packs" style={{ background: 'var(--pf-inset)', borderRadius: 8, padding: '12px 14px', marginTop: 12 }}>
            <div className="kicker">Packs of water with this visit</div>
            {packs.map((p) => p.items.map((i) => (
              <div key={`${p.id}-${i.id}`} className="row row--between" style={{ marginTop: 8 }}>
                <div style={{ font: '500 14px/1.4 Inter', color: 'var(--pf-ink)' }}>
                  {i.productName}
                  <span style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}> · {p.reference}</span>
                </div>
                <div style={{ font: '600 15px Inter', color: 'var(--pf-brand)', flexShrink: 0 }}>× {i.qtyOrdered}</div>
              </div>
            )))}
          </div>
        )}
        {order.hasBottles && (
          <div style={{ background: 'var(--pf-inset)', borderRadius: 8, padding: '12px 14px', marginTop: 12 }}>
            <div className="kicker">Bottle position on arrival</div>
            <div style={{ font: '600 15px/1.4 Inter', marginTop: 6, color: tone === 'brand' ? 'var(--pf-brand)' : tone === 'red' ? 'var(--pf-red-ink)' : 'var(--pf-green-ink)' }}>
              {balanceText(customer.bottleBalance)}
            </div>
            {/* v99: a rental's first delivery is its monthly water, not an exchange. */}
            {(order.bottlesExpected?.place ?? 0) > 0 && order.status !== 'completed' && (
              <div data-testid="placement-note" style={{ font: '500 13px/1.45 Inter', color: 'var(--pf-ink-2)', marginTop: 6 }}>
                This visit delivers the rental's {order.bottlesExpected!.place} {order.bottlesExpected!.place === 1 ? 'bottle' : 'bottles'}: the customer
                keeps {order.bottlesExpected!.place === 1 ? 'it' : 'them'} as part of the rental, so nothing is owed for {order.bottlesExpected!.place === 1 ? 'it' : 'them'}.
              </div>
            )}
          </div>
        )}
        {/* Release 13: what the customer has to pay, large — never only in the notes. Stage C (S9): not once the order is
            done (the money was taken, or not, at the door; the phone no longer hears from the office about it). */}
        {order.status !== 'completed' && <ToPayCard order={order} testid={`to-pay-${order.reference}`} style={{ marginTop: 12 }} />}
        {notesShown(order) && <div data-testid="order-notes" style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)', marginTop: 12 }}>{notesShown(order)}</div>}
        {lockDay && <div style={{ marginTop: 12 }}><RescheduledNote day={lockDay} why={order.opensWhy} /></div>}
        {role === 'technician' ? (
          <button
            className="btn btn-primary"
            style={{ marginTop: 12 }}
            onClick={() => navigate(order.status === 'completed' ? `/jobcard-summary/${order.id}` : `/jobcard/${order.id}`)}
          >
            {order.status === 'completed' ? `Open ${TECHNICIAN_SUMMARY_LABEL[(order.category ?? 'filter_service') as TechnicianCategory].toLowerCase()}` : lockDay ? 'View the job card' : 'Open job card'}
          </button>
        ) : (
          <>
          <button
            className="btn btn-primary"
            style={{ marginTop: 12 }}
            disabled={(waiting && order.status !== 'completed') || !!lockDay}
            data-testid="fulfil-open"
            onClick={() => navigate(order.status === 'completed' ? `/summary/${order.id}` : `/fulfil/${order.id}`)}
          >
            {order.status === 'completed' ? 'Open delivery summary' : lockDay ? opensWords(lockDay) : waiting ? 'Waiting to send' : nd ? 'Deliver after all' : 'Fulfil this order'}
          </button>
          {canReport && !asking && (
            <button className="btn btn-danger-outline" style={{ marginTop: 10, width: '100%' }} onClick={() => setAsking(true)} data-testid="not-delivered-open">
              Couldn't deliver
            </button>
          )}
          </>
        )}
      </div>

      {asking && canReport && (
        <NotDeliveredSheet
          orderId={order.id}
          customerName={customer.name}
          kind={order.kind}
          onCancel={() => setAsking(false)}
          onDone={(r) => {
            setAsking(false);
            setQueuedNd(r.queued);
            setOrder({
              ...order,
              status: 'not_delivered',
              notDelivered: { reason: r.reason, label: notDeliveredLabel(r.reason), note: r.note, at: new Date().toISOString(), count: (order.attempts ?? 0) + 1 }
            });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {/* The office, 1 October: "Replace view customer history with a back to
          home page button". Home is the person's own: Home for a driver, the
          day's jobs for a technician. */}
      <button className="btn btn-secondary" data-testid="stop-back-home" onClick={() => navigate(role ? roleHomePath(role) : '/')}>
        Back to home
      </button>
    </div>
  );
}
