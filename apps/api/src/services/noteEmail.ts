import { z } from 'zod';
import { DISPENSER_ANSWER_LABEL, dispenserFailed } from '@puriflow/shared';
import { pool } from '../db/pool.js';
import { getDelivery, markEmailSent } from '../repo/deliveries.js';
import { getJobCardByOrder, markProgressEmailSent } from '../repo/jobcards.js';
import { getOrder, getIntegrationExternalReference } from '../repo/orders.js';
import { ratingUrl } from './rating.js';
import { getCustomer } from '../repo/customers.js';
import { EMAIL_NOT_CONNECTED, getEmailProvider, renderDeliveryNoteText, renderJobCardEmailText } from './email.js';

/**
 * Emailing the delivery note and the job card: the one way both go, whether
 * the driver taps Email or the note goes by itself.
 *
 * v134 (the owner, 15 October: "configure the automatic email options"):
 * when the office has switched it on (Puriflow Ops → Settings → Email), the
 * signed delivery note — and a technician's job card once it is closed — is
 * emailed to the customer's address on file the moment it is signed. The
 * order says so (orders.email_note, set by the office with every send).
 * The driver is never kept waiting on it: the completion answers first.
 *
 * While it is going, a tap on Email to … for the same address waits for it
 * and answers with it, so the customer gets one email, not two.
 */

export type SendOutcome = { ok: true; sentTo: string } | { ok: false; status: number; error: string; code?: string };

const isEmail = (a: string) => z.string().email().safeParse(a).success;

/* What is going by itself right now, and what failed, by note. One server
   (Render runs one instance), so the memory is the truth; after a restart
   the phone simply offers the button again. */
const going = new Map<string, { to: string; done: Promise<SendOutcome> }>();
const failed = new Map<string, { error: string; at: number }>();
const FORGET_AFTER_MS = 6 * 60 * 60 * 1000;

const deliveryKey = (deliveryId: string) => `delivery:${deliveryId}`;
const jobCardKey = (jobCardId: string) => `jobcard:${jobCardId}`;

/** For the phone: is the note on its way by itself, or did that fail? */
export function autoStateOf(key: string): 'sending' | 'failed' | null {
  if (going.has(key)) return 'sending';
  const f = failed.get(key);
  if (f && Date.now() - f.at < FORGET_AFTER_MS) return 'failed';
  return null;
}
export const deliveryAutoState = (deliveryId: string) => autoStateOf(deliveryKey(deliveryId));
export const jobCardAutoState = (jobCardId: string) => autoStateOf(jobCardKey(jobCardId));
export async function jobCardAutoStateByOrder(orderId: string) {
  const { rows } = await pool.query<{ id: string }>('select id from job_cards where order_id = $1', [orderId]);
  return rows[0] ? jobCardAutoState(rows[0].id) : null;
}

/** A tap while the same note is going by itself to the same address: its answer. */
function sameGoing(key: string, to: string) {
  const g = going.get(key);
  return g && g.to.toLowerCase() === to.toLowerCase() ? g.done : null;
}

/** A tap on Email: the one going by itself to the same address answers it, else it is sent now. */
export function sendDeliveryNote(deliveryId: string, to: string): Promise<SendOutcome> {
  return sameGoing(deliveryKey(deliveryId), to) ?? deliveryNoteNow(deliveryId, to);
}

/* The send itself. What goes by itself calls this, never the above: asking whether a note is
   already going, from inside the one going, would wait on itself for ever. */
async function deliveryNoteNow(deliveryId: string, to: string): Promise<SendOutcome> {
  const provider = getEmailProvider();
  if (!provider.ready) return { ok: false, status: 503, error: EMAIL_NOT_CONNECTED, code: 'email_not_connected' };
  const delivery = await getDelivery(deliveryId);
  if (!delivery) return { ok: false, status: 404, error: 'Delivery record not found.' };
  const { rows } = await pool.query<{
    reference: string; customer_name: string; address: string; product_name: string;
    qty_delivered: number | null; qty_ordered: number | null; driver_name: string; category: string | null;
  }>(
    `select o.reference, o.category, c.name as customer_name, c.address, oi.product_name, oi.qty_delivered, oi.qty_ordered, d.name as driver_name
     from deliveries del
     join orders o on o.id = del.order_id
     join customers c on c.id = o.customer_id
     join order_items oi on oi.order_id = o.id
     join drivers d on d.id = del.driver_id
     where del.id = $1
     order by oi.position nulls last, oi.id`,
    [delivery.id]
  );
  if (!rows[0]) return { ok: false, status: 404, error: 'Delivery detail not found.' };
  const { subject, body } = renderDeliveryNoteText({
    delivery,
    reference: rows[0].reference,
    customerName: rows[0].customer_name,
    address: rows[0].address,
    driverName: rows[0].driver_name,
    vehicleRegistration: delivery.vehicleRegistration,
    productLines: rows.map((r) => ({ name: r.product_name, qty: r.qty_delivered ?? 0, ordered: r.qty_ordered ?? null })),
    inPacks: rows[0].category === 'branded_water',
    rateUrl: ratingUrl(await getIntegrationExternalReference(delivery.orderId).catch(() => null))
  });
  const result = await provider.send(to, subject, body);
  if (!result.ok) return { ok: false, status: 502, error: result.error || 'Email provider failed to send.' };
  await markEmailSent(delivery.id, to);
  failed.delete(deliveryKey(delivery.id));
  return { ok: true, sentTo: to };
}

