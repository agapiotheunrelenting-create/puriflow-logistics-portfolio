import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { getDeliveryByOrder } from '../repo/deliveries.js';
import { getJobCardByOrder } from '../repo/jobcards.js';
import { getIntegrationExternalReference, getOrder } from '../repo/orders.js';
import { getCustomer } from '../repo/customers.js';
import { reportError } from './errorReport.js';

/**
 * v135 — SIGNED DOCUMENTS FOR THE OFFICE (the owner's pre-launch brief, §39–41:
 * "a signed delivery note or job card may effectively live only in the Driver
 * App. That is not sufficient.").
 *
 * When a delivery is signed for, or a job card closed, the signed record goes to
 * Puriflow Ops as one document: what was handed over or done, who signed, who
 * did the work, when, and both signatures. The office keeps it unchanged
 * (ops.signed_documents), linked to the order and the customer.
 *
 *  · Its own signed call (/integrations/driver/signed-document), after the
 *    fulfilment callback and apart from it: the office's bottles and charges
 *    never wait on a document, and a document is never lost because a
 *    callback failed. Tried three times, then by the sweep for 120 days.
 *  · A content hash travels with it; the office checks it, so a copy changed
 *    on the way is refused, and a second, different copy of the same document
 *    is kept apart rather than over the first.
 *  · Where the phone was at signing is not in it: the drivers' positions are
 *    Management's (seeFleet), and an office archive is read by every login.
 *  · The office can ask for any it is missing (POST /integrations/signed-documents).
 */
export interface SignedDocument {
  kind: 'delivery_note' | 'job_card';
  reference: string;           // the order's reference (a delivery) or the job card number
  orderReference: string;      // the order's reference in Ops
  signedAt: string | null;
  signedBy: string | null;     // the customer's name as signed
  staffName: string | null;
  staffRole: 'driver' | 'technician';
  staffEmployeeNo: string | null;
  vehicle: string | null;
  customer: { name: string | null; address: string | null };
  content: Record<string, unknown>;
  signatures: { customer: string | null; staff: string | null };
  hash: string;
}

/** The same canonical form both ends hash: keys sorted, at every depth. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as Record<string, unknown>).sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}
export const hashOf = (doc: Omit<SignedDocument, 'hash'>) => crypto.createHash('sha256').update(canonical(doc)).digest('hex');

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export async function signedDocumentFor(orderId: string): Promise<SignedDocument | null> {
  const orderReference = await getIntegrationExternalReference(orderId);
  if (!orderReference) return null;
  const order = await getOrder(orderId);
  if (!order) return null;
  const customer = await getCustomer(order.customerId);
  const delivery = await getDeliveryByOrder(orderId);
  let doc: Omit<SignedDocument, 'hash'> | null = null;
  if (delivery && delivery.customerSignature) {
    const { rows: who } = await pool.query<{ name: string; employee_no: string }>('select name, employee_no from drivers where id = $1', [delivery.driverId]);
    const { rows: lines } = await pool.query<{ product_name: string; qty_delivered: number | null; qty_ordered: number; role: string | null }>(
      'select product_name, qty_delivered, qty_ordered, role from order_items where order_id = $1 order by position nulls last, id', [orderId]);
    doc = {
      kind: 'delivery_note', reference: orderReference, orderReference,
      signedAt: iso(delivery.completedAt), signedBy: delivery.signeeName ?? null,
      staffName: who[0]?.name ?? null, staffRole: 'driver', staffEmployeeNo: who[0]?.employee_no ?? delivery.driverIdNumber ?? null,
      vehicle: delivery.vehicleRegistration ?? null,
      customer: { name: customer?.name ?? null, address: customer?.address ?? null },
      content: {
        typeLabel: order.typeLabel,
        lines: lines.map((l) => ({ product: l.product_name, ordered: l.qty_ordered, delivered: l.qty_delivered ?? 0, ...(l.role ? { role: l.role } : {}) })),
        bottles: { opening: delivery.bottlesOpening ?? null, delivered: delivery.bottlesDelivered ?? 0, collected: delivery.bottlesCollected ?? 0,
          closing: delivery.bottlesClosing ?? null },
        ...(delivery.payment ? { payment: { amount: delivery.payment.amount, method: delivery.payment.method, reference: delivery.payment.reference } } : {}),
        ...(delivery.dispenserServiced === true || delivery.dispenserServiced === false ? { dispenserServiced: delivery.dispenserServiced } : {}),
        notes: delivery.notes ?? ''
      },
      signatures: { customer: delivery.customerSignature ?? null, staff: delivery.driverSignature ?? null }
    };
  } else {
    const card = await getJobCardByOrder(orderId);
    if (!card || card.status !== 'closed' || !card.customerSignature) return null;
    const { rows: who } = await pool.query<{ employee_no: string }>('select employee_no from drivers where id = $1', [card.technicianId]);
    const done = new Set(card.partsDone);
    doc = {
      kind: 'job_card', reference: card.jobCardNo, orderReference,
      signedAt: iso(card.closedAt), signedBy: card.signeeName ?? null,
      staffName: card.technicianName ?? null, staffRole: 'technician', staffEmployeeNo: who[0]?.employee_no ?? null,
      vehicle: card.vehicleRegistration ?? null,
      customer: { name: customer?.name ?? null, address: customer?.address ?? null },
      content: {
        typeLabel: order.typeLabel, serviceType: order.serviceType ?? null,
        checkInAt: iso(card.checkInAt), checkOutAt: iso(card.checkOutAt), totalHours: card.totalHours ?? null,
        parts: order.items.filter((it) => !!it.ref).map((it) => ({ name: it.productName, done: done.has(it.id) })),
        /* V10.1 CO-8: a line's group and reason as signed (none on a card from before CO-8: its copy reads as it did). */
        materials: card.materials.map((m) => ({ description: m.description, partModel: m.partModel, qty: m.qty,
          ...(m.unit && m.group ? { unit: m.unit } : {}), ...(m.group ? { group: m.group } : {}), ...(m.group === 'not-fitted' && m.reason ? { reason: m.reason } : {}) })),
        ...(order.labourOnly ? { labourOnly: true } : {}),
        notes: card.jobNotes ?? ''
      },
      signatures: { customer: card.customerSignature ?? null, staff: card.technicianSignature ?? null }
    };
  }
  return { ...doc, hash: hashOf(doc) };
}

