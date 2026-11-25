import { pushField } from './teamChat.js';
import { applyExtraTimeAnswer } from '../services/extraTime.js';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { verifyWebhookSignature } from '../services/webhook.js';
import { requireAuth } from '../auth/middleware.js';
import { getDelivery } from '../repo/deliveries.js';
import { EMAIL_NOT_CONNECTED, getEmailProvider, shownTo } from '../services/email.js';
import { sendDeliveryNote } from '../services/noteEmail.js';
import { opsFulfilmentToWire } from '@puriflow/shared';
import { resolveAssignee } from '../services/assignment.js';
import { kmBetween } from '../services/dailyKm.js';
import { listLiveFleet } from '../repo/positions.js';
import { pushToDriver, pushToRole } from '../services/push.js';
import { TECHNICIAN_CATEGORIES, CLARA_LIVE_LINES, technicianPath } from '@puriflow/shared';
import { launchReset, LaunchResetRefused, startFresh } from '../services/startFresh.js';
import { signedDocumentsByReference } from '../services/signedDocuments.js';
import { erase, erasableDrivers, EraseRefused } from '../services/erase.js';
import { reopenNotDelivered, PAYMENT_NONE } from '../repo/orders.js';

/* ── The phone hears of a new job ────────────────────────────────────
   After the order is in: the person it is for gets a notification, or,
   for a job for nobody in particular, everyone in the role that does
   that work. Never awaited by the intake — the office's request is
   answered whether or not any phone is listening. */
async function announceOrder(orderId: string, driverId: string | null, kind: string, category: string | null, typeLabel: string, changed = false): Promise<void> {
  try {
    const { rows } = await pool.query<{ name: string; area: string }>(
      'select c.name, c.area from orders o join customers c on c.id = o.customer_id where o.id = $1',
      [orderId]
    );
    const who = rows[0];
    const technician = kind === 'other' && TECHNICIAN_CATEGORIES.includes(category as (typeof TECHNICIAN_CATEGORIES)[number]);
    const url = technician
      /* PH-MENUS (Stage C S6): each job's own list — a call-out or a dispenser never under Filter service. */
      ? technicianPath(category)
      : kind === 'rental' ? '/run-sheet' : kind === 'refill' ? '/refill' : category === 'branded_water' ? '/branded' : '/products';
    const note = {
      title: changed ? 'A job was changed' : technician ? 'New job for you' : 'New order in the app',
      body: `${typeLabel}${who ? ` · ${who.name}${who.area ? `, ${who.area}` : ''}` : ''}`,
      url,
      tag: `order-${orderId}`
    };
    if (driverId) await pushToDriver(driverId, note);
    else await pushToRole(technician ? 'technician' : 'driver', note);
  } catch (err) {
    console.error('[push] could not announce the order', err);
  }
}

export const integrationsRouter = Router();

