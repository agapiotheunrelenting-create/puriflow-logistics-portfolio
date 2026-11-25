import type { PoolClient } from 'pg';
import { notDeliveredLabel } from '@puriflow/shared';
import type { Fulfilment, NotDelivered, NotDeliveredReason, Order, OrderItem, OrderKind, OrderPayment, OrderStatus } from '@puriflow/shared';
import { pool } from '../db/pool.js';

/** Release 13 (Stage C, S1): what is kept when the office says the order has no invoice to collect on (none linked, or it
 *  was voided), so it is never taken for an order the office has not sent since the release (the column empty). */
export const PAYMENT_NONE = '{"none":true}';
/** The column as the phone reads it: the payment; null for the office's "none"; absent when the office never sent it
 *  (only then does the phone read the office's words in the notes). */
export function paymentOf(raw: unknown): { payment?: OrderPayment | null } {
  if (raw === null || raw === undefined) return {};
  if (typeof raw === 'object' && (raw as { none?: unknown }).none === true) return { payment: null };
  return { payment: raw as OrderPayment };
}

interface OrderRow {
  id: string;
  done_by_id?: string | null;
  done_by_name?: string | null;
  reference: string;
  customer_id: string;
  kind: OrderKind;
  category: string | null;
  service_type: string | null;
  type_label: string;
  source: string;
  status: OrderStatus;
  has_bottles: boolean;
  fulfilment: Fulfilment;
  notes: string;
  scheduled_month: string | null;
  bottles_to_deliver: number | null;
  bottles_to_collect: number | null;
  bottles_to_place: number | null;
  bottles_to_place_swap?: number | null;
  closed_by_office_at?: Date | string | null;
  done_at?: Date | string | null;
  opens_on: Date | string | null;
  opens_why: 'rescheduled' | 'planned' | null;
  assigned_name: string | null;
  assigned_driver_id: string | null;
  dispenser_service_due: boolean;
  labour_only?: boolean;
  dispenser_check?: unknown;
  callout?: unknown;
  tech_history?: unknown;
  /* Release 13: what the office says is left to pay on the order's invoice (migration 050): the payment, PAYMENT_NONE,
     or nothing when the office has not sent it (paymentOf). */
  payment?: OrderPayment | { none: true } | null;
  not_delivered_reason: string | null;
  not_delivered_note: string | null;
  not_delivered_at: Date | string | null;
  not_delivered_count: number | null;
}

const ORDER_COLUMNS =
  'id, reference, customer_id, kind, category, service_type, type_label, source, status, has_bottles, fulfilment, notes, scheduled_month, ' +
  'bottles_to_deliver, bottles_to_collect, bottles_to_place, bottles_to_place_swap, closed_by_office_at, opens_on, opens_why, assigned_name, assigned_driver_id, dispenser_service_due, labour_only, payment, dispenser_check, callout, tech_history, ' +
  'not_delivered_reason, not_delivered_note, not_delivered_at, not_delivered_count, ' +
  /* v113 (DRV-07): when it was done — signed at the door, or closed by the office — for the Done filters. */
  'coalesce((select d.completed_at from deliveries d where d.order_id = orders.id), case when status = \'completed\' then updated_at end) as done_at, ' +
  /* v132: who signed for it ("Handled by …" on another driver's phone). */
  '(select d.driver_id from deliveries d where d.order_id = orders.id) as done_by_id, ' +
  '(select dr.name from deliveries d join drivers dr on dr.id = d.driver_id where d.order_id = orders.id) as done_by_name';

/** The driver's reason, while the order is not delivered (v96). */
export function notDeliveredOf(r: {
  status: string;
  not_delivered_reason: string | null;
  not_delivered_note: string | null;
  not_delivered_at: Date | string | null;
  not_delivered_count: number | null;
}): NotDelivered | null {
  if (r.status !== 'not_delivered' || !r.not_delivered_reason) return null;
  return {
    reason: r.not_delivered_reason as NotDeliveredReason,
    label: notDeliveredLabel(r.not_delivered_reason),
    note: r.not_delivered_note,
    at: r.not_delivered_at instanceof Date ? r.not_delivered_at.toISOString() : String(r.not_delivered_at ?? ''),
    count: r.not_delivered_count ?? 1
  };
}

/** The office's deliver / collect counts, when it sent them, and (v99) the contract bottles the visit places. */
export function bottlesExpectedOf(r: { bottles_to_deliver: number | null; bottles_to_collect: number | null; bottles_to_place?: number | null; bottles_to_place_swap?: number | null }) {
  return r.bottles_to_deliver == null && r.bottles_to_collect == null
    ? null
    : {
        deliver: r.bottles_to_deliver ?? 0,
        collect: r.bottles_to_collect ?? 0,
        ...(r.bottles_to_place ? { place: r.bottles_to_place } : {}),
        /* v107: what a visit that also collects may place (a subscription added). */
        ...(r.bottles_to_place_swap ? { placeOnSwap: r.bottles_to_place_swap } : {})
      };
}

