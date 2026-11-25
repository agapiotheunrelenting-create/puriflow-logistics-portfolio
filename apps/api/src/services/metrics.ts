import type { DashboardMetrics } from '@puriflow/shared';
import { pool } from '../db/pool.js';

export interface MetricsRange {
  from: Date;
  to: Date;
}

/* South Africa is UTC+2 all year; the server's clock is UTC. */
const SA_OFFSET_MS = 2 * 3_600_000;
/** This month in South Africa: from 00:00 on the 1st there, to 00:00 on the next 1st. */
export function currentMonthRange(now = new Date()): MetricsRange {
  const sa = new Date(now.getTime() + SA_OFFSET_MS);
  const y = sa.getUTCFullYear(), m = sa.getUTCMonth();
  return { from: new Date(Date.UTC(y, m, 1) - SA_OFFSET_MS), to: new Date(Date.UTC(y, m + 1, 1) - SA_OFFSET_MS) };
}

/**
 * All five figures come straight from `deliveries` and `customers` — never
 * from a stored counter that can drift (Backend Spec.md §9).
 */
export async function computeDashboardMetrics(range: MetricsRange): Promise<DashboardMetrics> {
  const { rows: deliveryRows } = await pool.query<{
    bottles_delivered: number;
    bottles_collected: number;
    area: string;
    completed_at: string;
  }>(
    `select d.bottles_delivered, d.bottles_collected, c.area, d.completed_at
     from deliveries d
     join orders o on o.id = d.order_id
     join customers c on c.id = o.customer_id
     where d.completed_at >= $1 and d.completed_at < $2
     order by d.completed_at asc`,
    [range.from.toISOString(), range.to.toISOString()]
  );

  let delivered = 0;
  let collected = 0;
  const perStop: number[] = [];
  const litresByArea = new Map<string, number>();
  for (const r of deliveryRows) {
    delivered += r.bottles_delivered;
    collected += r.bottles_collected;
    perStop.push(r.bottles_delivered);
    litresByArea.set(r.area, (litresByArea.get(r.area) ?? 0) + r.bottles_delivered * 18.9);
  }

  const { rows: areaOrderRows } = await pool.query<{ area: string }>(
    `select distinct c.area from orders o join customers c on c.id = o.customer_id where o.kind = 'rental' order by c.area`
  );
  const areaOrder = areaOrderRows.map((r) => r.area);

  const { rows: refillRows } = await pool.query<{ area: string; n: string }>(
    `select c.area, count(*)::text as n from orders o join customers c on c.id = o.customer_id
     where o.kind = 'refill' group by c.area`
  );
  const refillByArea = new Map(refillRows.map((r) => [r.area, Number(r.n)]));
  const refillTotal = refillRows.reduce((a, r) => a + Number(r.n), 0);

  const { rows: balanceRows } = await pool.query<{ bottle_balance: number }>('select bottle_balance from customers');
  let owing = 0;
  let owed = 0;
  let square = 0;
  let netOut = 0;
  for (const r of balanceRows) {
    netOut += r.bottle_balance;
    if (r.bottle_balance > 0) owing++;
    else if (r.bottle_balance < 0) owed++;
    else square++;
  }

  return {
    period: { from: range.from.toISOString(), to: range.to.toISOString() },
    collectionRate: delivered > 0 ? Math.round((collected / delivered) * 100) : null,
    bottlesDelivered: delivered,
    bottlesCollected: collected,
    completedStops: deliveryRows.length,
    avgBottlesPerDelivery: deliveryRows.length > 0 ? Number((delivered / deliveryRows.length).toFixed(1)) : null,
    deliverySpark: perStop.slice(-10),
    areaLitres: areaOrder.map((name) => ({ name, litres: Number((litresByArea.get(name) ?? 0).toFixed(1)) })),
    areaRefills: areaOrder.filter((a) => refillByArea.has(a)).map((name) => ({ name, count: refillByArea.get(name)! })),
    refillTotal,
    exposure: { owing, owed, square, netOut }
  };
}
