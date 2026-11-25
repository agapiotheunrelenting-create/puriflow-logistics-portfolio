import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DriverCustomer, Order, TechnicianCategory } from '@puriflow/shared';
import { inWorkView, orderCategoryLabel, workCounts } from '@puriflow/shared';
import { useWorkView, WorkEmpty, WorkTabs } from '../components/WorkTabs';
import { deliveryMonthWords } from '../state/deliveryMonthWords';
import { useHeader } from '../state/chromeStore';
import { getTechnicianOrders } from '../api/endpoints';
import { orderDisplayStatus, StatusChip } from '../components/StatusChip';
import { useAuthStore } from '../state/authStore';
import { ListSearch, listMatches } from '../components/ListSearch';
import { lockedUntil, RescheduledChip } from '../components/Rescheduled';
import { useLiveData } from '../hooks/useLiveData';
import { keepJobsForOffline } from '../state/jobPrefetch';
import { keepJobCardsForOffline } from '../state/jobCardOfflineQueue';
import { OfflineNote } from '../components/OfflineNote';
import { SiteEvaluationsCard } from '../components/SiteEvaluationsCard';

/* Who a job is for, in a few words. A job for nobody is anyone's until somebody checks in. */
function forWhom(order: Order, me: string | undefined): { text: string; mine: boolean } {
  const to = order.assignedTo;
  if (to?.driverId && to.driverId === me) return { text: 'For you', mine: true };
  if (to?.name && !to.driverId) return { text: `For ${to.name} · any technician can take it`, mine: false };
  return { text: 'For any technician', mine: false };
}

export function TechnicianOrdersScreen({ category }: { category: TechnicianCategory }) {
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.driver?.id);
  const label = orderCategoryLabel(category);
  /* v105: like the drivers' lists — refreshed on its own, and the phone's
     last copy, marked with its time, when there is no signal. Each open job
     is kept on the phone from the list, and the job cards of the jobs that
     are yours are made ready while there is signal, so a site with none
     still opens them, checks in and saves. A job for any technician is not
     made ready: opening its card gives it a job card number. */
  const list = useLiveData(`tech:${category}`, () => getTechnicianOrders(category));
  const all: { order: Order; customer: DriverCustomer | null }[] = useMemo(() => list.data?.orders ?? [], [list.data]);
  /* v113 (DRV-07): To do now by default; Coming up and Done a tap away. */
  const view = useWorkView();
  const counts = useMemo(() => workCounts(all.map((r) => r.order)), [all]);
  /* v140: while something is typed, the search looks across To do, Coming up and Done. */
  const [q, setQ] = useState('');
  const rows = useMemo(() => (q.trim()
    ? all.filter((r) => listMatches(q, r.customer?.name, r.customer?.address, r.order.reference))
    : all.filter((r) => inWorkView(r.order, view.tab, view.period))), [all, view.tab, view.period, q]);
  const loading = !list.loaded;
  const pendingCount = all.filter((r) => r.order.status !== 'completed').length;

  useHeader(label, loading ? 'Loading…' : `${pendingCount} orders waiting`, false);

  useEffect(() => {
    if (!list.data || list.asOf) return;
    void keepJobsForOffline(list.data.orders);
    void keepJobCardsForOffline(
      list.data.orders
        .filter((r) => r.order.status !== 'completed' && r.order.status !== 'cancelled' && forWhom(r.order, me).mine)
        .map((r) => r.order.id)
    );
  }, [list.data, list.asOf, me]);

  return (
    <div className="screen screen--wide">
      <OfflineNote asOf={list.asOf} />
      {list.error && !list.data && (
        <div className="card muted-text" role="status" data-testid="tech-list-error">{list.error}</div>
      )}
      {loading && (
        <div className="card" style={{ padding: '34px 20px', textAlign: 'center' }}>
          <div style={{ font: '600 15px Inter', color: 'var(--pf-brand)' }}>Loading your jobs…</div>
          <div className="muted-text" style={{ marginTop: 6 }}>Fetching the latest list…</div>
        </div>
      )}
      {/* PH-MENUS: Installations holds the site evaluations too. */}
      {category === 'installation' && <SiteEvaluationsCard testid="inst-surveys" />}
      {!loading && all.length > 0 && <ListSearch value={q} onChange={setQ} />}
      {!loading && !q.trim() && <WorkTabs {...view} counts={counts} />}
      {q.trim() && rows.length === 0 && <div className="muted-text" data-testid="list-search-none">Nothing matches.</div>}
      {!loading && !q.trim() && !list.error && rows.length === 0 && <WorkEmpty tab={view.tab} period={view.period} />}
      <div className="grid-fill">
        {rows.map(({ order, customer }) => (
          <button
            key={order.id}
            onClick={() => navigate(`/customer/${order.id}`)}
            className={lockedUntil(order) ? 'job--locked' : undefined}
            data-locked={lockedUntil(order) ? 'true' : undefined}
            style={{ textAlign: 'left', background: 'var(--pf-surface)', border: '1px solid var(--pf-border)', borderRadius: 8, padding: 15, display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer', minHeight: 150 }}
          >
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div>
                <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>{order.reference}</div>
                {/* v113 (WT-18): what the job is for, quietly, above who it is for. */}
                <div data-testid="job-purpose" style={{ font: '500 11.5px Inter', color: 'var(--pf-muted)', marginTop: 4 }}>{order.typeLabel}</div>
                <div style={{ font: '600 16px/1.3 Inter', color: 'var(--pf-ink)', marginTop: 2 }}>{customer?.name ?? '—'}</div>
              </div>
              <StatusChip status={orderDisplayStatus(order.status)} />
            </div>
            <div style={{ font: '400 13px/1.45 Inter', color: 'var(--pf-ink-2)' }}>{customer?.address ?? ''}</div>
            {/* The nature of the job, straight from ops — a technician sorting through a list
                needs to know what kind of work it is before opening it. */}
            {order.serviceType && <div style={{ font: '600 12px/1.4 Inter', color: 'var(--pf-blue-ink)' }}>{order.serviceType}</div>}
            {lockedUntil(order) && <RescheduledChip day={lockedUntil(order)!} why={order.opensWhy} />}
            <div style={{ flex: 1 }} />
            <div style={{ font: '500 13px Inter', color: 'var(--pf-brand)' }}>{order.items.map((i) => `${i.qtyOrdered} × ${i.productName}`).join(' · ')}</div>
            {(() => {
              const w = forWhom(order, me);
              return (
                <div data-testid="job-for" style={{ font: `${w.mine ? 600 : 500} 11.5px Inter`, letterSpacing: '.02em',
                  color: w.mine ? 'var(--pf-action-ink)' : 'var(--pf-muted)' }}>{w.text}</div>
              );
            })()}
          </button>
        ))}
      </div>
    </div>
  );
}