export async function sendJobCard(orderId: string, to: string): Promise<SendOutcome> {
  const jobCard = await getJobCardByOrder(orderId);
  if (!jobCard) return { ok: false, status: 404, error: 'Job card not found.' };
  return sameGoing(jobCardKey(jobCard.id), to) ?? jobCardNow(orderId, to);
}

async function jobCardNow(orderId: string, to: string): Promise<SendOutcome> {
  const jobCard = await getJobCardByOrder(orderId);
  if (!jobCard) return { ok: false, status: 404, error: 'Job card not found.' };
  const provider = getEmailProvider();
  if (!provider.ready) return { ok: false, status: 503, error: EMAIL_NOT_CONNECTED, code: 'email_not_connected' };
  const order = await getOrder(orderId);
  if (!order) return { ok: false, status: 404, error: 'Order not found.' };
  const customer = await getCustomer(order.customerId);
  if (!customer) return { ok: false, status: 404, error: 'Customer not found.' };
  const { subject, body } = renderJobCardEmailText({
    jobCard,
    reference: order.reference,
    customerName: customer.name,
    address: customer.address,
    typeLabel: order.typeLabel,
    serviceType: order.serviceType,
    callout: order.category === 'callout',
    /* Stage C round 4: a dispenser service's email lists its checks and quotes the hand-back words signed. */
    ...(order.dispenserCheck ? { dispenser: { item: order.dispenserCheck.item, checks: order.dispenserCheck.checks.map((c) => {
      const a = (jobCard.dispenserAnswers ?? []).find((x) => x.key === c.key);
      return `${c.label}: ${a ? `${DISPENSER_ANSWER_LABEL[a.answer]}${a.note ? ` — ${a.note}` : ''}` : '—'}`;
    }), statement: dispenserFailed(order.dispenserCheck, jobCard.dispenserAnswers).length ? order.dispenserCheck.statements.fail : order.dispenserCheck.statements.pass } } : {})
  });
  const result = await provider.send(to, subject, body);
  if (!result.ok) return { ok: false, status: 502, error: result.error || 'Email provider failed to send.' };
  await markProgressEmailSent(jobCard.id, to);
  failed.delete(jobCardKey(jobCard.id));
  return { ok: true, sentTo: to };
}

/** Starts one send by itself, remembered while it goes and if it fails. */
function goByItself(key: string, to: string, send: () => Promise<SendOutcome>, what: string) {
  const done = send().catch((err): SendOutcome => ({ ok: false, status: 500, error: err instanceof Error ? err.message : String(err) }));
  going.set(key, { to, done });
  void done.then((r) => {
    going.delete(key);
    if (r.ok) console.log(`[email] ${what} emailed by itself`);
    else {
      failed.set(key, { error: r.error, at: Date.now() });
      console.error(`[email] ${what} was not emailed by itself: ${r.error.slice(0, 200)}`);
    }
  });
}

/** The order's customer address on file, when the office asked for the note to go by itself. */
async function autoTarget(orderId: string): Promise<string | null> {
  const { rows } = await pool.query<{ email_note: boolean; email: string | null }>(
    `select o.email_note, c.email from orders o join customers c on c.id = o.customer_id where o.id = $1`, [orderId]);
  const r = rows[0];
  if (!r?.email_note) return null;
  const to = (r.email ?? '').trim();
  return isEmail(to) ? to : null;
}

/** After a signed delivery: the note to the customer's email on file, if the office switched it on. */
export async function emailNoteByItself(orderId: string, deliveryId: string): Promise<void> {
  const to = await autoTarget(orderId);
  if (!to || !getEmailProvider().ready) return;
  const d = await getDelivery(deliveryId);
  if (!d || d.emailSentAt) return;
  /* The note says which: drivers see "th••••@…", never the whole address in the log either. */
  goByItself(deliveryKey(deliveryId), to, () => deliveryNoteNow(deliveryId, to), `the delivery note (delivery ${deliveryId})`);
}

/** After a job card is closed: the final job card, the same way. */
export async function emailJobCardByItself(orderId: string): Promise<void> {
  const to = await autoTarget(orderId);
  if (!to || !getEmailProvider().ready) return;
  const jc = await getJobCardByOrder(orderId);
  if (!jc || jc.status !== 'closed') return;
  goByItself(jobCardKey(jc.id), to, () => jobCardNow(orderId, to), `the job card (${jc.jobCardNo})`);
}