/* Release 13: what is left to pay on an order's invoice, as the office reads it. */
const paymentSchema = z.object({
  /* Stage C (S6): as long as the office lets an invoice number be (Ops: 60), so a long one never stops the order. */
  invoice: z.string().trim().min(1).max(60),
  due: z.number().min(0).max(10_000_000),
  total: z.number().min(0).max(10_000_000),
  state: z.enum(['due', 'paid', 'account']),
  awaitingBank: z.boolean().optional(),
  /* G6-pay: the reference is the order's own (a priced dispenser with no invoice yet), not an invoice's. */
  of: z.enum(['order']).optional()
});
const orderIntakeSchema = z.object({
  externalReference: z.string().min(1),
  customerExternalId: z.string().min(1),
  // 'rental' accepted as well as 'refill' and 'other': an extra run on a
  // rental account is rental work and belongs on the rentals run sheet,
  // not in the refills list. Ops decides which by the book the order was
  // raised from.
  kind: z.enum(['rental', 'refill', 'other']),
  // Sub-groups kind='other' orders for the driver app's Other-orders section — 'filter_service'
  // (RO/filter servicing), 'product' (general product orders), 'branded_water' (branded water
  // supply), or any other string ops wants to introduce; ignored for kind='refill'.
  category: z.string().min(1).nullable().optional(),
  // Granular installation/service type for filter_service/installation orders (e.g. "Reverse
  // Osmosis (Under-Sink RO)", "Filter Replacement - Whole House") — shown read-only on the
  // technician's job card. Free text, ignored for other categories.
  serviceType: z.string().min(1).nullable().optional(),
  typeLabel: z.string().min(1).default('Refill & Exchange'),
  // Delivered to the customer, or collected by them from the plant. The
  // office owns this and it can change between orders, so it travels on
  // the order rather than being read off the customer record.
  fulfilment: z.enum(['deliver', 'collect']).optional(),
  source: z.string().min(1),
  notes: z.string().optional().default(''),
  // Bottle accounting doesn't apply to most filter-service/product/branded-water orders the
  // way it does to rentals and refills — ops states it explicitly rather than us guessing from
  // category name. Defaults follow the existing convention: refills carry bottles, other doesn't.
  hasBottles: z.boolean().optional(),
  // `ref` is Ops' own key for a part on a filter service or installation. It
  // comes back with the technician's tick so the office can match the answer
  // to the part without reading the wording. Absent on every other order.
  items: z
    .array(z.object({
      productName: z.string().min(1),
      qty: z.number().int().min(1),
      ref: z.string().min(1).max(200).optional(),
      // v111: the bottle order's own line — the count the phone asks for under Bottles.
      role: z.enum(['bottles']).optional()
    }))
    .min(1),
  // What the driver is to deliver and to collect, when the order moves bottles. Without it the
  // collected count started at nought and a collection-only run read as a delivery.
  // v99: `place` is how many of the delivered bottles are the rental contract's own, placed with
  // the customer at this address: held under the contract, not owed (the office, 1 October). The
  // phone closes the visit on opening + delivered − placed − collected, as the office does.
  bottles: z
    .object({
      deliver: z.number().int().min(0).max(10_000),
      collect: z.number().int().min(0).max(10_000),
      place: z.number().int().min(0).max(10_000).optional(),
      // v107: what a visit that also collects may place — a subscription added after the first
      // swap. Absent from an older office: such a visit places nothing, as before.
      placeOnSwap: z.number().int().min(0).max(10_000).optional()
    })
    .optional(),
  // Who the office chose: a technician's phone lists only its own jobs and those for nobody.
  // The login code is the one the office's panel names; see services/assignment.ts.
  assignee: z
    .object({ name: z.string().trim().min(1).max(120), loginCode: z.string().trim().min(1).max(40).optional() })
    .nullable()
    .optional(),
  // The free dispenser service goes out with this month's exchange: the driver ticks it.
  dispenserService: z.boolean().optional(),
  // v99: rescheduled to a later day, it opens on that day (YYYY-MM-DD); null or absent: open now.
  // v101: so does an order dated for a later day.
  opensOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // v101: why it opens then — moved there ('rescheduled') or planned for it ('planned'); it picks
  // the phone's words. Null or absent reads as rescheduled, as every order before v101 was.
  opensWhy: z.enum(['rescheduled', 'planned']).nullable().optional(),
  // v134: the signed note goes to the customer's email on file by itself (Ops → Settings → Email).
  // Absent from an older office: left as it is.
  emailNote: z.boolean().optional(),
  // v135: a water treatment service with the customer's own filters — labour only, nothing from stock.
  labourOnly: z.boolean().optional(),
  // Release 13 (the owner, 12 November): the order's invoice and what is left to pay on it, as the office reads it now.
  // Null: no invoice (none linked, or it was voided), kept as PAYMENT_NONE so the phone no longer reads the notes' old
  // words. Absent (an office before this release): left as it is.
  payment: paymentSchema.nullable().optional(),
  // v219.8 (SB218-O5): a dispenser service at the customer — the checklist and the words the customer signs, as the office
  // has them; the phone never words them itself. Absent on every other order.
  dispenserCheck: z.object({
    repairRef: z.string().max(40).nullable().optional(),
    item: z.string().min(1).max(160),
    checks: z.array(z.object({ key: z.string().min(1).max(40), label: z.string().min(1).max(120) })).min(1).max(40),
    statements: z.object({ pass: z.string().min(1).max(400), fail: z.string().min(1).max(400) })
  }).optional(),
  // V10.1 CO-1: a call-out — the purpose, the systems (each with the office's own id), the water source, the symptoms the
  // customer reported and the office's words. The card on the phone is built from it.
  callout: z.object({
    purpose: z.enum(['survey', 'fault', 'maintenance', 'warranty', 'inspection', 'commissioning']),
    systems: z.array(z.object({ id: z.string().min(1).max(80), kind: z.enum(['ro', 'house', 'uv', 'borehole', 'ro-commercial', 'dispenser', 'other']),
      label: z.string().min(1).max(160) })).min(1).max(8),
    source: z.enum(['municipal', 'borehole', 'rainwater', 'tanker', 'mixed', 'unknown']),
    symptoms: z.array(z.string().min(1).max(60)).max(12).optional(),
    brief: z.string().max(600)
  /* CO-8c (§H2): a commissioning is a commercial RO plant's alone (the office books it so). */
  }).refine((c) => c.purpose !== 'commissioning' || c.systems.every((x) => x.kind === 'ro-commercial'),
    { message: 'A commissioning is for a commercial RO plant only.', path: ['systems'] }).optional(),
  // V10.1 CO-1: the customer's history as the office has it — read before going, kept on the phone for no signal.
  techHistory: z.object({
    waterSource: z.string().max(60).nullable().optional(),
    access: z.string().max(600).nullable().optional(),
    /* CO-2: id — the record's own id for the system, as the brief's systems carry it; housings — as the record lists them. */
    systems: z.array(z.object({ id: z.string().max(64).optional(), label: z.string().max(200), installedOn: z.string().max(20).nullable().optional(),
      housings: z.array(z.string().max(200)).max(12).optional(),
      /* CO-3: a borehole's or plant's vessels, its tank and pumps, as the record has them. */
      vessels: z.array(z.string().max(200)).max(12).optional(), equipment: z.array(z.string().max(200)).max(12).optional(),
      parts: z.array(z.object({ name: z.string().max(200), lastChanged: z.string().max(20).nullable().optional(), due: z.string().max(20).nullable().optional() })).max(40).optional() })).max(12),
    visits: z.array(z.object({ date: z.string().max(20), kind: z.string().max(60), detail: z.string().max(400), jobRef: z.string().max(40).nullable().optional(),
      technician: z.string().max(120).nullable().optional() })).max(30),
    openFindings: z.array(z.object({ date: z.string().max(20), jobRef: z.string().max(40).nullable().optional(), text: z.string().max(400) })).max(30).optional()
  }).optional()
});
type OrderIntake = z.infer<typeof orderIntakeSchema>;
const assigneeOf = (p: OrderIntake) => (p.assignee ? `${p.assignee.name}|${p.assignee.loginCode ?? ''}` : '');

/* The parts of an intake that describe the work. A repeat that differs only in who it is for
   or where it came from is the same order; one that differs here is a corrected one. */
