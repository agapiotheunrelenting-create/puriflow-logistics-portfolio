import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { DriverCustomer, Order, OrderPayment } from '@puriflow/shared';
import { roleIsTimeRestricted, NOT_DELIVERED_REASON_IDS, notDeliveredReasonsFor, TECHNICIAN_CATEGORIES, deliveryMonth, notDeliveredLabel, opensLater, opensWords, type TechnicianCategory } from '@puriflow/shared';
import { pool } from '../db/pool.js';
import { requireAuth, requireRole, requireVehicleVerified } from '../auth/middleware.js';
import { toDriverProjection, getCustomer, getCustomersByIds } from '../repo/customers.js';
import { listOrdersByKind, getOrder, markOrderInProgress, bottlesExpectedOf, getIntegrationExternalReference, markNotDelivered, notDeliveredOf, dayOf, paymentOf } from '../repo/orders.js';
import { listHistoryForCustomer } from '../repo/history.js';
import { completeOrder, completionPayloadSchema, CompletionValidationError, HandledByError } from '../services/completion.js';
import { setDuty, insertPosition, insertPositions } from '../repo/positions.js';
import { rollUpDay } from '../services/dailyKm.js';
import { cleanCalloutRecord, type CalloutRecord } from '@puriflow/shared';
import { getDriverById } from '../repo/drivers.js';
import { getDeliveryByOrder } from '../repo/deliveries.js';
import { notifyOpsFulfillment } from '../services/opsCallback.js';
import type { JobCard } from '@puriflow/shared';
import { ASK_BEFORE_CLOSE_MINUTES, EXTRA_MINUTES, ExtraTimeRefusal, activeExtraTime, askForExtraTime, minutesToClose } from '../services/extraTime.js';
import { checkInJobCard, checkOutJobCard, createJobCard, getJobCardByOrder, patchJobCard } from '../repo/jobcards.js';
import { closeJobCard, closeJobCardSchema, jobCardPatchSchema, JobCardValidationError } from '../services/jobcard.js';
import { EMAIL_NOT_CONNECTED, emailTargetFor, getEmailProvider, shownTo } from '../services/email.js';
import { deliveryAutoState, emailJobCardByItself, emailNoteByItself, jobCardAutoStateByOrder, sendJobCard } from '../services/noteEmail.js';
import { technicianMayWork, visibleToTechnician, driverMayWork, visibleToDriver } from '../services/assignment.js';
import { publicKey as pushPublicKey, saveSubscription, removeSubscription, subscriptionCount } from '../services/push.js';
import { daySummaryFor, endOfDay, recordVanCount } from '../services/dayEnd.js';
import { reportToOps } from '../services/opsEvents.js';
import { rateLimit } from '../middleware/rateLimit.js';

/* v99 (the office, 1 October; the brief of 4 October §18): an order the
   office rescheduled to a later day cannot be done before that day — not
   delivered, not marked "couldn't deliver", not checked in or closed. v101
   (the office, 5 October: "lock future-dated orders"): nor can one the
   office dated for a later day. The phone greys it; this is the rule, so
   an old phone or a guessed id cannot get round it. Moved to today, it is
   open. The code stays 'rescheduled', which every phone already reads. */
function refuseUntilOpen(order: Pick<Order, 'opensOn' | 'opensWhy'>, res: import('express').Response): boolean {
  const day = opensLater(order.opensOn ?? null);
  if (!day) return false;
  res.status(409).json({ error: `${opensWords(day, order.opensWhy ?? 'rescheduled')}. It can be done from that day.`, code: 'rescheduled', opensOn: day, opensWhy: order.opensWhy ?? 'rescheduled' });
  return true;
}

export const driverRouter = Router();

function isTechnicianOrder(order: Order): boolean {
  return order.kind === 'other' && TECHNICIAN_CATEGORIES.includes(order.category as TechnicianCategory);
}

driverRouter.use(requireAuth);

interface RoundRow {
  done_at?: Date | string | null;
  bottles_to_deliver: number | null;
  bottles_to_collect: number | null;
  bottles_to_place: number | null;
  bottles_to_place_swap: number | null;
  opens_on: Date | string | null;
  opens_why: 'rescheduled' | 'planned' | null;
  dispenser_service_due: boolean;
  labour_only?: boolean;
  payment?: OrderPayment | { none: true } | null;
  area: string;
  route_seq: number;
  order_id: string;
  reference: string;
  type_label: string;
  source: string;
  status: Order['status'];
  has_bottles: boolean;
  fulfilment: Order['fulfilment'];
  notes: string;
  customer_id: string;
  customer_name: string;
  customer_address: string;
  customer_place: string | null;
  water_type: 'mineralised' | 'alkaline';
  monthly_quota: string;
  delivery_notes: string;
  bottle_balance: number;
  item_id: string;
  product_name: string;
  qty_ordered: number;
  qty_delivered: number | null;
  not_delivered_reason: string | null;
  not_delivered_note: string | null;
  not_delivered_at: Date | null;
  not_delivered_count: number | null;
  done_by_id?: string | null;
  done_by_name?: string | null;
}

driverRouter.get('/me/round', requireRole('driver'), requireVehicleVerified, async (req, res) => {
  const { rows } = await pool.query<RoundRow>(
    `select a.name as area, a.route_seq, o.id as order_id, o.reference, o.type_label, o.source, o.status, o.has_bottles,
            o.fulfilment, o.notes, c.id as customer_id, c.name as customer_name, c.address as customer_address, c.place as customer_place, c.water_type,
            c.monthly_quota, c.delivery_notes, c.bottle_balance,
            oi.id as item_id, oi.product_name, oi.qty_ordered, oi.qty_delivered,
            o.bottles_to_deliver, o.bottles_to_collect, o.bottles_to_place, o.bottles_to_place_swap, o.opens_on, o.opens_why, o.dispenser_service_due, o.labour_only, o.payment,
            o.not_delivered_reason, o.not_delivered_note, o.not_delivered_at, o.not_delivered_count,
            coalesce((select d.completed_at from deliveries d where d.order_id = o.id), case when o.status = 'completed' then o.updated_at end) as done_at,
            (select dl.driver_id from deliveries dl where dl.order_id = o.id) as done_by_id,
            (select dr.name from deliveries dl join drivers dr on dr.id = dl.driver_id where dl.order_id = o.id) as done_by_name
     from orders o
     join customers c on c.id = o.customer_id
     join areas a on a.name = c.area
     join order_items oi on oi.order_id = o.id
     where o.kind = 'rental' and o.status <> 'cancelled'
       /* Open stops, and the ones completed in this delivery month (25th–24th). */
       and (o.status <> 'completed'
            or coalesce((select d.completed_at from deliveries d where d.order_id = o.id), o.updated_at) >= $1)
       /* v89: this driver's stops, and any sent to nobody. */
       and ${visibleToDriver('$2')}
     order by a.route_seq, c.name, oi.position nulls last, oi.product_name`,
    [deliveryMonth().start, req.auth!.driverId]
  );

  const areaMap = new Map<string, { name: string; routeSeq: number; orders: Map<string, any> }>();
  for (const r of rows) {
    if (!areaMap.has(r.area)) areaMap.set(r.area, { name: r.area, routeSeq: r.route_seq, orders: new Map() });
    const area = areaMap.get(r.area)!;
    if (!area.orders.has(r.order_id)) {
      const customer: DriverCustomer = {
        id: r.customer_id,
        name: r.customer_name,
        address: r.customer_address,
        area: r.area,
        place: r.customer_place,
        waterType: r.water_type,
        monthlyQuota: Number(r.monthly_quota),
        deliveryNotes: r.delivery_notes,
        bottleBalance: r.bottle_balance,
        active: true
      };
      area.orders.set(r.order_id, {
        order: {
          id: r.order_id,
          reference: r.reference,
          customerId: r.customer_id,
          kind: 'rental',
          category: null,
          serviceType: null,
          typeLabel: r.type_label,
          source: r.source,
          fulfilment: r.fulfilment,
          status: r.status,
          hasBottles: r.has_bottles,
          notes: r.notes,
          scheduledMonth: null,
          bottlesExpected: bottlesExpectedOf(r),
          dispenserServiceDue: !!r.dispenser_service_due,
          ...(r.labour_only ? { labourOnly: true } : {}),
          ...paymentOf(r.payment),
          notDelivered: notDeliveredOf(r),
          attempts: r.not_delivered_count ?? 0,
          opensOn: dayOf(r.opens_on),
          opensWhy: r.opens_why ?? null,
          ...(r.status === 'completed' && r.done_at ? { completedAt: new Date(r.done_at).toISOString() } : {}),
          ...(r.done_by_id ? { doneBy: { driverId: r.done_by_id, name: r.done_by_name ?? '' } } : {}),
          items: []
        },
        customer
      });
    }
    area.orders.get(r.order_id).order.items.push({
      id: r.item_id,
      productName: r.product_name,
      qtyOrdered: r.qty_ordered,
      qtyDelivered: r.qty_delivered
    });
  }

  const areas = Array.from(areaMap.values())
    .sort((a, b) => a.routeSeq - b.routeSeq)
    .map((a) => ({ name: a.name, routeSeq: a.routeSeq, stops: Array.from(a.orders.values()) }));

  res.json({ areas });
});