function signOutbound(timestamp: string, body: string): string | null {
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!secret) return null;
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}
/** Where the office takes them: OPS_SIGNED_DOCUMENT_URL, or beside the fulfilment callback. */
export function signedDocumentUrl(): string | null {
  const own = (process.env.OPS_SIGNED_DOCUMENT_URL ?? '').trim();
  if (own) return own;
  const fulfil = (process.env.OPS_FULFILLMENT_WEBHOOK_URL ?? '').trim();
  return fulfil ? fulfil.replace(/\/fulfil(l)?ment\/?$/, '/signed-document') : null;
}

/** One try. Ok when the office has it (stored now, or already). */
async function sendOnce(orderId: string, body: string): Promise<{ ok: boolean; final: boolean; status: number | null }> {
  const url = signedDocumentUrl();
  const timestamp = Date.now().toString();
  const signature = signOutbound(timestamp, body);
  if (!url || !signature) return { ok: false, final: true, status: null };
  try {
    const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` }, body });
    if (res.ok) {
      await pool.query('update orders set signed_doc_sent_at = now() where id = $1', [orderId]);
      return { ok: true, final: true, status: res.status };
    }
    /* Refused for what it is: the same answer next time. Not a signature (a fixed secret mends it), and not
       a 404 (an office not yet updated to keep them: the sweep tries again once it is). */
    const final = [400, 409, 413, 422].includes(res.status);
    if (final) await pool.query('update orders set signed_doc_refused_at = now() where id = $1', [orderId]);
    return { ok: false, final, status: res.status };
  } catch {
    return { ok: false, final: false, status: null };
  }
}

const DELAYS = [3000, 15000, 45000];
/** After a signing: to the office, a few times; the sweep does the rest. Never awaited by the driver's request. */
export async function pushSignedDocument(orderId: string): Promise<void> {
  try {
    const doc = await signedDocumentFor(orderId);
    if (!doc) return;
    const body = JSON.stringify(doc);
    for (let i = 0; i <= DELAYS.length; i++) {
      const r = await sendOnce(orderId, body);
      if (r.ok || r.final) {
        if (!r.ok && r.status) console.warn(`[signed-document] ${doc.reference}: the office refused it (${r.status})`);
        return;
      }
      if (i < DELAYS.length) await new Promise((res) => setTimeout(res, DELAYS[i]));
    }
  } catch (err) {
    void reportError(err, { where: 'signed document push' });
  }
}

let sweeping = false;
/** Every completed order from the office whose signed document the office has not taken, for 120 days. */
export async function sweepSignedDocuments(limit = 25): Promise<{ tried: number; sent: number }> {
  if (sweeping || !signedDocumentUrl()) return { tried: 0, sent: 0 };
  sweeping = true;
  let tried = 0, sent = 0;
  try {
    const { rows } = await pool.query<{ id: string }>(
      `select o.id from orders o
         join integration_orders io on io.order_id = o.id
         left join deliveries d on d.order_id = o.id
         left join job_cards j on j.order_id = o.id and j.status = 'closed'
        where o.status = 'completed' and o.signed_doc_sent_at is null and o.signed_doc_refused_at is null
          and (d.customer_signature is not null or j.customer_signature is not null)
          and coalesce(d.completed_at, j.closed_at) > now() - interval '120 days'
        order by coalesce(d.completed_at, j.closed_at) limit $1`, [limit]);
    for (const r of rows) {
      const doc = await signedDocumentFor(r.id);
      if (!doc) continue;
      tried++;
      if ((await sendOnce(r.id, JSON.stringify(doc))).ok) sent++;
    }
    if (tried) console.log(`[signed-document] sweep: ${sent} of ${tried} now with the office`);
  } catch (err) {
    void reportError(err, { where: 'signed document sweep' });
  } finally {
    sweeping = false;
  }
  return { tried, sent };
}

/** The office asking for the ones it is missing, by order reference. */
export async function signedDocumentsByReference(references: string[]): Promise<SignedDocument[]> {
  if (!references.length) return [];
  const { rows } = await pool.query<{ order_id: string }>(
    'select order_id from integration_orders where external_reference = any($1::text[])', [references]);
  const out: SignedDocument[] = [];
  for (const r of rows) {
    const doc = await signedDocumentFor(r.order_id);
    if (doc) out.push(doc);
  }
  return out;
}
