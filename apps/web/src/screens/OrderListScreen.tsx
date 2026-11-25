import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deliveryMonthWords } from '../state/deliveryMonthWords';
import { useHeader } from '../state/chromeStore';
import { useLabel } from '../state/contentLabelsStore';
import { getOrdersByKind } from '../api/endpoints';
import type { Order, DriverCustomer } from '@puriflow/shared';
import { inWorkView, orderCategoryLabel, packsWithVisit, visitForPack, workCounts } from '@puriflow/shared';
import { useWorkView, WorkEmpty, WorkTabs } from '../components/WorkTabs';
import { orderDisplayStatus, StatusChip } from '../components/StatusChip';
import { BalanceChip } from '../components/Balance';
import { OfflineNote, WaitingChip } from '../components/OfflineNote';
import { useLiveData } from '../hooks/useLiveData';
import { keepJobsForOffline } from '../state/jobPrefetch';
import { usePendingCompletions } from '../state/offlineQueue';
import { lockedUntil, RescheduledChip } from '../components/Rescheduled';
import { handledByOther, HandledByLine } from '../components/HandledBy';
import { useAuthStore } from '../state/authStore';
import { ListSearch, listMatches } from '../components/ListSearch';
import { ToPayLine } from '../components/ToPayCard';

type Row = { order: Order; customer: DriverCustomer | null };

// Preferred group order for known categories; anything else (including no category) follows,
// alphabetically, with uncategorised orders always last under a plain "Other" heading.
const CATEGORY_PRIORITY = ['filter_service', 'product', 'branded_water'];