driverRouter.get('/me/orders', requireRole('driver'), requireVehicleVerified, async (req, res) => {
  const kind = req.query.kind === 'other' ? 'other' : 'refill';
  // Branded water supply and product orders are their own sections on the
  // driver's device now, rather than two headings inside one "Other" list —
  // they are different work with different handling, and a branded run that
  // the customer is collecting is not a delivery at all. Narrowing here
  // rather than in the client keeps a driver from pulling the whole book
  // down to show one section of it.
  const category = typeof req.query.category === 'string' ? req.query.category : null;
  /* Open jobs, and the ones completed in this delivery month (25th–24th). */
  let orders = await listOrdersByKind(kind, deliveryMonth().start);
  /* v89: this driver's orders, and any sent to nobody (services/assignment.ts). */
  orders = orders.filter((o) => driverMayWork(o, req.auth!.driverId).ok);
  // Filter Service and Installations are the technician role's exclusive categories — drivers
  // don't see them here, so the same order is never handled (or double-completed) by two roles.
  if (kind === 'other') {
    orders = orders.filter((o) => !TECHNICIAN_CATEGORIES.includes(o.category as TechnicianCategory));
    if (category) orders = orders.filter((o) => o.category === category);
  }
  /* One query for every customer on the sheet, not one per order.
     Promise.all made the thirty-one requests concurrently, which hid
     the problem on a fast connection and exposed it on a tablet. */
  const customers = await getCustomersByIds(orders.map((o) => o.customerId));
  const withCustomers = orders.map((o) => {
    const c = customers.get(o.customerId);
    return { order: o, customer: c ? toDriverProjection(c) : null };
  });
  res.json({ orders: withCustomers });
});

// Driver-safe aggregate: counts only, no customer identities or contact details, so this is
// fine to expose to drivers even though the full customer list (GET /customers) is management-only.
driverRouter.get('/me/exposure', requireRole('driver'), async (_req, res) => {
  const { rows } = await pool.query<{ bottle_balance: number }>('select bottle_balance from customers');
  let owing = 0;
  let owed = 0;
  let square = 0;
  let netOut = 0;
  for (const r of rows) {
    netOut += r.bottle_balance;
    if (r.bottle_balance > 0) owing++;
    else if (r.bottle_balance < 0) owed++;
    else square++;
  }
  res.json({ owing, owed, square, netOut });
});

// v143: the driver's own licence and PrDP expiry, as the office keeps them (nothing is blocked by them).
driverRouter.get('/me/expiry', requireRole('driver', 'technician'), async (req, res) => {
  const { rows: [r] } = await pool.query<{ licence: string | null; prdp: string | null }>(
    `select to_char(licence_expires, 'YYYY-MM-DD') as licence, to_char(prdp_expires, 'YYYY-MM-DD') as prdp
       from driver_expiry where driver_id = $1`, [req.auth!.driverId]);
  res.json({ licence: r?.licence ?? null, prdp: r?.prdp ?? null });
});

// Dashboard customer search: name/address/area only (no contact details), with the customer's
// open rental order id so a result tap can go straight to the customer screen like the run sheet does.
driverRouter.get('/me/customers/search', requireRole('driver'), async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) return res.json({ results: [] });
  const { rows } = await pool.query<{ id: string; name: string; address: string; area: string; order_id: string | null }>(
    `select c.id, c.name, c.address, c.area, o.id as order_id
     from customers c
     left join lateral (
       select id from orders where customer_id = c.id and kind = 'rental' order by created_at limit 1
     ) o on true
     where c.active = true and (c.name || ' ' || c.address || ' ' || c.area) ilike $1
     order by c.name
     limit 6`,
    [`%${q}%`]
  );
  res.json({ results: rows.map((r) => ({ id: r.id, name: r.name, address: r.address, area: r.area, rentalOrderId: r.order_id })) });
});

driverRouter.get('/customers/:id', async (req, res) => {
  const c = await getCustomer(req.params.id);
  if (!c) return res.status(404).json({ error: 'Customer not found.' });
  // Both drivers and technicians get the contact-stripped projection; only management sees
  // phone/email.
  if (req.auth!.role !== 'management') return res.json({ customer: toDriverProjection(c) });
  res.json({ customer: c });
});

// Technician's only screens: Filter Service and Installations, each its own separate menu
// section on the device (kept apart deliberately — different jobs, different day) — no round,
// no refills, no other categories, no customer contact info. One endpoint, category-scoped,
// rather than two near-identical routes.
interface TechnicianOrderRow {
  done_by_id?: string | null;
  done_by_name?: string | null;
  done_at?: Date | string | null;
  bottles_to_deliver: number | null;
  bottles_to_collect: number | null;
  bottles_to_place: number | null;
  bottles_to_place_swap: number | null;
  opens_on: Date | string | null;
  opens_why: 'rescheduled' | 'planned' | null;
  assigned_name: string | null;
  assigned_driver_id: string | null;
  order_id: string;
  reference: string;
  category: string | null;
  service_type: string | null;
  type_label: string;
  source: string;
  status: Order['status'];
  has_bottles: boolean;
  fulfilment: Order['fulfilment'];
  notes: string;
  customer_id: string;
  customer_name: string;
  customer_address: string;
  customer_place: string | null;
  customer_area: string;
  water_type: 'mineralised' | 'alkaline';
  monthly_quota: string;
  delivery_notes: string;
  bottle_balance: number;
  item_id: string | null;
  product_name: string | null;
  qty_ordered: number | null;
  qty_delivered: number | null;
  item_ref: string | null;
  payment?: OrderPayment | { none: true } | null;
}