function workOf(p: OrderIntake) {
  return JSON.stringify({
    kind: p.kind,
    category: p.kind === 'other' ? (p.category ?? null) : null,
    serviceType: p.kind === 'other' ? (p.serviceType ?? null) : null,
    typeLabel: p.typeLabel,
    fulfilment: p.fulfilment ?? null,
    notes: p.notes ?? '',
    hasBottles: p.hasBottles ?? null,
    /* Rebuilt in a fixed order: the stored copy comes back from jsonb, which keeps keys in its
       own order ({collect, deliver}), so comparing it as sent read every resend of an order
       with bottles as a correction. */
    bottles: p.bottles ? { deliver: p.bottles.deliver, collect: p.bottles.collect, place: p.bottles.place ?? 0, placeOnSwap: p.bottles.placeOnSwap ?? 0 } : null,
    dispenserService: p.dispenserService === true,
    labourOnly: p.labourOnly === true,
    opensOn: p.opensOn ?? null,
    opensWhy: p.opensOn ? (p.opensWhy ?? 'rescheduled') : null,
    items: p.items.map((i) => [i.productName, i.qty, i.ref ?? null]),
    /* V10.1 CO-1 (Stage C B1): the call-out's brief is the work the card is built from — a brief changed (or taken off, the
       job made a service) replaces it while nobody has started; once started, the office is told, never the card changed
       under the technician. In a fixed key order, as the bottles (the stored copy comes back from jsonb). */
    callout: p.callout ? [p.callout.purpose, p.callout.source, p.callout.brief, p.callout.symptoms ?? [],
      p.callout.systems.map((s) => [s.id, s.kind, s.label])] : null
  });
}

/**
 * Order intake from Puriflow ops (Backend Spec.md §10). Authenticated with
 * an HMAC signature over the raw body — see services/webhook.ts and the
 * setup notes this endpoint's 501/ example responses point to. Idempotent
 * on externalReference; unmatched customers go to an exceptions queue
 * rather than being rejected or silently duplicated.
 */
integrationsRouter.post('/integrations/orders', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });

  const verification = verifyWebhookSignature(
    rawBody,
    req.header('x-puriflow-timestamp'),
    req.header('x-puriflow-signature')
  );
  if (!verification.ok) return res.status(401).json({ error: verification.error });

  const parsed = orderIntakeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' });
  const payload = parsed.data;

  const { rows: existingRows } = await pool.query<{ order_id: string; raw_payload: OrderIntake }>(
    'select order_id, raw_payload from integration_orders where external_reference = $1',
    [payload.externalReference]
  );
  if (existingRows.length) {
    const known = existingRows[0];
    /* v134: the office's email switch as it is now, whatever else the resend carries. It is
       not part of the work, so it never makes a resend a correction, and it still reaches an
       order the driver has started; once the note is signed it is too late to matter. */
    if (typeof payload.emailNote === 'boolean') {
      await pool.query(`update orders set email_note = $2 where id = $1 and status <> 'completed' and email_note is distinct from $2`, [known.order_id, payload.emailNote]);
    }
    /* Release 13: what is left to pay, as the office has it now. Like the email switch it is not the work, so it never
       makes a resend a correction, and it reaches an order the driver has started. */
    if (payload.payment !== undefined) {
      await pool.query(`update orders set payment = $2 where id = $1 and status <> 'completed' and payment is distinct from $2::jsonb`,
        [known.order_id, payload.payment === null ? PAYMENT_NONE : JSON.stringify(payload.payment)]);
    }
    /* V10.1 CO-1: the customer's history as the office has it now — not the work (the brief is: workOf). */
    if (payload.techHistory) {
      await pool.query(`update orders set tech_history = $2 where id = $1 and status <> 'completed' and tech_history is distinct from $2::jsonb`,
        [known.order_id, JSON.stringify(payload.techHistory)]);
    }
    /* v219.8: the checklist as the office has it now — the definition, not the work. */
    if (payload.dispenserCheck) {
      await pool.query(`update orders set dispenser_check = $2 where id = $1 and status <> 'completed' and dispenser_check is distinct from $2::jsonb`,
        [known.order_id, JSON.stringify(payload.dispenserCheck)]);
    }
    /* v96: sent again after the driver could not deliver it — the office
       has set a new date — so it is back on the round, whatever else did
       or did not change. */
    const reopened = await reopenNotDelivered(known.order_id);
    /* The same order again — a resend after a timeout — changes nothing. */
    if (workOf(known.raw_payload) === workOf(payload)) {
      if (assigneeOf(known.raw_payload) === assigneeOf(payload)) {
        if (reopened) {
          const { rows: who } = await pool.query<{ assigned_driver_id: string | null }>(
            'select assigned_driver_id from orders where id = $1',
            [known.order_id]
          );
          void announceOrder(known.order_id, who[0]?.assigned_driver_id ?? null, payload.kind, payload.kind === 'other' ? (payload.category ?? null) : null, payload.typeLabel, true);
          return res.status(200).json({ status: 'reopened', orderId: known.order_id });
        }
        return res.status(200).json({ status: 'already_processed', orderId: known.order_id });
      }
      /* The same work for someone else: the office moved it. */
      return reassignFromIntake(known.order_id, known.raw_payload, payload, res);
    }
    /* A corrected order. Every repeat used to be ignored, so an order the office corrected —
       a quantity, a line, the notes — could never reach the driver: they kept the old one. It
       replaces the old one while nobody has started it; once a driver or technician has, the
       office is told so rather than the work changing under them. */
    return updateFromIntake(known.order_id, payload, res);
  }

  const { rows: customerRows } = await pool.query<{ id: string }>('select id from customers where external_id = $1', [
    payload.customerExternalId
  ]);
  if (!customerRows[0]) {
    await pool.query(
      `insert into order_intake_exceptions (external_reference, reason, raw_payload) values ($1,$2,$3)`,
      [payload.externalReference, `No customer found with external_id ${payload.customerExternalId}`, JSON.stringify(payload)]
    );
    return res.status(202).json({ status: 'exception_queued', reason: 'Unmatched customer — queued for the office to resolve.' });
  }

  const hasBottles = payload.hasBottles ?? payload.kind !== 'other';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: orderRows } = await client.query<{ id: string }>(
      `insert into orders (reference, customer_id, kind, category, service_type, type_label, source, status, has_bottles, notes, fulfilment,
                           bottles_to_deliver, bottles_to_collect, dispenser_service_due, bottles_to_place, opens_on, opens_why, bottles_to_place_swap)
       values ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning id`,
      [
        payload.externalReference,
        customerRows[0].id,
        payload.kind,
        payload.kind === 'other' ? (payload.category ?? null) : null,
        payload.kind === 'other' ? (payload.serviceType ?? null) : null,
        payload.typeLabel,
        payload.source,
        hasBottles,
        payload.notes,
        opsFulfilmentToWire(payload.fulfilment),
        payload.bottles?.deliver ?? null,
        payload.bottles?.collect ?? null,
        payload.dispenserService === true,
        payload.bottles?.place || null,
        payload.opensOn ?? null,
        payload.opensOn ? (payload.opensWhy ?? 'rescheduled') : null,
        payload.bottles?.placeOnSwap || null
      ]
    );
    const orderId = orderRows[0].id;
    if (payload.emailNote) await client.query('update orders set email_note = true where id = $1', [orderId]);
    if (payload.labourOnly) await client.query('update orders set labour_only = true where id = $1', [orderId]);
    if (payload.dispenserCheck) await client.query('update orders set dispenser_check = $2 where id = $1', [orderId, JSON.stringify(payload.dispenserCheck)]);
    if (payload.callout) await client.query('update orders set callout = $2 where id = $1', [orderId, JSON.stringify(payload.callout)]);
    if (payload.techHistory) await client.query('update orders set tech_history = $2 where id = $1', [orderId, JSON.stringify(payload.techHistory)]);
    if (payload.payment !== undefined) {
      await client.query('update orders set payment = $2 where id = $1', [orderId, payload.payment === null ? PAYMENT_NONE : JSON.stringify(payload.payment)]);
    }
    const who = await resolveAssignee(client, payload.assignee);
    await client.query('update orders set assigned_name = $2, assigned_driver_id = $3 where id = $1', [orderId, who.name, who.driverId]);
    for (const [position, item] of payload.items.entries()) {
      await client.query(
        `insert into order_items (order_id, product_name, qty_ordered, ref, position, role) values ($1,$2,$3,$4,$5,$6)`,
        [orderId, item.productName, item.qty, item.ref ?? null, position, item.role ?? null]
      );
    }
    await client.query(
      `insert into integration_orders (external_reference, order_id, raw_payload) values ($1,$2,$3)`,
      [payload.externalReference, orderId, JSON.stringify(payload)]
    );
    await client.query('COMMIT');
    void announceOrder(orderId, who.driverId, payload.kind, payload.kind === 'other' ? (payload.category ?? null) : null, payload.typeLabel);
    res.status(201).json({ status: 'created', orderId });
  } catch (err) {
    await client.query('ROLLBACK');
    /* The same new reference twice at the same moment — the office's
       send retried before the first answer arrived. The second insert
       waits on the first's row and then fails on the unique reference;
       the first one's order is the answer, as it is for any resend.
       Before this the second answered 409 and the office read it as
       "the driver has already started". */
    if ((err as { code?: string }).code === '23505') {
      const { rows } = await pool.query<{ order_id: string }>(
        'select order_id from integration_orders where external_reference = $1',
        [payload.externalReference]
      );
      if (rows[0]) return res.status(200).json({ status: 'already_processed', orderId: rows[0].order_id });
    }
    throw err;
  } finally {
    client.release();
  }
});


