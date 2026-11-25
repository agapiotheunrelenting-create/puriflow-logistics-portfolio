import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DriverCustomer, Order } from '@puriflow/shared';
import { getOrdersByKind, getRound } from '../api/endpoints';
import { loadWithCopy } from '../state/offlineCopy';
import { usePendingCompletions } from '../state/offlineQueue';
import { useSummaryStore } from '../state/summaryStore';
import { Card, EmptyState, ListRow, StatusChip, SyncBadge } from './ui';
import { dayWords, jobOrder, later, purposeOf, quantitiesOf } from '../state/jobWords';

/* ── L2 (V10.1 §4C): Next up on the driver's Today ───────────────────
   One list of the driver's open jobs across the lists (the round, Refill & exchange, branded water, products), read
   from the same saved copies the lists keep, so it shows with no signal too. Each card: the customer and where, the
   purpose from the Ops order type (kind and category, never the order's words — branded water is never a refill,
   LGX-033), the quantities, and the next step; a job waiting to send says so. Tapping opens it where its list would. */

/* list: the round 1, refill 2, branded 3, products 4; seq: the area's route order; i: the stop's place in it. */
type Job = { order: Order; customer: DriverCustomer | null; list: number; seq: number; i: number };
const SHOWN = 6;

export function NextUp() {
  const navigate = useNavigate();
  const pending = usePendingCompletions((s) => s.pending);
  /* Read again when one of the menu's counts changes (round 2 LOW 2: work sent while on Today shows here too) — not on
     every minute's check (round 3 LOW 1: a driver's data bundle). */
  const counts = useSummaryStore((s) => `${s.rentalsTotal}|${s.rentalsDone}|${s.pendingRefills}|${s.pendingBranded}|${s.pendingProducts}`);
  const [jobs, setJobs] = useState<Job[] | null>(null);

  useEffect(() => {
    let live = true;
    /* Open as the menu counts it (round 2 M-a: /me/nav-counts counts a job moved to a later day too — it is listed
       last, with its day). */
    const open = (o: Order) => o.status !== 'completed' && o.status !== 'cancelled';
    const lists: Promise<Job[]>[] = [
      loadWithCopy('round', getRound).then((r) => r.data.areas.flatMap((a) => a.stops.map((s, i) => ({ order: s.order, customer: s.customer, list: 1, seq: a.routeSeq, i })))),
      loadWithCopy('orders:refill:', () => getOrdersByKind('refill')).then((r) => r.data.orders.map((x, i) => ({ ...x, list: 2, seq: 0, i }))),
      loadWithCopy('orders:other:branded_water', () => getOrdersByKind('other', 'branded_water')).then((r) => r.data.orders.map((x, i) => ({ ...x, list: 3, seq: 0, i }))),
      loadWithCopy('orders:other:product', () => getOrdersByKind('other', 'product')).then((r) => r.data.orders.map((x, i) => ({ ...x, list: 4, seq: 0, i })))
    ];
    void Promise.allSettled(lists).then((got) => {
      if (!live) return;
      const all = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : [])).filter((j) => open(j.order));
      /* A job already started comes first; one moved to a later day last; between them the round in route order, then
         the other lists (round 2 LOW 1: by list, area, place — never one number that can overlap). */
      all.sort(jobOrder);
      setJobs(all);
    });
    return () => { live = false; };
  }, [counts]);

  if (jobs === null) return null;
  const waiting = new Map(pending.map((p) => [p.orderId, p]));
  /* Still to do: a job whose completion is only waiting to send is done here (round 2 LOW 3) — counted in its badge. */
  const toDo = jobs.filter((j) => !waiting.has(j.order.id) || waiting.get(j.order.id)!.refused);
  const shown = toDo.slice(0, SHOWN);
  const sentLater = pending.filter((p) => !p.refused && jobs.some((j) => j.order.id === p.orderId)).length;
  return (
    <Card kicker="Next up" title={toDo.length ? `${toDo.length} open` : undefined} testId="next-up"
      end={sentLater ? <SyncBadge sync={{ state: 'waiting', count: sentLater }} /> : undefined}>
      {!shown.length ? <EmptyState title="Nothing waiting" /> : shown.map(({ order: o, customer: c }) => {
        const p = waiting.get(o.id);
        const where = c ? [c.name, c.place || c.area].filter(Boolean).join(' · ') : o.reference;
        return (
          <ListRow key={o.id} testId="next-up-row" title={where}
            meta={[purposeOf(o), quantitiesOf(o)].filter(Boolean).join(' · ')}
            end={p?.refused ? <SyncBadge sync={{ state: 'refused', count: 1 }} />
              : o.status === 'in_progress' ? <StatusChip tone="progress" mark={null}>Continue ›</StatusChip>
              : later(o) ? <StatusChip tone="neutral" mark={null}>Opens {dayWords(o.opensOn!)}</StatusChip>
              : <StatusChip tone="neutral" mark={null}>Start ›</StatusChip>}
            onClick={() => navigate(`/customer/${o.id}`)} />
        );
      })}
    </Card>
  );
}