// One query with its joins rather than "list every 'other' order, then fetch each customer
// separately" — that was a round trip per row, which is what made this list slow to appear.
driverRouter.get('/me/technician-orders', requireRole('technician'), async (req, res) => {
  const category = req.query.category;
  if (!TECHNICIAN_CATEGORIES.includes(category as TechnicianCategory)) {
    return res.status(400).json({ error: `category must be one of: ${TECHNICIAN_CATEGORIES.join(', ')}` });
  }

  const { rows } = await pool.query<TechnicianOrderRow>(
    `select o.id as order_id, o.reference, o.category, o.service_type, o.type_label, o.source, o.status,
            o.has_bottles, o.fulfilment, o.notes, o.bottles_to_deliver, o.bottles_to_collect, o.bottles_to_place, o.bottles_to_place_swap, o.opens_on, o.opens_why,
            o.payment, o.assigned_name, o.assigned_driver_id, c.id as customer_id, c.name as customer_name, c.address as customer_address,
            c.area as customer_area, c.place as customer_place, c.water_type, c.monthly_quota, c.delivery_notes, c.bottle_balance,
            oi.id as item_id, oi.product_name, oi.qty_ordered, oi.qty_delivered, oi.ref as item_ref,
            coalesce(jc.closed_at, (select d.completed_at from deliveries d where d.order_id = o.id), case when o.status = 'completed' then o.updated_at end) as done_at,
            (select dl.driver_id from deliveries dl where dl.order_id = o.id) as done_by_id,
            (select dr.name from deliveries dl join drivers dr on dr.id = dl.driver_id where dl.order_id = o.id) as done_by_name
     from orders o
     join customers c on c.id = o.customer_id
     left join order_items oi on oi.order_id = o.id
     left join job_cards jc on jc.order_id = o.id
     where o.kind = 'other' and o.category = $1 and o.status <> 'cancelled'
       and ${visibleToTechnician('$2')}
       /* Open jobs, and the ones finished in this delivery month (25th–24th). */
       and (o.status <> 'completed'
            or coalesce(jc.closed_at, (select d.completed_at from deliveries d where d.order_id = o.id), o.updated_at) >= $3)
     order by o.created_at, oi.position nulls last, oi.product_name`,
    [category, req.auth!.driverId, deliveryMonth().start]
  );

  const byOrder = new Map<string, { order: Order; customer: DriverCustomer }>();
  for (const r of rows) {
    if (!byOrder.has(r.order_id)) {
      byOrder.set(r.order_id, {
        order: {
          id: r.order_id,
          reference: r.reference,
          customerId: r.customer_id,
          kind: 'other',
          category: r.category,
          serviceType: r.service_type,
          typeLabel: r.type_label,
          source: r.source,
          fulfilment: r.fulfilment,
          status: r.status,
          hasBottles: r.has_bottles,
          notes: r.notes,
          scheduledMonth: null,
          bottlesExpected: bottlesExpectedOf(r),
          assignedTo: r.assigned_name ? { name: r.assigned_name, driverId: r.assigned_driver_id } : null,
          opensOn: dayOf(r.opens_on),
          opensWhy: r.opens_why ?? null,
          /* Stage C (N6): a technician's job made from an invoice shows To pay as a driver's order does. */
          ...paymentOf(r.payment),
          ...(r.status === 'completed' && r.done_at ? { completedAt: new Date(r.done_at).toISOString() } : {}),
          ...(r.done_by_id ? { doneBy: { driverId: r.done_by_id, name: r.done_by_name ?? '' } } : {}),
          items: []
        },
        customer: {
          id: r.customer_id,
          name: r.customer_name,
          address: r.customer_address,
          area: r.customer_area,
          place: r.customer_place,
          waterType: r.water_type,
          monthlyQuota: Number(r.monthly_quota),
          deliveryNotes: r.delivery_notes,
          bottleBalance: r.bottle_balance,
          active: true
        }
      });
    }
    if (r.item_id) {
      byOrder.get(r.order_id)!.order.items.push({
        id: r.item_id,
        productName: r.product_name ?? '',
        qtyOrdered: r.qty_ordered ?? 0,
        qtyDelivered: r.qty_delivered,
        ref: r.item_ref
      });
    }
  }

  res.json({ orders: Array.from(byOrder.values()) });
});

/* v113 (DRV-03, WT-15, §17): the bottom navigation's counts in one small
   round trip, for the signed-in driver or technician. The app asks again on
   a timer, when it comes back to the front, after each screen and when a
   push arrives — so a job sent, completed, cancelled or moved shows on the
   menu without opening each list. Counted over exactly what the lists show
   (the same visibility rules), and a count is only a pointer: the list, read
   from the server, is the truth (DI-18). */
driverRouter.get('/me/nav-counts', requireRole('driver', 'technician'), async (req, res) => {
  const me = req.auth!.driverId;
  if (req.auth!.role === 'technician') {
    const { rows } = await pool.query<{ category: string; status: Order['status']; count: string }>(
      `select o.category, o.status, count(*)::text as count
       from orders o
       left join job_cards jc on jc.order_id = o.id
       where o.kind = 'other' and o.category = any($1) and o.status in ('pending', 'in_progress') and ${visibleToTechnician('$2')}
       group by o.category, o.status`,
      [TECHNICIAN_CATEGORIES as unknown as string[], me]
    );
    const open = (category: string) => rows.filter((r) => r.category === category).reduce((n, r) => n + Number(r.count), 0);
    /* PH-MENUS: each of the technician's menus with its own count. */
    return res.json({ role: 'technician', filterService: open('filter_service'), installations: open('installation'), callouts: open('callout'),
      dispensers: open('dispenser'), at: new Date().toISOString() });
  }
  const month = deliveryMonth().start;
  const { rows: run } = await pool.query<{ total: string; done: string }>(
    `select count(*)::text as total, count(*) filter (where o.status = 'completed')::text as done
     from orders o
     join customers c on c.id = o.customer_id
     join areas a on a.name = c.area
     where o.kind = 'rental' and o.status <> 'cancelled'
       and (o.status <> 'completed'
            or coalesce((select d.completed_at from deliveries d where d.order_id = o.id), o.updated_at) >= $1)
       and ${visibleToDriver('$2')}`,
    [month, me]
  );
  const waiting = async (kind: 'refill' | 'other', category?: string) => {
    let orders = (await listOrdersByKind(kind, month)).filter((o) => driverMayWork(o, me).ok && o.status !== 'completed');
    if (kind === 'other') orders = orders.filter((o) => !TECHNICIAN_CATEGORIES.includes(o.category as TechnicianCategory) && o.category === category);
    return orders.length;
  };
  const [refill, branded, products] = await Promise.all([waiting('refill'), waiting('other', 'branded_water'), waiting('other', 'product')]);
  res.json({ role: 'driver', run: { total: Number(run[0]?.total ?? 0), done: Number(run[0]?.done ?? 0) },
    refill, branded, products, at: new Date().toISOString() });
});