/** A corrected order from the office, applied while nobody has started it. */
async function updateFromIntake(orderId: string, payload: OrderIntake, res: import('express').Response) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ status: string }>('select status from orders where id = $1 for update', [orderId]);
    const status = rows[0]?.status;
    if (status !== 'pending') {
      await client.query('ROLLBACK');
      const state = status === 'completed' ? 'already_completed' : status === 'cancelled' ? 'already_cancelled' : 'already_started';
      return res.status(409).json({
        status: state,
        orderId,
        error:
          state === 'already_completed'
            ? 'The driver has already completed this order; the change was not applied.'
            : state === 'already_cancelled'
              ? 'This order was cancelled on the Driver App.'
              : 'The driver has already started this order; the change was not applied.'
      });
    }
    const hasBottles = payload.hasBottles ?? payload.kind !== 'other';
    const who = await resolveAssignee(client, payload.assignee);
    await client.query('update orders set assigned_name = $2, assigned_driver_id = $3 where id = $1', [orderId, who.name, who.driverId]);
    await client.query(
      `update orders set kind = $2, category = $3, service_type = $4, type_label = $5, has_bottles = $6, notes = $7,
                         fulfilment = $8, bottles_to_deliver = $9, bottles_to_collect = $10,
                         dispenser_service_due = $11, bottles_to_place = $12, opens_on = $13, opens_why = $14,
                         bottles_to_place_swap = $15, labour_only = $16, callout = $17::jsonb, updated_at = now()
        where id = $1`,
      [
        orderId,
        payload.kind,
        payload.kind === 'other' ? (payload.category ?? null) : null,
        payload.kind === 'other' ? (payload.serviceType ?? null) : null,
        payload.typeLabel,
        hasBottles,
        payload.notes,
        opsFulfilmentToWire(payload.fulfilment),
        payload.bottles?.deliver ?? null,
        payload.bottles?.collect ?? null,
        payload.dispenserService === true,
        payload.bottles?.place || null,
        payload.opensOn ?? null,
        payload.opensOn ? (payload.opensWhy ?? 'rescheduled') : null,
        payload.bottles?.placeOnSwap || null,
        payload.labourOnly === true,
        /* V10.1 CO-1: the brief as corrected — none when the office made it a service. */
        payload.callout ? JSON.stringify(payload.callout) : null
      ]
    );
    await client.query('delete from order_items where order_id = $1', [orderId]);
    for (const [position, item] of payload.items.entries()) {
      await client.query(
        `insert into order_items (order_id, product_name, qty_ordered, ref, position, role) values ($1,$2,$3,$4,$5,$6)`,
        [orderId, item.productName, item.qty, item.ref ?? null, position, item.role ?? null]
      );
    }
    await client.query('update integration_orders set raw_payload = $2 where order_id = $1', [orderId, JSON.stringify(payload)]);
    await client.query('COMMIT');
    void announceOrder(orderId, who.driverId, payload.kind, payload.kind === 'other' ? (payload.category ?? null) : null, payload.typeLabel, true);
    return res.status(200).json({ status: 'updated', orderId });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * The same job, moved to another technician (or to nobody).
 *
 * While nobody has started it, it simply moves: it leaves one phone and appears on the other.
 * Once someone has, it stays with them and the office is told so. An order sent before the
 * office sent names at all carries none; naming it now is not a move, so a started one of
 * those is answered as the repeat it otherwise is.
 */
