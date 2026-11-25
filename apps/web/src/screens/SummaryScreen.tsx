import { useCallback, useEffect, useState } from 'react';
import { randText } from '@puriflow/shared';
import { useNavigate, useParams } from 'react-router-dom';
import { balanceNumberLabel, balanceText, balanceTone, handedOverWords, packsWords } from '@puriflow/shared';
import type { Customer, Delivery, DriverCustomer, Order, TechnicianCategory } from '@puriflow/shared';
import { technicianPath, TECHNICIAN_SUMMARY_LIST_LABEL } from '@puriflow/shared';
import { useHeader } from '../state/chromeStore';
import { getOrderDetail, getRound, sendDeliveryEmail, type EmailTarget } from '../api/endpoints';
import { NoteEmailCard } from '../components/NoteEmailCard';
import { useAuthStore } from '../state/authStore';
import { loadWithCopy } from '../state/offlineCopy';

export function SummaryScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.driver?.role);

  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [nextStopOrderId, setNextStopOrderId] = useState<string | null>(null);
  const [emailTo, setEmailTo] = useState<EmailTarget | undefined>(undefined);

  useHeader('Delivery summary', customer?.name ?? '');

  useEffect(() => {
    if (!orderId) return;
    loadWithCopy(`order:${orderId}`, () => getOrderDetail(orderId)).then(({ data: r }) => {
      setOrder(r.order);
      setCustomer(r.customer);
      setDelivery(r.delivery);
      setEmailTo(r.emailTo);
    }).catch(() => undefined);
    // "Next stop" is a rental-round concept — technicians have their own flat list with no
    // round ordering, so there's nothing to fetch here for that role.
    if (role !== 'driver') return;
    getRound().then((r) => {
      for (const area of r.areas) {
        const next = area.stops.find((s) => s.order.status !== 'completed');
        if (next) {
          setNextStopOrderId(next.order.id);
          return;
        }
      }
      setNextStopOrderId(null);
    });
  }, [orderId, role]);

  /* v134: while the signed note is going to the customer by itself. */
  const recheckEmail = useCallback(async () => {
    if (!orderId) return;
    const r = await getOrderDetail(orderId);
    setDelivery(r.delivery);
    setEmailTo(r.emailTo);
  }, [orderId]);

  if (!order || !customer) return <div className="screen" />;

  const backPath = technicianPath(order.category);
  const backLabel = TECHNICIAN_SUMMARY_LIST_LABEL[order.category as TechnicianCategory] ?? 'Back to run sheet';

  if (!delivery) {
    return (
      <div className="screen">
        <div className="card" style={{ borderLeft: '3px solid var(--pf-amber-ink)' }}>
          <div style={{ font: '600 16px Inter', color: 'var(--pf-amber-ink)' }}>Queued for sync</div>
          <div className="muted-text" style={{ marginTop: 8 }}>
            This delivery was saved on your device and will complete automatically once you're back online.
          </div>
        </div>
        <button className="btn btn-secondary" onClick={() => navigate(backPath)}>{backLabel}</button>
      </div>
    );
  }

  const tone = balanceTone(delivery.bottlesClosing);
  const recFields = [
    { label: 'Order type', value: order.typeLabel },
    /* v111: what was handed over — "580 of 600" when short. */
    { label: 'Handed over', value: order.items.map((i) => `${handedOverWords(i.qtyDelivered, i.qtyOrdered)} × ${i.productName}`).join(', ') },
    /* v112 (BW-09): Branded Water in packs of 24 as well. */
    ...(order.category === 'branded_water'
      ? [{ label: 'In packs', value: order.items.map((i) => packsWords(i.qtyDelivered ?? i.qtyOrdered)).join(', ') }] : []),
    { label: 'Bottles delivered', value: order.hasBottles ? String(delivery.bottlesDelivered) : 'Not applicable' },
    { label: 'Empties collected', value: order.hasBottles ? String(delivery.bottlesCollected) : 'Not applicable' },
    { label: 'Amount collected', value: delivery.payment ? `${randText(delivery.payment.amount)} · ${delivery.payment.method}${delivery.payment.reference ? ` · ${delivery.payment.reference}` : ''}` : 'None — invoiced monthly' },
    { label: role === 'technician' ? 'Technician' : 'Driver', value: `${delivery.driverIdNumber ? `Employee ${delivery.driverIdNumber}` : ''}`.trim() || '—' },
    { label: 'Vehicle', value: delivery.vehicleRegistration ?? 'Not applicable' },
    { label: 'Date and time', value: new Date(delivery.completedAt).toLocaleString('en-ZA') },
    { label: 'Delivery photo', value: delivery.photo ? 'Attached to this record' : 'None taken' },
    ...(delivery.dispenserServiced === true || delivery.dispenserServiced === false
      ? [{ label: 'Dispenser service', value: delivery.dispenserServiced ? 'Serviced' : 'Not done — still due' }]
      : []),
    ...(delivery.faultyDispenser
      ? [{ label: 'Faulty dispenser', value: `Collected for the workshop${delivery.faultyDispenser.swapped ? ', a working one left' : ''}` }]
      : []),
    { label: 'Notes', value: delivery.notes || 'None' }
  ];

  return (
    <div className="screen">
      <div className="card" style={{ borderLeft: '3px solid var(--pf-green)' }}>
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>{order.reference}</div>
            <div style={{ font: '600 18px/1.3 Inter', color: 'var(--pf-ink)', marginTop: 5 }}>{customer.name}</div>
          </div>
          <span className="chip chip--completed">Completed</span>
        </div>
        <div style={{ font: '400 13px/1.45 Inter', color: 'var(--pf-ink-2)', marginTop: 8 }}>{customer.address}</div>
        <div className="muted-text" style={{ marginTop: 10 }}>This record is locked.</div>
      </div>

      <div className="card stack--sm">
        {recFields.map((f) => (
          <div key={f.label} className="row row--between" style={{ alignItems: 'baseline', borderBottom: '1px solid var(--pf-hairline)', paddingBottom: 9 }}>
            <div style={{ font: '500 12px Inter', letterSpacing: '.04em', color: 'var(--pf-muted)', flexShrink: 0 }}>{f.label}</div>
            <div style={{ font: '500 14px/1.4 Inter', color: 'var(--pf-ink)', textAlign: 'right' }}>{f.value}</div>
          </div>
        ))}
        {order.hasBottles && (
          <div className={`balance-card balance-card--${tone}`} style={{ marginTop: 4 }}>
            <div style={{ font: '500 11px Inter', letterSpacing: '.1em', textTransform: 'uppercase', opacity: 0.75 }}>Closing bottle balance</div>
            <div style={{ font: '700 22px Inter', marginTop: 4 }}>{balanceNumberLabel(delivery.bottlesClosing)}</div>
            <div style={{ font: '500 13px/1.4 Inter', marginTop: 2 }}>{balanceText(delivery.bottlesClosing)}</div>
          </div>
        )}
      </div>

      <div className="card" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
        <div>
          <div className="kicker">Customer signature</div>
          <div data-sig="" role="img" aria-label="Customer signature" style={{ width: '100%', height: 96, marginTop: 6, backgroundImage: `url("${delivery.customerSignature}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left center' }} />
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink)', borderTop: '1px solid var(--pf-border)', paddingTop: 6 }}>{delivery.signeeName}</div>
        </div>
        <div>
          <div className="kicker">Driver signature</div>
          <div data-sig="" role="img" aria-label="Driver signature" style={{ width: '100%', height: 96, marginTop: 6, backgroundImage: `url("${delivery.driverSignature}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left center' }} />
        </div>
      </div>

      {delivery.photo && (
        <div className="card">
          <div className="kicker">Delivery photograph</div>
          <div role="img" aria-label="Delivery photograph" style={{ width: '100%', height: 240, marginTop: 10, borderRadius: 8, border: '1px solid var(--pf-border)', backgroundImage: `url("${delivery.photo}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
        </div>
      )}

      <NoteEmailCard
        key={delivery.id}
        title="Delivery note"
        openLabel="Open delivery note"
        onOpen={() => navigate(`/note/${order.id}`)}
        noun="delivery note"
        emailLabel="Email note to customer"
        customerName={customer.name}
        target={emailTo}
        alreadySentTo={delivery.emailSentTo}
        send={(to) => sendDeliveryEmail(delivery.id, to)}
        onRecheck={recheckEmail}
      />

      <button
        className="btn btn-secondary"
        onClick={() => (nextStopOrderId ? navigate(`/customer/${nextStopOrderId}`) : navigate(backPath))}
      >
        {nextStopOrderId ? 'Next stop' : backLabel}
      </button>
    </div>
  );
}