// Home-screen counts in one round trip, so the dashboard doesn't fire a request per section
// and then wait on the slowest of them.
driverRouter.get('/me/technician-summary', requireRole('technician'), async (req, res) => {
  /* Counted over the same jobs the lists show: this technician's own, and those for nobody. */
  const { rows } = await pool.query<{ category: string; status: Order['status']; count: string }>(
    `select o.category, o.status, count(*)::text as count
     from orders o
     left join job_cards jc on jc.order_id = o.id
     where o.kind = 'other' and o.category = any($1) and ${visibleToTechnician('$2')}
     group by o.category, o.status`,
    [TECHNICIAN_CATEGORIES as unknown as string[], req.auth!.driverId]
  );

  const tally = (category: string, status: string) =>
    Number(rows.find((r) => r.category === category && r.status === status)?.count ?? 0);

  res.json({
    filterService: {
      waiting: tally('filter_service', 'pending'),
      inProgress: tally('filter_service', 'in_progress'),
      completed: tally('filter_service', 'completed')
    },
    installation: {
      waiting: tally('installation', 'pending'),
      inProgress: tally('installation', 'in_progress'),
      completed: tally('installation', 'completed')
    },
    /* PH-MENUS: call-outs (and site visits, repairs) and dispenser services, each their own. */
    callout: {
      waiting: tally('callout', 'pending'),
      inProgress: tally('callout', 'in_progress'),
      completed: tally('callout', 'completed')
    },
    dispenser: {
      waiting: tally('dispenser', 'pending'),
      inProgress: tally('dispenser', 'in_progress'),
      completed: tally('dispenser', 'completed')
    }
  });
});

// Direct screen loads (fulfil/sign/summary/note/customer) navigate straight to an order by id
// — e.g. after a refresh — without the round list in memory, so this fetches one order + its
// customer (projected for drivers) plus its delivery record if the order is already completed.
driverRouter.get('/orders/:id', async (req, res) => {
  const order = await getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (req.auth!.role === 'technician' && !isTechnicianOrder(order)) {
    return res.status(403).json({ error: 'Not permitted for this role.', code: 'wrong_role' });
  }
  if (req.auth!.role === 'technician') {
    const may = await technicianMayWork(order, req.auth!.driverId);
    if (!may.ok) return res.status(403).json({ error: may.error, code: 'not_your_job' });
  }
  if (req.auth!.role === 'driver') {
    const may = driverMayWork(order, req.auth!.driverId);
    if (!may.ok) return res.status(403).json({ error: may.error, code: 'not_your_job' });
  }
  const c = await getCustomer(order.customerId);
  if (!c) return res.status(404).json({ error: 'Customer not found.' });
  const role = req.auth!.role;
  const customer = role !== 'management' ? toDriverProjection(c) : c;
  const found = order.status === 'completed' ? await getDeliveryByOrder(order.id) : null;
  /* Where an emailed note went, in no more than this person may see. */
  const delivery = found ? { ...found, emailSentTo: shownTo(found.emailSentTo, role) } : null;
  /* The customer's email as Puriflow Ops sent it with the customer, so
     the delivery note (or job card) can go with one tap. */
  /* v134: whether the note is going to the customer by itself right now, or that failed. */
  const auto = found ? deliveryAutoState(found.id) : isTechnicianOrder(order) ? await jobCardAutoStateByOrder(order.id) : null;
  res.json({ order, customer, delivery, emailTo: emailTargetFor(c.email, role, auto) });
});

driverRouter.get('/customers/:id/history', async (req, res) => {
  res.json({ history: await listHistoryForCustomer(req.params.id) });
});

driverRouter.post('/orders/:id/complete', requireRole('driver', 'technician'), requireVehicleVerified, async (req, res) => {
  const parsed = completionPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
  }
  const order = await getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });

  // A technician's login only ever shows filter-service orders, but the order id in the URL
  // is driver-supplied — enforce the same restriction server-side rather than trusting the
  // client not to guess a rental or refill order id.
  if (req.auth!.role === 'technician' && !isTechnicianOrder(order)) {
    /* G1 (Stage C round 2): coded, so a delivery kept on a phone is held for its driver, not refused, under a technician's login. */
    return res.status(403).json({ error: 'Technicians can only complete Filter Service orders.', code: 'wrong_role' });
  }
  if (req.auth!.role === 'technician') {
    const may = await technicianMayWork(order, req.auth!.driverId);
    if (!may.ok) return res.status(403).json({ error: may.error, code: 'not_your_job' });
  }
  /* v89: a delivery sent to another driver is theirs to complete. */
  if (req.auth!.role === 'driver') {
    const may = driverMayWork(order, req.auth!.driverId);
    if (!may.ok) return res.status(403).json({ error: may.error, code: 'not_your_job' });
  }
  if (order.status !== 'completed' && refuseUntilOpen(order, res)) return;

  // Audit stamp uses the employee number, not the SA ID number: the ID is hashed at rest
  // (Backend Spec.md §5) and therefore cannot be recovered to store in plaintext elsewhere,
  // and a second plaintext copy of a national ID number would itself be a POPIA liability.
  // Employee number is unique, non-sensitive, and equally sufficient for the audit trail (§11).
  const driverRecord = await getDriverById(req.auth!.driverId);
  try {
    const result = await completeOrder(
      order.id,
      req.auth!.driverId,
      driverRecord?.employee_no ?? 'UNKNOWN',
      req.auth!.vehicleRegistration ?? null,
      parsed.data
    );
    res.status(result.alreadyCompleted ? 200 : 201).json({
      delivery: result.delivery,
      alreadyCompleted: result.alreadyCompleted,
      ...(result.afterCancel
        ? { afterCancel: true, message: 'Recorded. The office had cancelled this order — they have been told to check it.' }
        : {})
    });
    // Fire-and-forget: notify Puriflow ops if this order came in through their intake webhook.
    // Never awaited here — ops being slow or down must never delay or fail a driver's completion.
    if (!result.alreadyCompleted) {
      void notifyOpsFulfillment(order.id).catch((err) => console.error('[ops-callback] unexpected failure', err));
      /* v134: the signed note to the customer by itself, when the office has switched it on. */
      void emailNoteByItself(order.id, result.delivery.id).catch((err) => console.error('[email] note by itself', err));
    }
  } catch (err) {
    if (err instanceof CompletionValidationError) {
      return res.status(422).json({ error: err.message });
    }
    /* v132: another driver signed for it first. What this driver signed is kept as it was, and
       the office is told; the phone drops it from its queue (code handled_by). */
    if (err instanceof HandledByError) {
      const first = await getDriverById(err.delivery.driverId);
      const at = timeOfDay(err.delivery.completedAt);
      await pool.query(
        `insert into second_completions (order_id, driver_id, handled_by_driver_id, payload) values ($1, $2, $3, $4)`,
        [order.id, req.auth!.driverId, err.delivery.driverId, JSON.stringify(parsed.data)]
      );
      const externalReference = await getIntegrationExternalReference(order.id);
      if (externalReference) {
        void reportToOps({
          kind: 'second-completion',
          externalReference,
          reference: order.reference,
          driver: driverRecord?.name ?? 'A driver',
          handledBy: first?.name ?? 'another driver',
          handledAt: err.delivery.completedAt,
          delivered: parsed.data.bottlesDelivered ?? 0,
          collected: parsed.data.bottlesCollected ?? 0,
          at: new Date().toISOString()
        });
      }
      return res.status(409).json({
        error: `Handled by ${first?.name ?? 'another driver'} at ${at}. What you recorded was sent to the office to check.`,
        code: 'handled_by',
        handledBy: first?.name ?? null,
        at: err.delivery.completedAt
      });
    }
    throw err;
  }
});