interface ItemRow {
  id: string;
  order_id: string;
  product_name: string;
  qty_ordered: number;
  qty_delivered: number | null;
  ref: string | null;
  role: 'bottles' | null;
}

function rowToItem(r: ItemRow): OrderItem {
  return { id: r.id, productName: r.product_name, qtyOrdered: r.qty_ordered, qtyDelivered: r.qty_delivered, ref: r.ref ?? null, role: r.role ?? null };
}

/* In the order the office listed them — a job card's parts read the way
   they were raised. Lines from before position existed keep their old
   (unspecified) order after those. */
const ITEM_SELECT = `select id, order_id, product_name, qty_ordered, qty_delivered, ref, role from order_items`;
const ITEM_ORDER = `order by position nulls last, id`;

function rowToOrder(o: OrderRow, items: OrderItem[]): Order {
  return {
    id: o.id,
    reference: o.reference,
    customerId: o.customer_id,
    kind: o.kind,
    category: o.category,
    serviceType: o.service_type,
    typeLabel: o.type_label,
    source: o.source,
    status: o.status,
    hasBottles: o.has_bottles,
    fulfilment: o.fulfilment,
    notes: o.notes,
    scheduledMonth: o.scheduled_month,
    items,
    bottlesExpected: bottlesExpectedOf(o),
    assignedTo: o.assigned_name ? { name: o.assigned_name, driverId: o.assigned_driver_id } : null,
    dispenserServiceDue: !!o.dispenser_service_due,
    ...(o.labour_only ? { labourOnly: true } : {}),
    ...(o.dispenser_check && typeof o.dispenser_check === 'object' ? { dispenserCheck: o.dispenser_check as import('@puriflow/shared').DispenserCheckDef } : {}),
    ...(o.callout && typeof o.callout === 'object' ? { callout: o.callout as import('@puriflow/shared').CalloutBrief } : {}),
    ...(o.tech_history && typeof o.tech_history === 'object' ? { techHistory: o.tech_history as import('@puriflow/shared').TechHistory } : {}),
    ...paymentOf(o.payment),
    notDelivered: notDeliveredOf(o),
    attempts: o.not_delivered_count ?? 0,
    opensOn: dayOf(o.opens_on),
    opensWhy: o.opens_why ?? null,
    ...(o.closed_by_office_at ? { closedByOffice: true } : {}),
    ...(o.status === 'completed' && o.done_at ? { completedAt: new Date(o.done_at).toISOString() } : {}),
    ...(o.done_by_id ? { doneBy: { driverId: o.done_by_id, name: o.done_by_name ?? '' } } : {})
  };
}

/** A date column as YYYY-MM-DD. pg hands a date back as a Date at the
 *  server's local midnight, so its local parts are the day — read as UTC
 *  it would be the day before on any server east of Greenwich (§18). */
export function dayOf(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
}

async function attachItems(orders: OrderRow[]): Promise<Order[]> {
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const { rows: itemRows } = await pool.query<ItemRow>(
    `${ITEM_SELECT} where order_id = any($1) ${ITEM_ORDER}`,
    [ids]
  );
  const byOrder = new Map<string, OrderItem[]>();
  for (const r of itemRows) {
    const list = byOrder.get(r.order_id) ?? [];
    list.push(rowToItem(r));
    byOrder.set(r.order_id, list);
  }
  return orders.map((o) => rowToOrder(o, byOrder.get(o.id) ?? []));
}

/* A cancelled order leaves every working list: the office took it back. */
/**
 * One kind of order, not cancelled. With `completedSince`, a completed one
 * is listed only if it was finished from then on (the delivery month) —
 * finished meaning signed at the door, or, for one the office closed
 * itself, last changed.
 */
export async function listOrdersByKind(kind: OrderKind, completedSince?: Date): Promise<Order[]> {
  const { rows } = await pool.query<OrderRow>(
    `select ${ORDER_COLUMNS} from orders
      where kind = $1 and status <> 'cancelled'
        and ($2::timestamptz is null or status <> 'completed'
             or coalesce((select d.completed_at from deliveries d where d.order_id = orders.id), updated_at) >= $2)
      order by created_at`,
    [kind, completedSince ?? null]
  );
  return attachItems(rows);
}

/** One customer's orders, not cancelled: open ones, and completed ones from `completedSince`. */
export async function listOrdersForCustomer(customerId: string, completedSince: Date): Promise<Order[]> {
  const { rows } = await pool.query<OrderRow>(
    `select ${ORDER_COLUMNS} from orders
      where customer_id = $1 and status <> 'cancelled'
        and (status <> 'completed'
             or coalesce((select d.completed_at from deliveries d where d.order_id = orders.id), updated_at) >= $2)
      order by created_at desc`,
    [customerId, completedSince]
  );
  return attachItems(rows);
}