function groupByCategory(rows: Row[]): { label: string; rows: Row[] }[] {
  const groups = new Map<string | null, Row[]>();
  for (const row of rows) {
    const key = row.order.category;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const keys = Array.from(groups.keys()).sort((a, b) => {
    if (a === null) return 1;
    if (b === null) return -1;
    const ai = CATEGORY_PRIORITY.indexOf(a);
    const bi = CATEGORY_PRIORITY.indexOf(b);
    if (ai === -1 && bi === -1) return orderCategoryLabel(a).localeCompare(orderCategoryLabel(b));
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
  return keys.map((key) => ({ label: orderCategoryLabel(key), rows: groups.get(key)! }));
}

export function OrderListScreen({ kind, category }: { kind: 'refill' | 'other'; category?: string }) {
  const me = useAuthStore((st) => st.driver?.id);
  const navigate = useNavigate();
  const refillLabel = useLabel('refill');
  const brandedLabel = useLabel('branded');
  const productLabel = useLabel('product');
  const label =
    kind === 'refill' ? refillLabel : category === 'branded_water' ? brandedLabel : productLabel;
  /* Refreshed on its own, and the phone's last copy with no signal. */
  const list = useLiveData(`orders:${kind}:${category ?? ''}`, () => getOrdersByKind(kind, category));
  const allRows: Row[] = useMemo(() => list.data?.orders ?? [], [list.data]);
  /* v112 (REF-04): packs of water added to a refill visit are one stop with
     it — listed under the visit, not as an order of their own. */
  const orders = useMemo(() => allRows.map((r) => r.order), [allRows]);
  const listed: Row[] = useMemo(
    () => (kind === 'refill' ? allRows.filter((r) => !visitForPack(r.order, orders)) : allRows),
    [kind, allRows, orders]
  );
  /* v113 (DRV-07): To do now by default; Coming up and Done a tap away. */
  const view = useWorkView();
  const counts = useMemo(() => workCounts(listed.map((r) => r.order)), [listed]);
  /* v140: while something is typed, the search looks across To do, Coming up and Done. */
  const [q, setQ] = useState('');
  const rows: Row[] = useMemo(() => (q.trim()
    ? listed.filter((r) => listMatches(q, r.customer?.name, r.customer?.address, r.order.reference))
    : listed.filter((r) => inWorkView(r.order, view.tab, view.period))), [listed, view.tab, view.period, q]);
  const waiting = usePendingCompletions((s) => s.pendingOrderIds);
  const pendingCount = listed.filter((r) => r.order.status !== 'completed').length;

  useHeader(label, `${pendingCount} orders waiting`);

  useEffect(() => {
    if (list.data && !list.asOf) void keepJobsForOffline(list.data.orders);
  }, [list.data, list.asOf]);

  /* A section scoped to one category needs no headings inside it —
     everything in the list is already that category. Only an unscoped
     "other" list groups. */
  const groups = useMemo(
    () => (kind === 'other' && !category ? groupByCategory(rows) : [{ label: '', rows }]),
    [kind, category, rows]
  );

  /* Requirement from the office: branded water is a DELIVERY section.
     An order the customer is collecting still has to be visible — the
     office needs to know it exists and the driver needs to know not to
     load it — so it is shown and clearly marked rather than hidden. */
  const collecting = rows.filter((r) => r.order.fulfilment === 'collect');

  return (
    <div className="screen screen--wide">
      <OfflineNote asOf={list.asOf} />
      {list.error && !list.data && (
        <div className="card" data-testid="offline-empty" style={{ border: '1px dashed var(--pf-border-strong)', padding: '20px 16px' }}>
          <div className="muted-text">{list.error}</div>
        </div>
      )}
      {category === 'branded_water' && collecting.length > 0 && (
        <div
          className="card"
          style={{ borderLeft: '3px solid var(--pf-muted)', padding: '12px 14px' }}
        >
          <div style={{ font: '600 13px Inter', color: 'var(--pf-ink)' }}>
            {collecting.length} order{collecting.length === 1 ? '' : 's'} the customer collects in store
          </div>
          <div className="muted-text" style={{ marginTop: 4 }}>
            {collecting.map((r) => r.customer?.name ?? r.order.reference).join(', ')} — the customer is fetching these. Do not load them.
          </div>
        </div>
      )}
      {listed.length > 0 && <ListSearch value={q} onChange={setQ} />}
      {!q.trim() && <WorkTabs {...view} counts={counts} />}
      {q.trim() && rows.length === 0 && <div className="muted-text" data-testid="list-search-none">Nothing matches.</div>}
      {!q.trim() && list.loaded && !list.error && rows.length === 0 && <WorkEmpty tab={view.tab} period={view.period} />}
      {groups.map((group) => (
        <div key={group.label || 'flat'} className="stack--sm">
          {group.label && (
            <div style={{ font: '600 12px Inter', letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--pf-muted)', marginTop: 4 }}>
              {group.label} <span style={{ fontWeight: 500, opacity: 0.7 }}>· {group.rows.length}</span>
            </div>
          )}
          <div className="grid-fill">
            {group.rows.map(({ order, customer }) => (
              <button
                key={order.id}
                data-handled={handledByOther(order, me) ? 'true' : undefined}
                onClick={() => navigate(`/customer/${order.id}`)}
                className={lockedUntil(order) ? 'job--locked' : undefined}
                data-locked={lockedUntil(order) ? 'true' : undefined}
                style={{ textAlign: 'left', background: 'var(--pf-surface)', border: '1px solid var(--pf-border)', borderRadius: 8, padding: 15, display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer', minHeight: 150, ...(handledByOther(order, me) ? { opacity: 0.55 } : {}) }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>{order.reference}</div>
                    <div style={{ font: '600 16px/1.3 Inter', color: 'var(--pf-ink)', marginTop: 4 }}>{customer?.name ?? '—'}</div>
                  </div>
                  <StatusChip status={orderDisplayStatus(order.status)} />
                </div>
                <div style={{ font: '400 13px/1.45 Inter', color: 'var(--pf-ink-2)' }}>{customer?.address ?? ''}</div>
                {handledByOther(order, me) && <HandledByLine name={handledByOther(order, me)!} />}
                <ToPayLine order={order} testid={`order-to-pay-${order.reference}`} />
                {lockedUntil(order) && <RescheduledChip day={lockedUntil(order)!} why={order.opensWhy} />}
                {order.status === 'not_delivered' && order.notDelivered && (
                  <div data-testid="order-not-delivered" style={{ font: '500 12px/1.4 Inter', color: 'var(--pf-red-ink)' }}>
                    {order.notDelivered.label} · with the office
                  </div>
                )}
                {waiting.includes(order.id) && order.status !== 'completed' && <WaitingChip />}
                {/* What the customer is holding, before the driver sets off —
                    so "do I need to bring empties back" is answered on the
                    list rather than only once the job is open. */}
                {order.hasBottles && customer && customer.bottleBalance !== 0 && (
                  <BalanceChip balance={customer.bottleBalance} />
                )}
                {/* v112 (REF-05): the driver fetches them — not "collect in store". */}
                {order.hasBottles && order.bottlesExpected && order.bottlesExpected.deliver === 0 && order.bottlesExpected.collect > 0 && (
                  <span data-testid="collect-from-customer"
                    style={{
                      alignSelf: 'flex-start', font: '600 11px Inter', letterSpacing: '.06em',
                      textTransform: 'uppercase', color: 'var(--pf-brand)',
                      border: '1px solid var(--pf-brand)', borderRadius: 999, padding: '3px 10px'
                    }}
                  >
                    Collect empties from customer
                  </span>
                )}
                {order.fulfilment === 'collect' && (
                  <span
                    style={{
                      alignSelf: 'flex-start', font: '600 11px Inter', letterSpacing: '.06em',
                      textTransform: 'uppercase', color: 'var(--pf-muted)',
                      border: '1px solid var(--pf-border-strong)', borderRadius: 999, padding: '3px 10px'
                    }}
                  >
                    Customer collects in store
                  </span>
                )}
                <div style={{ flex: 1 }} />
                <div style={{ font: '500 13px Inter', color: 'var(--pf-brand)' }}>{order.items.map((i) => `${i.qtyOrdered} × ${i.productName}`).join(' · ')}</div>
                {packsWithVisit(order, orders).map((p) => (
                  <div key={p.id} data-testid="visit-packs" style={{ font: '500 12px/1.4 Inter', color: 'var(--pf-ink-2)' }}>
                    + Packs with this visit: {p.items.map((i) => `${i.qtyOrdered} × ${i.productName}`).join(' · ')}
                  </div>
                ))}
                <div style={{ font: '400 11px Inter', letterSpacing: '.04em', color: 'var(--pf-muted)' }}>{order.source}</div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