/* "10:42", Johannesburg time. */
const timeOfDay = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });

/* ── Couldn't deliver (v96) ─────────────────────────────────────────
   The office, 1 October: "create an option for drivers to select whether
   delivery was fulfilled or not with a reason … the customer did not
   answer the phone to open the gate for us via the security gate, so we
   left." The driver picks the reason; the order leaves the to-do and goes
   back to the office, who are told at once (Notifications) and set a new
   date. Nothing moves in the bottle ledger: nothing was delivered. */
const notDeliveredSchema = z
  .object({
    reason: z.enum(NOT_DELIVERED_REASON_IDS),
    note: z.string().trim().max(300).optional()
  })
  .strict()
  .refine((b) => b.reason !== 'other' || (b.note ?? '').length >= 3, {
    message: 'Say what happened (a few words) when the reason is Other.',
    path: ['note']
  });

driverRouter.post('/orders/:id/not-delivered', requireRole('driver'), requireVehicleVerified, async (req, res) => {
  const parsed = notDeliveredSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
  }
  const order = await getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  const may = driverMayWork(order, req.auth!.driverId);
  if (!may.ok) return res.status(403).json({ error: may.error, code: 'not_your_job' });
  if (refuseUntilOpen(order, res)) return;
  /* Ops v217.7 (W69): "Refilled with another company" is a rental's month only. */
  if (!notDeliveredReasonsFor(order.kind).some((r) => r.id === parsed.data.reason)) {
    return res.status(422).json({ error: 'That reason is for a rental\'s monthly water.' });
  }

  const note = parsed.data.note?.trim() || null;
  const marked = await markNotDelivered(order.id, req.auth!.driverId, parsed.data.reason, note);
  if (!marked.ok) {
    return res.status(409).json({
      error:
        marked.status === 'completed'
          ? 'This order is already delivered and signed.'
          : marked.status === 'cancelled'
            ? 'The office cancelled this order.'
            : 'This order can no longer be changed.'
    });
  }
  const after = await getOrder(order.id);
  /* The office hears of it once, however often the phone repeats itself. */
  if (!marked.repeat) {
    const externalReference = await getIntegrationExternalReference(order.id);
    const driver = await getDriverById(req.auth!.driverId);
    if (externalReference) {
      void reportToOps({
        kind: 'not-delivered',
        externalReference,
        reference: order.reference,
        reason: parsed.data.reason,
        label: notDeliveredLabel(parsed.data.reason),
        note,
        driver: driver?.name ?? 'The driver',
        at: new Date().toISOString(),
        attempt: after?.attempts ?? 1
      });
    }
  }
  res.status(marked.repeat ? 200 : 201).json({ order: after, repeat: marked.repeat });
});

/* v105: "Ask the office to call them". At the gate with no answer, the
   driver cannot phone the customer — customers' numbers never reach a
   driver's phone — so the office is asked to, at once, with the number on
   their side (Notifications → Deliveries & drivers). Once every three
   minutes per order: a second tap inside that says it was asked. Needs
   signal; a call asked for an hour later helps nobody. */
const callSchema = z.object({ note: z.string().trim().max(300).optional() }).strict();
const CALL_AGAIN_MS = 3 * 60_000;

driverRouter.post('/orders/:id/call-customer', requireRole('driver'), requireVehicleVerified, async (req, res) => {
  const parsed = callSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(422).json({ error: 'A note of up to 300 characters.' });
  const order = await getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  const may = driverMayWork(order, req.auth!.driverId);
  if (!may.ok) return res.status(403).json({ error: may.error, code: 'not_your_job' });
  if (order.status === 'completed' || order.status === 'cancelled') {
    return res.status(409).json({ error: order.status === 'completed' ? 'This order is already delivered and signed.' : 'The office cancelled this order.' });
  }
  const externalReference = await getIntegrationExternalReference(order.id);
  if (!externalReference) return res.status(409).json({ error: 'This order did not come from Puriflow Ops, so the office cannot be asked from here. Use Team chat.' });
  const recent = await pool.query<{ created_at: Date }>(
    `select created_at from ops_events where kind = 'call-customer' and payload->>'externalReference' = $1
      order by created_at desc limit 1`,
    [externalReference]
  );
  const last = recent.rows[0]?.created_at;
  if (last && Date.now() - last.getTime() < CALL_AGAIN_MS) {
    return res.json({ asked: true, repeat: true, at: last.toISOString() });
  }
  const driver = await getDriverById(req.auth!.driverId);
  const at = new Date().toISOString();
  await reportToOps({
    kind: 'call-customer',
    externalReference,
    reference: order.reference,
    driver: driver?.name ?? 'The driver',
    at,
    note: parsed.data.note?.trim() || null
  });
  res.status(201).json({ asked: true, repeat: false, at });
});

/* G1 (the owner's quality reset, 16 November; PF-2611-00155): the phone keeps work it could not send for the person who did
   it. While someone else is signed in on that phone it is held there, never sent under the wrong login, and the office is
   told: on the Service Book's row and in Notifications. Told once per record and steps (the phone asks again only after
   12 hours). Nothing about the order changes here. */
const KEPT_STEPS = ['checked-in', 'saved', 'checked-out', 'completed', 'delivered', 'not-delivered'] as const;
const keptSchema = z.object({
  items: z.array(z.object({
    orderId: z.string().uuid(),
    keptForId: z.string().uuid().nullable().optional(),
    what: z.enum(['job-card', 'delivery']),
    steps: z.array(z.enum(KEPT_STEPS)).min(1).max(KEPT_STEPS.length),
    queuedAt: z.string().datetime().nullable().optional()
  })).min(1).max(20)
});
const keptLimit = rateLimit({ windowMs: 60_000, max: 12, message: 'Too many at once.' });
driverRouter.post('/me/kept-on-phone', keptLimit, requireRole('driver', 'technician', 'coordinator', 'workshop'), async (req, res) => {
  const parsed = keptSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(422).json({ error: 'A list of up to 20 records.' });
  const me = await getDriverById(req.auth!.driverId);
  const results: { orderId: string; told: boolean; keptFor?: string }[] = [];
  for (const it of parsed.data.items) {
    const order = await getOrder(it.orderId);
    const externalReference = order ? await getIntegrationExternalReference(order.id) : null;
    /* Gone, closed, not from the office, or the wrong kind of work: nothing to tell, and nothing to ask again. */
    if (!order || !externalReference || order.status === 'cancelled' || order.status === 'completed'
      || (it.what === 'job-card') !== isTechnicianOrder(order)) { results.push({ orderId: it.orderId, told: true }); continue; }
    /* Whose it is, as this server knows the job: its assignee, or the technician who checked in. A name the phone
       sends is taken only when it is one of those, or when the job has nobody yet; never the caller's own. */
    const card = isTechnicianOrder(order) ? await getJobCardByOrder(order.id) : null;
    const known = [order.assignedTo?.driverId, card?.technicianId].filter((x): x is string => !!x);
    const claimed = it.keptForId && (known.length === 0 || known.includes(it.keptForId)) ? await getDriverById(it.keptForId) : null;
    const forId = claimed?.id ?? known[0] ?? null;
    if (forId && forId === req.auth!.driverId) { results.push({ orderId: it.orderId, told: false }); continue; }
    const keptFor = claimed?.name ?? order.assignedTo?.name ?? (card?.technicianId ? card.technicianName : null) ?? 'The person who did it';
    const steps = [...new Set(it.steps)].sort((a, b) => KEPT_STEPS.indexOf(a) - KEPT_STEPS.indexOf(b));
    /* Told once per job and person (the phone tells once; this is the server's own guard). */
    const recent = await pool.query(
      `select 1 from ops_events where kind = 'kept-on-phone' and payload->>'externalReference' = $1
          and payload->>'keptFor' = $2 and created_at > now() - interval '12 hours' limit 1`,
      [externalReference, keptFor]
    );
    if (!recent.rowCount) {
      await reportToOps({
        kind: 'kept-on-phone', externalReference, reference: order.reference, what: it.what, keptFor,
        signedInAs: me?.name ?? 'Someone else', steps, queuedAt: it.queuedAt ?? null, at: new Date().toISOString()
      });
    }
    results.push({ orderId: it.orderId, told: true, keptFor });
  }
  res.json({ results });
});