async function reassignFromIntake(orderId: string, before: OrderIntake, payload: OrderIntake, res: import('express').Response) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ status: string; assigned_name: string | null }>(
      'select status, assigned_name from orders where id = $1 for update',
      [orderId]
    );
    const status = rows[0]?.status;
    if (status !== 'pending') {
      await client.query('ROLLBACK');
      if (!before.assignee) return res.status(200).json({ status: 'already_processed', orderId });
      return res.status(409).json({
        status: status === 'completed' ? 'already_completed' : 'already_started',
        orderId,
        error: `${rows[0]?.assigned_name ?? 'The technician'} has already started this job, so it stays with them.`
      });
    }
    const who = await resolveAssignee(client, payload.assignee);
    await client.query('update orders set assigned_name = $2, assigned_driver_id = $3, updated_at = now() where id = $1',
      [orderId, who.name, who.driverId]);
    await client.query('update integration_orders set raw_payload = $2 where order_id = $1', [orderId, JSON.stringify(payload)]);
    await client.query('COMMIT');
    void announceOrder(orderId, who.driverId, payload.kind, payload.kind === 'other' ? (payload.category ?? null) : null, payload.typeLabel);
    return res.status(200).json({ status: 'reassigned', orderId, assignedTo: who.name, matchedLogin: !!who.driverId });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/* Release 13 (Stage C, S2): only what is left to pay on an order, sent by the office whenever its invoice changes after
   the order went out — a payment or an EFT recorded, Zoho's balance, a credit note, the invoice voided — so the driver
   never sees an amount to take that the customer has already paid. Nothing else about the order changes: it is not a
   correction, it reaches an order the driver has started, and a done order is left as it is. */
const orderPaymentSchema = z.object({ externalReference: z.string().min(1), payment: paymentSchema.nullable() });

integrationsRouter.post('/integrations/orders/payment', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const parsed = orderPaymentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' });
  const { rows: known } = await pool.query<{ order_id: string }>(
    'select order_id from integration_orders where external_reference = $1', [parsed.data.externalReference]);
  if (!known[0]) return res.status(200).json({ status: 'not_found' });
  const value = parsed.data.payment === null ? PAYMENT_NONE : JSON.stringify(parsed.data.payment);
  const { rows } = await pool.query<{ status: string; changed: boolean }>(
    `with o as (select id, status, payment is distinct from $2::jsonb as changed from orders where id = $1),
          u as (update orders set payment = $2::jsonb from o where orders.id = o.id and o.status <> 'completed' and o.changed returning orders.id)
     select o.status, o.changed from o`,
    [known[0].order_id, value]);
  const r = rows[0];
  if (!r) return res.status(200).json({ status: 'not_found' });
  return res.status(200).json({ status: r.status === 'completed' ? 'done' : r.changed ? 'updated' : 'unchanged', orderId: known[0].order_id });
});

/* ── A cancellation from Puriflow Ops ─────────────────────────────────
   The office cancelling an order used to leave it on the driver's phone:
   the driver could still deliver it, and the office then refused the
   completion because the order was cancelled — bottles that really moved,
   recorded nowhere. Now the office asks here first. A pending order is
   cancelled and leaves every list; one a driver has started or finished is
   refused, and the office keeps it open for the completion to close. */
const cancelSchema = z.object({
  externalReference: z.string().min(1),
  reason: z.string().max(300).optional(),
  /* v107: the office recorded the visit itself (Bulk Log, Record it from the office). The job
     leaves the list even when the driver has opened it, so it cannot be done twice; a driver
     who completes it anyway is still recorded, and the office is told (completion.ts). */
  officeClosed: z.boolean().optional()
});

integrationsRouter.post('/integrations/orders/cancel', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const parsed = cancelSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' });

  const { rows: known } = await pool.query<{ order_id: string }>(
    'select order_id from integration_orders where external_reference = $1',
    [parsed.data.externalReference]
  );
  if (!known[0]) {
    /* Never listed here — set aside as unmatched, or never arrived. Nothing to take back. */
    return res.status(200).json({ status: 'not_found' });
  }
  const orderId = known[0].order_id;
  const officeClosed = parsed.data.officeClosed === true;
  const { rows } = await pool.query<{ status: string }>(
    `update orders set status = 'cancelled',
            closed_by_office_at = case when $3 then now() else closed_by_office_at end,
            notes = case when $2::text is null or $2 = '' then notes
                         else trim(both ' ' from notes || case when $3 then ' · Recorded by the office: ' else ' · Cancelled by the office: ' end || $2) end
      where id = $1 and (status in ('pending', 'not_delivered') or ($3 and status = 'in_progress'))
      returning status`,
    [orderId, parsed.data.reason ?? null, officeClosed]
  );
  if (rows[0]) return res.status(200).json({ status: officeClosed ? 'closed' : 'cancelled', orderId });

  const { rows: now } = await pool.query<{ status: string }>('select status from orders where id = $1', [orderId]);
  const status = now[0]?.status;
  if (status === 'cancelled') return res.status(200).json({ status: officeClosed ? 'closed' : 'cancelled', orderId });
  return res.status(409).json({
    status: status === 'completed' ? 'already_completed' : 'already_started',
    orderId,
    error: status === 'completed' ? 'The driver has already completed this order.' : 'The driver has already started this order.'
  });
});