export async function listAllOrders(): Promise<Order[]> {
  const { rows } = await pool.query<OrderRow>(`select ${ORDER_COLUMNS} from orders order by created_at`);
  return attachItems(rows);
}

export async function getOrder(id: string): Promise<Order | null> {
  const { rows } = await pool.query<OrderRow>(`select ${ORDER_COLUMNS} from orders where id = $1`, [id]);
  if (!rows[0]) return null;
  return (await attachItems(rows))[0];
}

export async function lockOrderForUpdate(id: string, client: PoolClient): Promise<Order | null> {
  const { rows } = await client.query<OrderRow>(`select ${ORDER_COLUMNS} from orders where id = $1 for update`, [id]);
  if (!rows[0]) return null;
  const { rows: itemRows } = await client.query<ItemRow>(
    `${ITEM_SELECT} where order_id = $1 ${ITEM_ORDER}`,
    [id]
  );
  return rowToOrder(rows[0], itemRows.map(rowToItem));
}

export async function markOrderCompleted(id: string, client: PoolClient): Promise<void> {
  await client.query(`update orders set status = 'completed' where id = $1`, [id]);
}

/** Reflects a job card's check-in on the order list so "In progress" shows up there too,
 * without waiting for the job to be closed. */
export async function markOrderInProgress(id: string): Promise<void> {
  await pool.query(`update orders set status = 'in_progress' where id = $1 and status = 'pending'`, [id]);
}

/** Stamps what was handed over onto each line at completion — read back by the summary and
 * note screens, the delivery note email and the office's callback. Each line by its own id
 * (v111): by the wording, two lines with the same wording took the same figure. */
export async function recordItemsDelivered(orderId: string, items: { id: string; qtyDelivered: number }[], client: PoolClient): Promise<void> {
  for (const item of items) {
    await client.query(
      `update order_items set qty_delivered = $3 where order_id = $1 and id = $2`,
      [orderId, item.id, item.qtyDelivered]
    );
  }
}

/* A customer's quota changed here moves the open rental orders raised HERE. An order the office
   sent carries the office's own quantities — an extra run of two stays two — and is changed only
   by the office sending it again; this rewrote those as well, to the monthly quota. */
export async function updateOpenRentalItemsForCustomer(customerId: string, productName: string, qty: number): Promise<void> {
  await pool.query(
    `update order_items oi set product_name = $2, qty_ordered = $3
     from orders o
     where oi.order_id = o.id and o.customer_id = $1 and o.kind = 'rental' and o.status not in ('completed', 'cancelled')
       and not exists (select 1 from integration_orders io where io.order_id = o.id)`,
    [customerId, productName, qty]
  );
}

/** The ops external_reference this order came in on, if any — used to decide whether a
 * completed order should trigger the outbound fulfillment callback. */
export async function getIntegrationExternalReference(orderId: string): Promise<string | null> {
  const { rows } = await pool.query<{ external_reference: string }>(
    'select external_reference from integration_orders where order_id = $1',
    [orderId]
  );
  return rows[0]?.external_reference ?? null;
}

export async function markOpsNotified(orderId: string): Promise<void> {
  await pool.query('update orders set ops_notified_at = now() where id = $1', [orderId]);
}

/**
 * The driver could not deliver it (v96): off the to-do, back with the office.
 * Only an order nobody has finished; a repeat of the same report is the answer
 * already given, not a second count.
 */
export async function markNotDelivered(
  id: string,
  driverId: string,
  reason: NotDeliveredReason,
  note: string | null
): Promise<{ ok: true; repeat: boolean } | { ok: false; status: OrderStatus | null }> {
  const { rows } = await pool.query<{ status: OrderStatus }>(
    `update orders set status = 'not_delivered', not_delivered_reason = $3, not_delivered_note = $4,
            not_delivered_at = now(), not_delivered_by = $2, not_delivered_count = not_delivered_count + 1,
            updated_at = now()
      where id = $1 and status in ('pending', 'in_progress')
      returning status`,
    [id, driverId, reason, note]
  );
  if (rows[0]) return { ok: true, repeat: false };
  const { rows: now } = await pool.query<{ status: OrderStatus }>('select status from orders where id = $1', [id]);
  if (now[0]?.status === 'not_delivered') return { ok: true, repeat: true };
  return { ok: false, status: now[0]?.status ?? null };
}

/** Sent again by the office after it came back undelivered: on the round once more. */
export async function reopenNotDelivered(id: string, client: { query: PoolClient['query'] } = pool): Promise<boolean> {
  const { rowCount } = await client.query(
    `update orders set status = 'pending', not_delivered_reason = null, not_delivered_note = null,
            not_delivered_at = null, not_delivered_by = null, updated_at = now()
      where id = $1 and status = 'not_delivered'`,
    [id]
  );
  return (rowCount ?? 0) > 0;
}