const dutySchema = z.object({ on: z.boolean() });

driverRouter.post('/duty', requireRole('driver'), async (req, res) => {
  const parsed = dutySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected { on: boolean }.' });
  await setDuty(req.auth!.driverId, parsed.data.on, req.auth!.vehicleRegistration ?? null);
  res.status(204).end();
});

/* V10.1 A1: a fix carries the time the phone took it (at) and the phone's id for it (fixId), so one taken with no signal
   is written at its own time when it is sent later, and a fix sent twice is written once. A time in the future (beyond
   a phone clock's drift) or older than two days is not believed: a live fix is then written at the time it arrived, and
   a kept one is left out. */
const FIX_MAX_AGE_MS = 48 * 3_600_000;
const FIX_CLOCK_DRIFT_MS = 5 * 60_000;
const fixSchema = z.object({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().nullable().optional(),
  at: z.string().datetime({ offset: true }).optional(), fixId: z.string().trim().min(8).max(64).optional(),
  vehicle: z.string().trim().max(20).nullable().optional()
});
const positionSchema = fixSchema;
/* A kept fix's time, put right by how far the phone's clock is off (its clock when it sent, against the server's): too
   old (two days) or in the future, it is not believed. */
const atOf = (at: string | undefined, now = Date.now(), offset = 0): Date | null | 'bad' => {
  if (!at) return null;
  const t = Date.parse(at) + offset;
  return t > now + FIX_CLOCK_DRIFT_MS || t < now - FIX_MAX_AGE_MS ? 'bad' : new Date(t);
};

driverRouter.post('/positions', requireRole('driver'), async (req, res) => {
  const parsed = positionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected { lat, lng, accuracyM?, at?, fixId? }.' });
  /* Stage C (M4): a live position is the server's now unless the phone's own time is within five minutes of it (a phone
     whose clock is hours out must not put the van on the office's map hours ago). */
  const at = atOf(parsed.data.at);
  const live = at instanceof Date && Math.abs(at.getTime() - Date.now()) <= FIX_CLOCK_DRIFT_MS ? at : null;
  await insertPosition({
    driverId: req.auth!.driverId,
    vehicleRegistration: req.auth!.vehicleRegistration ?? null,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    accuracyM: parsed.data.accuracyM ?? null,
    at: live,
    fixId: parsed.data.fixId ?? null
  });
  res.status(204).end();
});

/* V10.1 A1: the fixes kept on the phone while it had no signal, sent together when it is back (oldest first, up to 500
   a time). Each is written at the time it was taken, for the van it was taken in; one already written (its fixId) is
   not written again; one too old or in the future is left out and counted. Each fix is checked on its own — one the
   phone got wrong is left out, never the batch refused (the phone would let the good ones go with it). */
const keptFixSchema = fixSchema.extend({ at: z.string().datetime({ offset: true }), fixId: z.string().trim().min(8).max(64) });
const fixBatchSchema = z.object({ fixes: z.array(z.unknown()).min(1).max(500), sentAt: z.string().datetime({ offset: true }).optional() });

driverRouter.post('/positions/batch', requireRole('driver'), async (req, res) => {
  const parsed = fixBatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected { fixes: [{ lat, lng, accuracyM?, at, fixId }] } (1 to 500).', code: 'bad_batch' });
  const now = Date.now();
  /* Stage C (M4): a phone whose clock is off by more than a minute has every kept time moved by the same amount. */
  const sent = parsed.data.sentAt ? Date.parse(parsed.data.sentAt) : NaN;
  const offset = Number.isFinite(sent) && Math.abs(now - sent) > 60_000 && Math.abs(now - sent) < FIX_MAX_AGE_MS ? now - sent : 0;
  const kept = parsed.data.fixes.map((raw) => {
    const f = keptFixSchema.safeParse(raw);
    return f.success ? { ...f.data, when: atOf(f.data.at, now, offset) } : null;
  });
  const good = kept.filter((f): f is NonNullable<typeof f> & { when: Date } => !!f && f.when !== 'bad');
  /* Stage C round 2 (LOW 2): a kept fix names its van; only the session's van or one this driver drove in the last two
     days is taken (else the session's), so kilometres cannot be put on another van. */
  const driverId = req.auth!.driverId;
  const own = req.auth!.vehicleRegistration ?? null;
  const { rows: drove } = await pool.query<{ v: string }>(
    `select distinct vehicle_registration as v from driver_positions
      where driver_id = $1 and vehicle_registration is not null and recorded_at > now() - interval '50 hours'`, [driverId]);
  const mayName = new Set([own, ...drove.map((r) => r.v)].filter(Boolean));
  const written = await insertPositions(driverId, own,
    good.map((f) => ({ lat: f.lat, lng: f.lng, accuracyM: f.accuracyM ?? null, at: f.when, fixId: f.fixId,
      vehicle: f.vehicle && mayName.has(f.vehicle) ? f.vehicle : null })));
  /* The kilometres of a day already closed (services/dailyKm.ts works out today and an open yesterday only) are worked
     out again with the positions that came late — this driver's day only, before answering (round 2 LOW 4: nothing
     left waiting in memory for a restart to lose; round 1 M5: never every driver's day). */
  if (written > 0) {
    const sa = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
    const today = sa(now);
    for (const d of new Set(good.map((f) => sa(f.when.getTime())))) {
      if (d < today) await rollUpDay(d, driverId).catch((e) => console.warn(`[daily-km] ${d}: ${String(e).slice(0, 160)}`));
    }
  }
  res.json({ received: parsed.data.fixes.length, written, alreadyHad: good.length - written, leftOut: kept.length - good.length });
});

// Puriflow's vehicle master list — not sensitive, so any signed-in role can read it. Used on
// the technician job card so "vehicle used" is picked from this list (per Puriflow ops) rather
// than free-typed, the same way a driver's vehicle registration is verified against it at login.
driverRouter.get('/vehicles', async (_req, res) => {
  const { rows } = await pool.query<{ registration: string; description: string; active: boolean }>(
    'select registration, description, active from vehicles where active = true order by registration'
  );
  res.json({ vehicles: rows });
});