/* ── Customer sync from Puriflow Ops ──────────────────────────────────
   Ops is the office system of record: it holds the contracts, the
   quotas, the pricing and the full bottle ledger. This app holds what
   happened on the road. So customers travel one way — Ops to here — and
   an order can only be raised against a customer that has already made
   the trip.

   Three things are reconciled on the way in, and each of them was a way
   the sync could silently go wrong:

     area     Ops prices by suburb (~36 of them), this app rounds by
              route (6). `suburb_routes` maps one onto the other, and
              anything unmapped lands in 'Unrouted' rather than failing
              the insert — the office can place it, and in the meantime
              the customer exists and their orders work.

     water    Ops writes "Re-mineralised"; the column is a CHECK
              constraint on 'mineralised' | 'alkaline'.

     balance  Ops owns the figure and sends it in the WIRE convention
              (positive = the customer owes Puriflow). Storing it stamps
              balance_source = 'ops' so it is clear on the record that
              the last word came from the office rather than from this
              app's own arithmetic.
*/
/**
 * v132: the round a customer is filed in. The place's suburb first ("Randburg / North Riding" →
 * North Riding → Douglasdale), then its region (Randburg → Ferndale / Randburg), then the Ops
 * area as before; nothing matched is Unrouted, for the office to place.
 */
export function routeFor(routeOf: Map<string, string>, place: string | null, suburb: string): string {
  const parts = String(place ?? '').split(' / ').map((x) => x.trim()).filter(Boolean);
  const tries = [place ?? '', parts[1] ?? '', parts[0] ?? '', suburb].map((x) => x.trim().toLowerCase()).filter(Boolean);
  for (const t of tries) { const hit = routeOf.get(t); if (hit) return hit; }
  return 'Unrouted';
}

const customerSyncSchema = z.object({
  customers: z
    .array(
      z.object({
        externalId: z.string().min(1),
        name: z.string().min(1),
        address: z.string().min(1),
        /* The Ops suburb. Mapped to a route below. */
        suburb: z.string().min(1),
        /* v132: "Region / Suburb" from the office's list; shown on every stop, and routed by first. */
        place: z.string().trim().max(120).nullable().optional(),
        waterType: z.enum(['mineralised', 'alkaline']),
        monthlyQuota: z.number().min(0).default(0),
        phone: z.string().nullable().optional(),
        email: z.string().nullable().optional(),
        deliveryNotes: z.string().optional().default(''),
        /* Wire convention: positive = customer owes Puriflow. */
        bottleBalance: z.number().int().optional(),
        active: z.boolean().optional().default(true)
      })
    )
    .min(1)
    .max(500)
});

integrationsRouter.post('/integrations/customers', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });

  const verification = verifyWebhookSignature(
    rawBody,
    req.header('x-puriflow-timestamp'),
    req.header('x-puriflow-signature')
  );
  if (!verification.ok) return res.status(401).json({ error: verification.error });

  const parsed = customerSyncSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' });

  const { rows: routeRows } = await pool.query<{ suburb: string; area: string }>('select suburb, area from suburb_routes');
  const routeOf = new Map(routeRows.map((r) => [r.suburb.toLowerCase(), r.area]));

  const client = await pool.connect();
  const result = { created: 0, updated: 0, unrouted: [] as string[] };
  try {
    await client.query('BEGIN');
    for (const c of parsed.data.customers) {
      /* An older office build sends no place: the round follows the place already kept. */
      const place = c.place || (await client.query<{ place: string | null }>(
        'select place from customers where external_id = $1', [c.externalId])).rows[0]?.place || null;
      const area = routeFor(routeOf, place, c.suburb);
      if (area === 'Unrouted') result.unrouted.push(c.place || c.suburb);

      const { rows } = await client.query<{ id: string; existed: boolean }>(
        `insert into customers
           (external_id, name, address, area, water_type, monthly_quota, phone, email,
            delivery_notes, bottle_balance, active, balance_synced_at, balance_source, place)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10,0),$11, case when $10 is null then null else now() end,
                 case when $10 is null then 'driver-app' else 'ops' end, $12)
         on conflict (external_id) do update set
           name = excluded.name,
           address = excluded.address,
           area = excluded.area,
           /* An older office build sends no place: the one already kept stays. */
           place = coalesce(excluded.place, customers.place),
           water_type = excluded.water_type,
           monthly_quota = excluded.monthly_quota,
           phone = excluded.phone,
           email = excluded.email,
           delivery_notes = excluded.delivery_notes,
           active = excluded.active,
           /* Ops only overwrites the balance when it actually sent one.
              An omitted balance leaves this app's own figure alone. */
           bottle_balance = case when $10 is null then customers.bottle_balance else excluded.bottle_balance end,
           balance_synced_at = case when $10 is null then customers.balance_synced_at else now() end,
           balance_source = case when $10 is null then customers.balance_source else 'ops' end,
           updated_at = now()
         returning id, (xmax <> 0) as existed`,
        [
          c.externalId, c.name, c.address, area, c.waterType, c.monthlyQuota,
          c.phone ?? null, c.email ?? null, c.deliveryNotes, c.bottleBalance ?? null, c.active, c.place || null
        ]
      );
      if (rows[0]?.existed) result.updated++; else result.created++;
    }

    /* A customer arriving is often the answer to an order that was
       parked for lack of one. Mark those resolved so the office is not
       chasing an exception that has already fixed itself. */
    await client.query(
      `update order_intake_exceptions set resolved = true
       where resolved = false
         and raw_payload->>'customerExternalId' = any($1::text[])`,
      [parsed.data.customers.map((c) => c.externalId)]
    );

    await client.query('COMMIT');
    res.status(200).json({ status: 'synced', ...result,
      unrouted: Array.from(new Set(result.unrouted)) });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

/* Either an address typed at the door, or "the customer's email on
   file" — the address Puriflow Ops sent with the customer, which a
   driver is shown only in part (services/email.ts, maskEmail). */
const emailSchema = z.union([
  z.object({ address: z.string().trim().email() }).strict(),
  z.object({ toCustomer: z.literal(true) }).strict()
]);

integrationsRouter.post('/deliveries/:id/email', requireAuth, async (req, res) => {
  const parsed = emailSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.' });

  const delivery = await getDelivery(req.params.id);
  if (!delivery) return res.status(404).json({ error: 'Delivery record not found.' });

  const provider = getEmailProvider();
  if (!provider.ready) return res.status(503).json({ error: EMAIL_NOT_CONNECTED, code: 'email_not_connected' });

  const { rows } = await pool.query<{ customer_email: string | null }>(
    `select c.email as customer_email from orders o join customers c on c.id = o.customer_id where o.id = $1`,
    [delivery.orderId]
  );
  const to = 'address' in parsed.data ? parsed.data.address : (rows[0]?.customer_email ?? '').trim();
  if (!z.string().email().safeParse(to).success) {
    return res.status(400).json({ error: 'There is no email address on file for this customer. Type one, and ask the office to add it in Puriflow Ops.', code: 'no_email_on_file' });
  }
  /* The one way a note is emailed (services/noteEmail.ts); a tap while it is going by
     itself to the same address waits for that one. */
  const r = await sendDeliveryNote(delivery.id, to);
  if (!r.ok) return res.status(r.status).json({ error: r.error, ...(r.code ? { code: r.code } : {}) });
  res.json({ status: 'sent', provider: provider.name, sentTo: shownTo(to, req.auth!.role) });
});

/* ── Where the vans are, for the office ───────────────────────────────
   Puriflow Ops shows Management the same live fleet its own Tracking
   screen shows, read over the signed link the two servers already share
   (the office signs, this verifies — the same check as an order coming
   in). Nothing else can call it: no bearer token opens it, and a driver
   or an office Admin never sees a route to it. */
integrationsRouter.post('/integrations/fleet/live', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  res.json({ fleet: await listLiveFleet(), at: new Date().toISOString() });
});

