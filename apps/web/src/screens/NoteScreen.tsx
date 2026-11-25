import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { balanceNumberLabel, balanceText, handedOverWords, packsWords } from '@puriflow/shared';
import { CompanyBlock } from '../components/CompanyBlock';
import type { Customer, Delivery, DriverCustomer, Order } from '@puriflow/shared';
import { getOrderDetail } from '../api/endpoints';

export function NoteScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  const [delivery, setDelivery] = useState<Delivery | null>(null);

  useEffect(() => {
    if (!orderId) return;
    getOrderDetail(orderId).then((r) => {
      setOrder(r.order);
      setCustomer(r.customer);
      setDelivery(r.delivery);
    });
  }, [orderId]);

  if (!order || !customer || !delivery) return null;
  const differs = order.items.some((i) => i.qtyDelivered !== null && i.qtyDelivered !== undefined && i.qtyDelivered !== i.qtyOrdered);
  /* v112 (BW-09): Branded Water is counted in packs of 24 as well as bottles. */
  const inPacks = order.category === 'branded_water';

  return (
    <div data-theme="light" style={{ padding: 16, background: 'var(--pf-desk)', minHeight: '100%' }}>
      <div className="row no-print" style={{ marginBottom: 14 }}>
        <button className="btn-ghost btn" onClick={() => navigate(-1)}>‹ Back</button>
        <button className="btn btn-primary" style={{ width: 'auto', minHeight: 44, padding: '0 16px' }} onClick={() => window.print()}>
          Print / save PDF
        </button>
      </div>
      <div className="note-sheet">
        <div className="row row--between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <img src="/assets/wordmark.png" alt="Puriflow" style={{ height: 34, width: 'auto' }} />
          <div style={{ textAlign: 'right' }}>
            <div style={{ font: '600 13px Inter', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--pf-brand)' }}>Delivery note</div>
            <div style={{ font: '600 16px Inter', color: 'var(--pf-ink)', marginTop: 4 }}>{order.reference}</div>
            <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)', marginTop: 2 }}>{new Date(delivery.completedAt).toLocaleString('en-ZA')}</div>
          </div>
        </div>
        {/* v112 (PROD-03), v113 (DOC-01): who the note is from — the spec's block. */}
        <CompanyBlock />
        <div style={{ height: 2, background: 'linear-gradient(90deg,#0C4265,#41A0D0 55%,#84BF3F)' }} />

        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))' }}>
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>Delivered to</div>
            <div style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)', marginTop: 6 }}>{customer.name}</div>
            <div style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)', marginTop: 4 }}>{customer.address}</div>
            <div style={{ font: '400 13px Inter', color: 'var(--pf-ink-2)', marginTop: 4 }}>{customer.place || customer.area}</div>
          </div>
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>Delivered by</div>
            <div style={{ font: '600 15px Inter', color: 'var(--pf-ink)', marginTop: 6 }}>Employee {delivery.driverIdNumber}</div>
            {delivery.vehicleRegistration && (
              <div style={{ font: '400 13px Inter', color: 'var(--pf-ink-2)', marginTop: 4 }}>Vehicle {delivery.vehicleRegistration}</div>
            )}
            <div style={{ font: '400 13px Inter', color: 'var(--pf-ink-2)', marginTop: 4 }}>{order.typeLabel}</div>
          </div>
        </div>

        {/* v111: what was handed over. Where a line differs from the order, both are shown,
            so the note the customer signs says "580 of 600". */}
        <table className="note-table" data-testid="note-lines">
          <thead>
            <tr>
              <th>Description</th>
              {differs && <th style={{ textAlign: 'right' }}>Ordered</th>}
              <th style={{ textAlign: 'right' }}>{differs ? 'Handed over' : 'Qty'}</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={i.id}>
                <td>
                  {i.productName}
                  {inPacks && (
                    <div data-testid="note-packs" style={{ font: '400 12px/1.4 Inter', color: 'var(--pf-muted)', marginTop: 3 }}>
                      {packsWords(i.qtyDelivered ?? i.qtyOrdered)}
                    </div>
                  )}
                </td>
                {differs && <td style={{ textAlign: 'right', font: '500 14px Inter', color: 'var(--pf-ink-2)' }}>{i.qtyOrdered}</td>}
                <td style={{ textAlign: 'right', font: '600 14px Inter', color: 'var(--pf-brand)' }}>
                  {differs ? (i.qtyDelivered ?? i.qtyOrdered) : handedOverWords(i.qtyDelivered, i.qtyOrdered)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {order.hasBottles && (
          <div style={{ background: 'var(--pf-inset)', borderRadius: 8, padding: '14px 16px' }}>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>Bottle account</div>
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', marginTop: 10 }}>
              <div>
                <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}>Opening</div>
                <div style={{ font: '600 16px Inter', color: 'var(--pf-ink)', marginTop: 2 }}>{balanceNumberLabel(delivery.bottlesOpening)}</div>
              </div>
              <div>
                <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}>Delivered</div>
                <div style={{ font: '600 16px Inter', color: 'var(--pf-ink)', marginTop: 2 }}>{delivery.bottlesDelivered}</div>
              </div>
              <div>
                <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}>Collected</div>
                <div style={{ font: '600 16px Inter', color: 'var(--pf-ink)', marginTop: 2 }}>{delivery.bottlesCollected}</div>
              </div>
              <div>
                <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}>Closing</div>
                <div style={{ font: '600 16px Inter', color: 'var(--pf-brand)', marginTop: 2 }}>{balanceNumberLabel(delivery.bottlesClosing)}</div>
              </div>
            </div>
            <div style={{ font: '500 13px/1.4 Inter', color: 'var(--pf-ink)', marginTop: 10 }}>{balanceText(delivery.bottlesClosing)}</div>
          </div>
        )}

        {delivery.photo && (
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>Delivery photograph</div>
            <div role="img" aria-label="Delivery photograph" style={{ width: '100%', height: 170, marginTop: 5, borderRadius: 8, border: '1px solid var(--pf-border)', backgroundImage: `url("${delivery.photo}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          </div>
        )}

        {delivery.notes && (
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>Notes</div>
            <div style={{ font: '400 13px/1.55 Inter', color: 'var(--pf-ink)', marginTop: 5 }}>{delivery.notes}</div>
          </div>
        )}

        <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 4 }}>
          <div>
            <div data-sig="" role="img" aria-label="Customer signature" style={{ width: '100%', height: 88, backgroundImage: `url("${delivery.customerSignature}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left bottom' }} />
            <div style={{ borderTop: '1px solid var(--pf-ink)', paddingTop: 6, font: '500 12px Inter', color: 'var(--pf-ink)' }}>{delivery.signeeName} — customer</div>
          </div>
          <div>
            <div data-sig="" role="img" aria-label="Driver signature" style={{ width: '100%', height: 88, backgroundImage: `url("${delivery.driverSignature}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left bottom' }} />
            <div style={{ borderTop: '1px solid var(--pf-ink)', paddingTop: 6, font: '500 12px Inter', color: 'var(--pf-ink)' }}>Employee {delivery.driverIdNumber} — driver</div>
          </div>
        </div>

        <div className="row row--between" style={{ borderTop: '1px solid var(--pf-border)', paddingTop: 16, flexWrap: 'wrap' }}>
          <img src="/assets/attributes.png" alt="Purified, remineralised, ozonated" style={{ height: 44, width: 'auto' }} />
          <img src="/assets/slogan.png" alt="Drink well, live well" style={{ height: 13, width: 'auto' }} />
        </div>
        <div style={{ font: '400 11px/1.5 Inter', color: 'var(--pf-muted)' }}>Signed electronically on the driver's device. This note is the proof-of-delivery record for the order above.</div>
      </div>
    </div>
  );
}