async function loadTechnicianOrder(req: Request, res: Response): Promise<Order | null> {
  const order = await getOrder(req.params.orderId);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return null;
  }
  if (!isTechnicianOrder(order)) {
    res.status(403).json({ error: 'Job cards only apply to Filter Service and Installation orders.' });
    return null;
  }
  /* A job for another technician, or one somebody else has already checked in to. */
  const may = await technicianMayWork(order, req.auth!.driverId);
  if (!may.ok) {
    res.status(403).json({ error: may.error, code: 'not_your_job' });
    return null;
  }
  return order;
}

/* A job card as a technician sees it: where its progress email went, in
   part ("th••••@gmail.com"), like every customer contact detail. */
const jc = <T extends { progressEmailSentTo: string | null } | null>(card: T): T =>
  (card ? { ...card, progressEmailSentTo: shownTo(card.progressEmailSentTo, 'technician') } : card) as T;

// A job card is created lazily on first open — the technician's order list has no "start" step
// separate from opening the order, so the first GET is what brings the row into existence.
/* v219.8 (P1-8): extra time asked from inside the app in the last 15 minutes before the close (a job still open at
   18:50); answered by Management in Puriflow Ops. */
driverRouter.post('/extra-time', async (req, res) => {
  const p = z.object({
    minutes: z.coerce.number().int().refine((n) => (EXTRA_MINUTES as readonly number[]).includes(n), { message: 'Choose 30 minutes, 1 hour or 2 hours.' }),
    reason: z.string().trim().min(3, 'Say in a few words what you need to finish.').max(300, 'Keep it under 300 characters.')
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message ?? 'Invalid request.' });
  if (req.auth!.viewBy) return res.status(403).json({ error: 'A worker\'s view cannot ask for time.' });
  const { rows: [d] } = await pool.query<{ id: string; name: string; role: string; branch: string | null; login_code: string }>(
    'select id::text, name, role, branch, login_code from drivers where id = $1', [req.auth!.driverId]);
  if (!d || !roleIsTimeRestricted(d.role as never)) return res.status(403).json({ error: 'This login has no sign-in hours.' });
  try {
    const out = await askForExtraTime(d, p.data.minutes, p.data.reason, { fromApp: true });
    res.status(out.again ? 200 : 201).json(out);
  } catch (e) {
    if (e instanceof ExtraTimeRefusal) return res.status(e.status).json({ error: e.message, code: e.code });
    throw e;
  }
});
driverRouter.get('/extra-time', async (req, res) => {
  const until = await activeExtraTime(req.auth!.driverId);
  res.json({ closesInMinutes: minutesToClose(), askBeforeMinutes: ASK_BEFORE_CLOSE_MINUTES, until: until ? until.toISOString() : null, minutes: EXTRA_MINUTES });
});

driverRouter.get('/jobcards/:orderId', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  let jobCard = await getJobCardByOrder(order.id);
  if (!jobCard) jobCard = await createJobCard(order.id, req.auth!.driverId);
  res.json({ jobCard: jc(jobCard) });
});

/* SiteVision Phase 4: an installation's approved plan (the lines to fit and the layout drawn at the evaluation), asked of
   the office by the job's own reference. None for a job with no evaluation behind it; never a price. */
driverRouter.get('/jobcards/:orderId/plan', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  const orderRef = await getIntegrationExternalReference(order.id);
  if (!orderRef) return res.json({ plan: null });
  const { ops, who } = await import('./surveys.js');
  const r = await ops({ op: 'plan', as: await who(req), orderRef });
  if (r.status >= 300) return res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: typeof r.body?.error === 'string' ? r.body.error : r.body?.error?.message ?? `The office answered ${r.status}.` });
  res.json({ plan: r.body?.plan ?? null });
});

const clientTimestampSchema = z.object({ clientTimestamp: z.string().datetime().optional() });

/* v105: the office sees the job card on its way — checked in, progress
   saved, checked out — on the record's "Job card … is with …" panel in
   Puriflow Ops, before it is signed. Nothing about the service moves on
   this: the filter dates change only on the signed card (the fulfilment
   callback). A tick on its own is not reported; Save progress is. */
async function tellOfficeProgress(order: { id: string; reference: string; items: { ref?: string | null }[] }, card: JobCard | null, stage: 'checked-in' | 'saved' | 'checked-out') {
  if (!card) return;
  try {
    const externalReference = await getIntegrationExternalReference(order.id);
    if (!externalReference) return;
    const partsTotal = order.items.filter((it) => !!it.ref).length;
    await reportToOps({
      kind: 'job-progress',
      externalReference,
      reference: order.reference,
      jobCardNo: card.jobCardNo ?? null,
      technician: card.technicianName || 'The technician',
      stage,
      at: new Date().toISOString(),
      checkInAt: card.checkInAt,
      checkOutAt: card.checkOutAt,
      ...(partsTotal ? { partsDone: card.partsDone.length, partsTotal } : {})
    });
  } catch (err) {
    console.error('[ops-events] job progress not recorded', err);
  }
}

driverRouter.post('/jobcards/:orderId/check-in', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  const parsed = clientTimestampSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid clientTimestamp.' });
  if (refuseUntilOpen(order, res)) return;
  let jobCard = await getJobCardByOrder(order.id);
  if (!jobCard) jobCard = await createJobCard(order.id, req.auth!.driverId);
  await markOrderInProgress(order.id);
  const checkedIn = await checkInJobCard(jobCard.id, parsed.data.clientTimestamp, req.auth!.driverId);
  res.json({ jobCard: jc(checkedIn) });
  void tellOfficeProgress(order, checkedIn, 'checked-in');
});

driverRouter.post('/jobcards/:orderId/check-out', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  const parsed = clientTimestampSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid clientTimestamp.' });
  const jobCard = await getJobCardByOrder(order.id);
  if (!jobCard) return res.status(404).json({ error: 'Check in before checking out.' });
  const checkedOut = await checkOutJobCard(jobCard.id, parsed.data.clientTimestamp);
  res.json({ jobCard: jc(checkedOut) });
  void tellOfficeProgress(order, checkedOut, 'checked-out');
});

