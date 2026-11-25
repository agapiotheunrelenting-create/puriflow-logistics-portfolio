import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { Customer, Order, WaterType } from '@puriflow/shared';
import { orderDisplayStatus, StatusChip } from '../../components/StatusChip';
import { deliveryMonthWords } from '../../state/deliveryMonthWords';
import { useHeader } from '../../state/chromeStore';
import { useLabel } from '../../state/contentLabelsStore';
import { getCustomer, getCustomerOrders, patchCustomer } from '../../api/endpoints';

interface FormState {
  name: string;
  address: string;
  area: string;
  phone: string;
  email: string;
  monthlyQuota: number;
  waterType: WaterType;
  deliveryNotes: string;
}

export function MgmtCustomerRecordScreen() {
  const { id } = useParams<{ id: string }>();
  const labelQuota = useLabel('quota');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saved, setSaved] = useState(false);
  const [orders, setOrders] = useState<Order[] | null>(null);

  useHeader('Customer record', customer?.name ?? '');

  useEffect(() => {
    if (!id) return;
    getCustomerOrders(id).then((r) => setOrders(r.orders)).catch(() => setOrders([]));
    getCustomer(id).then((r) => {
      const c = r.customer as Customer;
      setCustomer(c);
      setForm({
        name: c.name,
        address: c.address,
        area: c.area,
        phone: c.phone ?? '',
        email: c.email ?? '',
        monthlyQuota: c.monthlyQuota,
        waterType: c.waterType,
        deliveryNotes: c.deliveryNotes
      });
    });
  }, [id]);

  if (!customer || !form) return <div className="screen" />;

  function patch<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setSaved(false);
  }

  async function save() {
    if (!id || !form) return;
    const updated = await patchCustomer(id, {
      name: form.name,
      address: form.address,
      area: form.area,
      phone: form.phone || null,
      email: form.email || null,
      monthlyQuota: form.monthlyQuota,
      waterType: form.waterType,
      deliveryNotes: form.deliveryNotes
    });
    setCustomer(updated.customer);
    setSaved(true);
  }

  return (
    <div className="screen">
      <div className="card stack">
        <div className="kicker">Customer name</div>
        <input className="input" style={{ minHeight: 48 }} value={form.name} onChange={(e) => patch('name', e.target.value)} />
        <div className="kicker">Delivery address</div>
        <textarea className="textarea" rows={2} value={form.address} onChange={(e) => patch('address', e.target.value)} />
        <div className="kicker">Area</div>
        <input className="input" style={{ minHeight: 48 }} value={form.area} onChange={(e) => patch('area', e.target.value)} />
      </div>

      <div className="card stack" style={{ borderLeft: '3px solid var(--pf-blue-ink)' }}>
        <div className="kicker">Contact details — management only</div>
        <div className="muted-text">Never shown to drivers.</div>
        <input className="input" style={{ minHeight: 48 }} placeholder="Contact number" value={form.phone} onChange={(e) => patch('phone', e.target.value)} />
        <input className="input" style={{ minHeight: 48 }} placeholder="Email address" value={form.email} onChange={(e) => patch('email', e.target.value)} />
      </div>

      <div className="card stack--lg">
        <div className="kicker">{labelQuota}</div>
        <div className="row row--between">
          <div className="muted-text">Bottles per month on the rental round</div>
          <div className="row" style={{ flexShrink: 0 }}>
            <button className="stepper-btn" style={{ color: 'var(--pf-action-ink)' }} onClick={() => patch('monthlyQuota', Math.max(0, form.monthlyQuota - 1))}>−</button>
            <div style={{ minWidth: 38, textAlign: 'center', font: '600 19px Inter', color: 'var(--pf-ink)' }}>{form.monthlyQuota}</div>
            <button className="stepper-btn" style={{ color: 'var(--pf-action-ink)' }} onClick={() => patch('monthlyQuota', form.monthlyQuota + 1)}>+</button>
          </div>
        </div>
        <div className="kicker">Water type</div>
        <div className="row">
          {(['mineralised', 'alkaline'] as WaterType[]).map((wt) => {
            const sel = form.waterType === wt;
            return (
              <button
                key={wt}
                onClick={() => patch('waterType', wt)}
                style={{ flex: 1, minHeight: 46, borderRadius: 8, font: '500 14px Inter', cursor: 'pointer', background: sel ? 'var(--pf-action)' : 'var(--pf-surface)', color: sel ? '#fff' : 'var(--pf-ink-2)', border: sel ? '0' : '1px solid var(--pf-border-strong)' }}
              >
                {wt === 'mineralised' ? 'Mineralised' : 'Alkaline'}
              </button>
            );
          })}
        </div>
        <div className="kicker">Delivery notes for the driver</div>
        <textarea className="textarea" rows={2} placeholder="Gate code, best time, where to leave bottles" value={form.deliveryNotes} onChange={(e) => patch('deliveryNotes', e.target.value)} />
      </div>

      {/* What the office sent, word for word (v85). */}
      <div className="card stack" data-testid="customer-orders">
        <div className="kicker">Orders</div>
        {orders === null && <div className="muted-text">Loading…</div>}
        {orders && orders.length === 0 && <div className="muted-text">None open, and none completed this delivery month.</div>}
        {orders?.map((o) => (
          <div key={o.id} data-testid="customer-order" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 10, display: 'grid', gap: 4 }}>
            <div className="row row--between" style={{ alignItems: 'flex-start' }}>
              <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{o.reference} · {o.typeLabel}</div>
              <StatusChip status={orderDisplayStatus(o.status)} />
            </div>
            {o.items.map((i) => (
              <div key={i.id ?? i.productName} style={{ font: '400 13px Inter', color: 'var(--pf-ink-2)' }}>
                {i.qtyOrdered} × {i.productName}
              </div>
            ))}
            {o.bottlesExpected && (
              <div className="muted-text">
                {o.bottlesExpected.deliver} to deliver · {o.bottlesExpected.collect} to collect
              </div>
            )}
          </div>
        ))}
      </div>

      {saved && (
        <div style={{ border: '1px solid var(--pf-green-line)', background: 'var(--pf-green-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-green-ink)' }}>
          Record saved. Drivers pick up the change on their next sync.
        </div>
      )}
      <button className="btn btn-primary" onClick={save}>Save customer record</button>
    </div>
  );
}