/* ── v136: the kilometres driven on duty, for the office's Fuel report ──
   Signed like the fleet. Daily totals by driver and van — never a position. */
integrationsRouter.post('/integrations/fleet/km', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const from = String(req.body?.from ?? '');
  const to = String(req.body?.to ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return res.status(400).json({ error: 'from and to, as YYYY-MM-DD.' });
  res.json({ days: await kmBetween(from, to), at: new Date().toISOString() });
});

/* ── v143: each driver's licence and PrDP expiry, from the office ────
   The owner, 20 October: kept in Ops (Settings → Fleet & routes), and the
   driver sees their own on Account. Signed like the fleet. Ops sends the
   whole list each time: a driver it no longer lists has their dates
   cleared. Matched as an assigned job is: the login code, then the name. */
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
integrationsRouter.post('/integrations/fleet/expiry', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const b = z.object({ drivers: z.array(z.object({ name: z.string().trim().min(1).max(120), loginCode: z.string().trim().max(40).optional(),
    licence: isoDay, prdp: isoDay })).max(200) }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid request.' });
  const client = await pool.connect();
  try {
    await client.query('begin');
    const matched: string[] = [];
    const unmatched: string[] = [];
    const ids: string[] = [];
    for (const d of b.data.drivers) {
      const who = await resolveAssignee(client, { name: d.name, ...(d.loginCode ? { loginCode: d.loginCode } : {}) });
      if (!who.driverId) { unmatched.push(d.name); continue; }
      matched.push(d.name);
      ids.push(who.driverId);
      await client.query(
        `insert into driver_expiry (driver_id, licence_expires, prdp_expires, updated_at) values ($1, $2, $3, now())
         on conflict (driver_id) do update set licence_expires = excluded.licence_expires, prdp_expires = excluded.prdp_expires, updated_at = now()`,
        [who.driverId, d.licence ?? null, d.prdp ?? null]);
    }
    await client.query('delete from driver_expiry where not (driver_id = any($1::uuid[]))', [ids]);
    await client.query('commit');
    res.json({ matched, unmatched });
  } catch (e) {
    await client.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
});

/* ── v144: Clara's lines, for the office's Settings → Clara's voice ──
   Signed like everything the office sends. The words the phones say in
   her voice, so the office can record each one ahead, or upload its own;
   the phones then fetch it from the office as before. */
integrationsRouter.post('/integrations/clara/lines', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  res.json({ lines: CLARA_LIVE_LINES.map(({ key, role, title, text }) => ({ key, role, title, text })) });
});

/* ── Is the link up? ─────────────────────────────────────────────────
   The office's "Test the link" calls this: signed like an order coming
   in, answered with a word. A wrong secret gets the same 401 an order
   would, which is the point. */
integrationsRouter.post('/integrations/ping', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  res.json({ ok: true, app: 'Puriflow Logistics', at: new Date().toISOString() });
});

/* ── Ops v217.6 (W68): the field's people, for "who has read the SOPs" ──
   Signed like everything the office sends. Each active login's id, name, role and branch: Ops lists who has and who has
   not read and understood each SOP of their role. Nothing else about them leaves. */
integrationsRouter.post('/integrations/people', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const { rows } = await pool.query<{ id: string; name: string; role: string; branch: string | null }>(
    `select id::text, name, role, branch from drivers where active and erased_at is null and not coalesce(is_owner, false)
       and role in ('driver', 'technician', 'coordinator', 'workshop', 'management') order by name`);
  res.json({ people: rows });
});

/* ── A message from the office in "Drivers & technicians" (Ops v99, §17) ──
   Signed like everything the office sends. The message itself lives in
   the office's chat; this only rings the field's phones. */
integrationsRouter.post('/integrations/chat/notify', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const b = z.object({ from: z.string().trim().min(1).max(120), body: z.string().max(400), orderRef: z.string().max(40).nullable().optional(),
    /* v113 (CHAT-01): a branch's field channel reaches only that branch. */
    branch: z.string().trim().max(40).nullable().optional() })
    .safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid request.' });
  const rang = await pushField(null, { title: `${b.data.from} (office${b.data.branch ? ` · ${b.data.branch}` : ''}): team chat`, body: b.data.body }, b.data.branch ?? null);
  /* v219.8 (P1-8): said in the log, counts only — and answered, so the office knows it got through. */
  console.log(`[team-chat] office message${b.data.branch ? ` (${b.data.branch})` : ''}: rang ${rang?.phones ?? 0} phone${rang?.phones === 1 ? '' : 's'} of ${rang?.people ?? '?'} people`
    + `${rang && rang.phones < rang.people ? ` (${rang.people - rang.phones} without notifications on: they see it in Team chat)` : ''}`);
  res.json({ ok: true, ...(rang ? { phones: rang.phones, people: rang.people } : {}) });
});