driverRouter.patch('/jobcards/:orderId', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  const parsed = jobCardPatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
  const jobCard = await getJobCardByOrder(order.id);
  if (!jobCard) return res.status(404).json({ error: 'Job card not found.' });
  /* Signed and closed is final: the customer signed what the card said, and the office was
     sent it. Notes, materials and the vehicle could still be changed afterwards — through a
     queued change from a phone that had been offline, or a second device. Not any more. */
  if (jobCard.status === 'closed') {
    return res.status(409).json({ error: 'This job card is signed and closed, so it can no longer be changed.', code: 'job_card_closed' });
  }
  /* A tick can only be for a part on this job card. */
  const partsDone = parsed.data.partsDone === undefined
    ? undefined
    : [...new Set(parsed.data.partsDone)].filter((itemId) => order.items.some((it) => it.id === itemId && !!it.ref));
  const { announce, dispenserAnswers: answers, calloutRecord: record, ...patch } = parsed.data;
  /* V10.1 CO-1: a call-out's record only on a call-out, and only the answers for this brief's own modules and fields. */
  const brief = order.callout ?? null;
  let calloutRecord: CalloutRecord | undefined;
  if (record !== undefined && brief) {
    /* CO-2 (Stage C S2): the card is kept at the version the saving phone has it on (a version this server knows, else the
       current one), so what the phone shows is what is saved — never its own answers dropped under another version. A
       phone keeps a card at the version it was started on (the card never changes a loaded record's version), so a v1
       card stays v1; two copies of one card saving at once is last-save-wins, as it was in CO-1. */
    /* Each answer only in its field's own shape; a pipe run's ends only among the things this card could ever name (CO-3
       Stage C B1, B2: worked out from no number sent, so nothing a phone sends can make the list large); the one rule the
       phone compares with (@puriflow/shared cleanCalloutRecord, CO-5 Stage C N5). */
    calloutRecord = cleanCalloutRecord(brief, record as CalloutRecord);
  }
  /* v219.8: an answer only for a check on this job's own list. */
  const def = order.dispenserCheck ?? null;
  const dispenserAnswers = answers === undefined || !def ? undefined
    : [...new Map(answers.filter((a) => def.checks.some((c) => c.key === a.key)).map((a) => [a.key, { key: a.key, answer: a.answer, note: a.note.trim() }])).values()];
  const saved = await patchJobCard(jobCard.id, { ...patch, partsDone, ...(dispenserAnswers ? { dispenserAnswers } : {}), ...(calloutRecord ? { calloutRecord } : {}) });
  res.json({ jobCard: jc(saved) });
  if (announce) void tellOfficeProgress(order, saved, 'saved');
});

driverRouter.post('/jobcards/:orderId/close', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  const parsed = closeJobCardSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
  const existing = await getJobCardByOrder(order.id);
  if (!existing) return res.status(404).json({ error: 'Job card not found.' });
  if (existing.status !== 'closed' && refuseUntilOpen(order, res)) return;

  try {
    const result = await closeJobCard(order.id, existing.id, parsed.data, order.dispenserCheck ?? null, order.callout ?? null);
    res.status(result.alreadyClosed ? 200 : 201).json({ jobCard: jc(result.jobCard), alreadyClosed: result.alreadyClosed });
    if (!result.alreadyClosed) {
      void notifyOpsFulfillment(order.id).catch((err) => console.error('[ops-callback] unexpected failure', err));
      /* v134: the closed job card to the customer by itself, when the office has switched it on. */
      void emailJobCardByItself(order.id).catch((err) => console.error('[email] job card by itself', err));
    }
  } catch (err) {
    if (err instanceof JobCardValidationError) return res.status(422).json({ error: err.message });
    throw err;
  }
});

const jobCardEmailSchema = z.union([
  z.object({ address: z.string().trim().email() }).strict(),
  z.object({ toCustomer: z.literal(true) }).strict()
]);

driverRouter.post('/jobcards/:orderId/email-progress', requireRole('technician'), async (req, res) => {
  const order = await loadTechnicianOrder(req, res);
  if (!order) return;
  const parsed = jobCardEmailSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.' });

  const provider = getEmailProvider();
  if (!provider.ready) return res.status(503).json({ error: EMAIL_NOT_CONNECTED, code: 'email_not_connected' });
  const customer = await getCustomer(order.customerId);
  if (!customer) return res.status(404).json({ error: 'Customer not found.' });
  const to = 'address' in parsed.data ? parsed.data.address : (customer.email ?? '').trim();
  if (!z.string().email().safeParse(to).success) {
    return res.status(400).json({ error: 'There is no email address on file for this customer. Type one, and ask the office to add it in Puriflow Ops.', code: 'no_email_on_file' });
  }
  /* The one way a job card is emailed (services/noteEmail.ts). */
  const r = await sendJobCard(order.id, to);
  if (!r.ok) return res.status(r.status).json({ error: r.error, ...(r.code ? { code: r.code } : {}) });
  res.json({ status: 'sent', provider: provider.name, sentTo: shownTo(to, req.auth!.role) });
});

/* ── Notifications on the phone ──────────────────────────────────────
   The app is opened from a link, so its notifications come through the
   browser's push service. The phone asks for the server's public key,
   subscribes with the browser, and leaves the subscription here. Any
   signed-in role may: a technician is told of a job for them, a driver
   of a new order. */
driverRouter.get('/push/key', async (req, res) => {
  const key = await pushPublicKey();
  if (!key) return res.status(503).json({ error: 'Notifications are not available on this server yet.' });
  res.json({ publicKey: key, phones: await subscriptionCount(req.auth!.driverId) });
});

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(5).max(200) })
});

driverRouter.post('/me/push-subscription', async (req, res) => {
  const parsed = subscriptionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected a push subscription: { endpoint, keys: { p256dh, auth } }.' });
  await saveSubscription(req.auth!.driverId, parsed.data, req.header('user-agent')?.slice(0, 300) ?? null);
  res.status(204).end();
});

driverRouter.delete('/me/push-subscription', async (req, res) => {
  const parsed = z.object({ endpoint: z.string().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected { endpoint }.' });
  await removeSubscription(req.auth!.driverId, parsed.data.endpoint);
  res.status(204).end();
});

/* ── The van's bottles, in and out ───────────────────────────────────
   Going on duty the driver counts what was loaded, per container and
   water; going off duty, what came back, full and empty. Kept here and
   told to the office, whose bottle stock moves on it. A driver has no
   branch of their own, so they say which store the van was loaded at. */
const vanLineSchema = z.object({
  container: z.string().trim().min(1).max(40),
  water: z.string().trim().min(1).max(40),
  full: z.number().int().min(0).max(10_000),
  empty: z.number().int().min(0).max(10_000).optional()
});
const vanCountSchema = z.object({
  kind: z.enum(['van-load', 'van-return']),
  branch: z.string().trim().min(1).max(80),
  lines: z.array(vanLineSchema).min(1).max(50)
});

driverRouter.post('/me/van-count', requireRole('driver'), async (req, res) => {
  const parsed = vanCountSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
  /* A return of nothing is a real count (the van came back empty); a load of nothing is not a load. */
  const nonZero = parsed.data.lines.filter((l) => l.full > 0 || (l.empty ?? 0) > 0);
  const lines = nonZero.length ? nonZero : parsed.data.kind === 'van-return' ? parsed.data.lines.slice(0, 1) : [];
  if (!lines.length) return res.status(422).json({ error: 'Count at least one bottle.' });
  const me = await getDriverById(req.auth!.driverId);
  const made = await recordVanCount(req.auth!.driverId, me?.name ?? 'Driver', req.auth!.vehicleRegistration ?? null, parsed.data.kind, parsed.data.branch, lines);
  res.status(201).json({ id: made.id, reported: !!made.eventId });
});

/* ── The day, summed up ──────────────────────────────────────────────
   Stops signed for, bottles out and back, money taken at the door — from
   the delivery records, never typed. Going off duty sends it to the
   office's Notifications; a second time the same day sends again only
   if the figures changed. */
driverRouter.get('/me/day-summary', requireRole('driver'), async (req, res) => {
  res.json({ summary: await daySummaryFor(req.auth!.driverId) });
});

driverRouter.post('/me/end-of-day', requireRole('driver'), async (req, res) => {
  const parsed = z.object({ notes: z.string().trim().max(1000).optional() }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Notes are up to 1000 characters.' });
  const me = await getDriverById(req.auth!.driverId);
  const result = await endOfDay(req.auth!.driverId, me?.name ?? 'Driver', parsed.data.notes);
  res.json(result);
});