/* ── v219.8 (P1-8): Management's answer to a field login's ask for extra time (from Puriflow Ops, signed) ── */
integrationsRouter.post('/integrations/extra-time/answer', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const b = z.object({ requestId: z.string().uuid(), decision: z.enum(['approved', 'declined', 'ended']),
    grantedMinutes: z.number().int().nullable().optional(), by: z.string().trim().min(1).max(120), note: z.string().trim().max(300).nullable().optional(),
    /* Ops (Stage C S5): when Management answered, and the time a yes runs to — the answer judged as at that moment. */
    answeredAt: z.string().datetime().optional(), until: z.string().datetime().optional() })
    .safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid request.' });
  res.json(await applyExtraTimeAnswer(b.data));
});

/* ── Ops v195: a supplier collection for a driver ─────────────────────
   The collection lives in Puriflow Ops; this only rings the driver's phone (or every driver's, when the name matches
   no single login), as the office's chat notice does. */
integrationsRouter.post('/integrations/supply-collections/notify', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const b = z.object({
    collectionId: z.string().uuid(), ref: z.string().trim().max(40), what: z.enum(['new', 'cancelled']),
    assignee: z.object({ name: z.string().trim().min(1).max(120), loginCode: z.string().trim().min(1).max(40).optional() }),
    title: z.string().trim().max(120), body: z.string().max(300)
  }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid request.' });
  const who = await resolveAssignee(pool, b.data.assignee);
  const note = { title: b.data.title, body: b.data.body, url: '/collections', tag: `collection-${b.data.collectionId}` };
  if (who.driverId) void pushToDriver(who.driverId, note).catch(() => {});
  else void pushToRole('driver', note).catch(() => {});
  res.json({ ok: true, matched: !!who.driverId });
});

/* ── v135: the launch reset (Puriflow Ops) ───────────────────────────
   The owner's one-time reset before launch: the field's working records
   go, the customers stay (services/startFresh.ts, launchReset). Signed
   like everything else the office sends. { dryRun: true } only counts. */
integrationsRouter.post('/integrations/launch-reset', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const body = z.object({ dryRun: z.boolean().default(true), by: z.string().max(120).optional(),
    /* When the office's own reset ran: work that reached here after it is never cleared. */
    since: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s))).optional() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid request.' });
  try {
    const out = await launchReset(body.data.dryRun, { by: body.data.by, since: body.data.since });
    if (!body.data.dryRun && !out.already) console.log(`[launch-reset] cleared for the office${body.data.by ? ` (${body.data.by})` : ''}:`, JSON.stringify(out.cleared));
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err instanceof LaunchResetRefused) return res.status(409).json({ error: err.message, code: 'new_work', orders: err.orders });
    throw err;
  }
});

/* ── v135: the signed documents the office is missing ────────────────
   Puriflow Ops keeps every signed delivery note and job card (they come
   on their own after each completion: services/signedDocuments.ts). Its
   recovery asks here for the ones it does not have, by order reference;
   signed like everything else the office sends. */
integrationsRouter.post('/integrations/signed-documents', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const body = z.object({ references: z.array(z.string().trim().min(1).max(60)).max(25) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Send up to 25 order references.' });
  res.json({ documents: await signedDocumentsByReference(body.data.references) });
});

/* ── v137: Erase permanently (Puriflow Ops) ──────────────────────────
   The owner ticks test accounts and switched-off logins in Ops; Ops erases
   its own records and asks here for this app's copies (services/erase.ts).
   mode 'list': the switched-off Team logins; 'dry': what would go, counted;
   'run': erased. Signed like everything else the office sends. */
integrationsRouter.post('/integrations/erase', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const ids = z.array(z.string().trim().min(1).max(80)).max(2000).default([]);
  const body = z.object({ mode: z.enum(['list', 'dry', 'run']), customers: ids, references: ids,
    drivers: z.array(z.string().uuid()).max(500).default([]), by: z.string().max(120).optional() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid request.' });
  if (body.data.mode === 'list') return res.json({ drivers: await erasableDrivers() });
  try {
    const out = await erase(body.data, body.data.mode === 'dry');
    if (body.data.mode === 'run') console.log(`[erase] for the office${body.data.by ? ` (${body.data.by})` : ''}:`, JSON.stringify(out.erased));
    res.json({ ok: true, ...out });
  } catch (err) {
    if (err instanceof EraseRefused) return res.status(409).json({ error: err.message, code: 'refused' });
    throw err;
  }
});

/* ── Start fresh (Puriflow Ops v94) ──────────────────────────────────
   The office's owner has cleared the office's book and asks for this
   one to match. Signed like everything else the office sends; nothing
   else can call it. See services/startFresh.ts for what goes and what
   stays. */
integrationsRouter.post('/integrations/start-fresh', async (req, res) => {
  const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!rawBody) return res.status(500).json({ error: 'Raw body capture is not configured for this route.' });
  const verification = verifyWebhookSignature(rawBody, req.header('x-puriflow-timestamp'), req.header('x-puriflow-signature'));
  if (!verification.ok) return res.status(401).json({ error: verification.error });
  const body = z.object({ scope: z.enum(['customers', 'everything']), by: z.string().max(120).optional() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Say what to clear: customers or everything.' });
  const out = await startFresh(body.data.scope);
  console.log(`[start-fresh] ${body.data.scope} cleared for the office${body.data.by ? ` (${body.data.by})` : ''}:`, JSON.stringify(out.before));
  res.json({ ok: true, scope: body.data.scope, ...out });
});
