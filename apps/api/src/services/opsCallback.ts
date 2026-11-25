import crypto from 'node:crypto';
import { calloutReport, confirmedSource } from '@puriflow/shared';
import { balanceShort } from '@puriflow/shared';
import { pool } from '../db/pool.js';
import { getDeliveryByOrder } from '../repo/deliveries.js';
import { getJobCardByOrder } from '../repo/jobcards.js';
import { getIntegrationExternalReference, getOrder, markOpsNotified } from '../repo/orders.js';
import { sweepOpsEvents } from './opsEvents.js';
import { pushSignedDocument, sweepSignedDocuments } from './signedDocuments.js';
import { reportError } from './errorReport.js';

const RETRY_DELAYS_MS = [2000, 8000, 20000];

function signOutbound(timestamp: string, body: string): string | null {
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!secret) return null;
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

async function logAttempt(orderId: string, externalReference: string, success: boolean, responseStatus: number | null, error: string | null) {
  await pool.query(
    `insert into ops_fulfillment_attempts (order_id, external_reference, success, response_status, error) values ($1,$2,$3,$4,$5)`,
    [orderId, externalReference, success, responseStatus, error]
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Both fulfilment shapes share an envelope — externalReference, orderId, status, completedAt —
 * with `fulfilmentType` saying which one it is, so ops can branch on one field rather than
 * sniffing for the presence of `bottles`. A driver reports quantities delivered and bottle
 * movement; a technician reports time on site and the parts actually used, which is what a
 * service or installation job consumes.
 */
export async function buildFulfilmentPayload(orderId: string, externalReference: string): Promise<Record<string, unknown> | null> {
  const delivery = await getDeliveryByOrder(orderId);
  if (delivery) {
    /* In the order the office sent them (v111): the office matches each answer to the line it
       sent by its place in the list, then by its wording. Unordered, two lines could swap. */
    const { rows } = await pool.query<{ product_name: string; qty_delivered: number | null; qty_ordered: number; role: string | null }>(
      'select product_name, qty_delivered, qty_ordered, role from order_items where order_id = $1 order by position nulls last, id',
      [orderId]
    );
    /* The name travels beside the employee number: the office's delivery
       history names the driver, and "DRV-004" is not a name anyone there
       recognises. The number stays for the audit trail. */
    const { rows: driverRows } = await pool.query<{ name: string }>(
      'select name from drivers where id = $1',
      [delivery.driverId]
    );
    return {
      externalReference,
      orderId,
      status: 'completed' as const,
      fulfilmentType: 'delivery' as const,
      completedAt: delivery.completedAt,
      driverEmployeeNo: delivery.driverIdNumber,
      driverName: driverRows[0]?.name ?? null,
      vehicleRegistration: delivery.vehicleRegistration,
      items: rows.map((r, position) => ({
        productName: r.product_name,
        qtyDelivered: r.qty_delivered ?? 0,
        qtyOrdered: r.qty_ordered,
        position,
        ...(r.role ? { role: r.role } : {})
      })),
      bottles:
        delivery.bottlesDelivered || delivery.bottlesCollected
          ? {
              delivered: delivery.bottlesDelivered,
              collected: delivery.bottlesCollected,
              closingBalance: delivery.bottlesClosing,
              closingBalanceText: balanceShort(delivery.bottlesClosing)
            }
          : null,
      notes: delivery.notes,
      /* The free dispenser service, on an exchange the office marked for it: true done,
         false not done. Absent on every other delivery. */
      ...(delivery.dispenserServiced === true || delivery.dispenserServiced === false
        ? { dispenserServiced: delivery.dispenserServiced }
        : {}),
      /* Ops v148: a faulty dispenser collected — booked in at the workshop in Ops. */
      ...(delivery.faultyDispenser ? { faultyDispenser: delivery.faultyDispenser } : {}),
      /* Money taken at the door lands on the customer's account in the office, against this order. */
      ...(delivery.payment ? { payment: { amount: delivery.payment.amount, method: delivery.payment.method, reference: delivery.payment.reference,
        /* v136: its receipt, or word that the card machine emailed it to the office. */
        ...(delivery.payment.receipt ? { receipt: delivery.payment.receipt } : {}),
        ...(delivery.payment.receiptEmailed ? { receiptEmailed: true } : {}) } } : {})
    };
  }

  const jobCard = await getJobCardByOrder(orderId);
  if (!jobCard || jobCard.status !== 'closed') return null;

  const order = await getOrder(orderId);
  const { rows: technicianRows } = await pool.query<{ employee_no: string }>(
    'select employee_no from drivers where id = $1',
    [jobCard.technicianId]
  );
  /* The parts the office sent, each with the technician's answer. Only
     the lines that carry Ops' key are parts; a job card raised here, or
     one from before the key existed, sends no list and Ops falls back to
     the materials. Unticked is sent as done: false, never left out —
     silence would read as nothing to report. */
  const done = new Set(jobCard.partsDone);
  const parts = (order?.items ?? [])
    .filter((it) => !!it.ref)
    .map((it) => ({ ref: it.ref as string, name: it.productName, done: done.has(it.id) }));

  return {
    externalReference,
    orderId,
    status: 'completed' as const,
    fulfilmentType: 'job_card' as const,
    completedAt: jobCard.closedAt,
    jobCardNo: jobCard.jobCardNo,
    serviceType: order?.serviceType ?? null,
    technicianEmployeeNo: technicianRows[0]?.employee_no ?? null,
    technicianName: jobCard.technicianName,
    vehicleRegistration: jobCard.vehicleRegistration,
    checkInAt: jobCard.checkInAt,
    checkOutAt: jobCard.checkOutAt,
    totalHours: jobCard.totalHours,
    /* V10.1 CO-8 (§I): each line keeps its group (and a part not fitted its reason); a line from before CO-8 sends none
       and Ops reads it as used, as it always did. Ops takes only the used groups off stock, never inspected or not fitted. */
    materials: jobCard.materials.map((m) => ({ description: m.description, partModel: m.partModel, qty: m.qty, ...(m.unit ? { unit: m.unit } : {}), ...(m.productId ? { productId: m.productId } : {}),
      ...(m.group ? { group: m.group } : {}), ...(m.group === 'not-fitted' && m.reason ? { reason: m.reason } : {}) })),
    ...(parts.length ? { parts } : {}),
    signedBy: jobCard.signeeName,
    bottles: null,
    notes: jobCard.jobNotes,
    /* v219.8 (SB218-O5): a dispenser service at the customer — the twelve answers and the customer's signature, onto the
       dispenser's record in Ops. */
    /* V10.1 CO-1: a call-out's report — self-describing (labels with the answers), the template's name and version kept. */
    /* V10.1 CO-1 (Stage C S8): the water source the technician confirmed, for the record that has none. */
    ...(order?.callout && confirmedSource(jobCard.calloutRecord) ? { calloutSource: confirmedSource(jobCard.calloutRecord) } : {}),
    ...(jobCard.calloutReport ? { calloutReport: jobCard.calloutReport }
      : order?.callout && jobCard.calloutRecord ? { calloutReport: calloutReport(order.callout, jobCard.calloutRecord) } : {}),
    ...(order?.dispenserCheck ? {
      dispenserChecks: (jobCard.dispenserAnswers ?? []).map((a) => ({ key: a.key, answer: a.answer, note: a.note ?? '' })),
      dispenserSign: { signerName: jobCard.signeeName, image: jobCard.customerSignature, toldOfFail: jobCard.toldOfFail === true }
    } : {})
  };
}

/** The office's answer in one line: its message and the fields it names (its error body is { error: { message, fields } }). */
export function opsWords(body: string): string {
  try {
    const e = (JSON.parse(body) as { error?: { message?: unknown; fields?: Record<string, unknown> } })?.error;
    if (!e) return '';
    const fields = e.fields && typeof e.fields === 'object'
      ? Object.entries(e.fields).map(([k, v]) => `${k}: ${String(v)}`).join('; ') : '';
    return `${typeof e.message === 'string' ? e.message : ''}${fields ? ` (${fields})` : ''}`.slice(0, 300);
  } catch {
    return '';
  }
}

/** One try at telling Ops. Logged either way. `final` is a refusal, not tried again at once (the sweep tries it later). */
async function attemptOnce(
  orderId: string,
  externalReference: string,
  url: string,
  body: string
): Promise<{ ok: boolean; final: boolean }> {
  const timestamp = Date.now().toString();
  const signature = signOutbound(timestamp, body);
  if (!signature) {
    console.warn('[ops-callback] OPS_CALLBACK_SIGNING_SECRET not configured — skipping notification');
    await logAttempt(orderId, externalReference, false, null, 'OPS_CALLBACK_SIGNING_SECRET not configured');
    return { ok: false, final: false };
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Puriflow-Timestamp': timestamp,
        'X-Puriflow-Signature': `sha256=${signature}`
      },
      body,
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (res.ok) {
      await logAttempt(orderId, externalReference, true, res.status, null);
      await markOpsNotified(orderId);
      return { ok: true, final: true };
    }
    /* Ops v192.9.1: what the office said, kept with the attempt (its words and the field), not only the number. */
    const said = opsWords(await res.text().catch(() => ''));
    await logAttempt(orderId, externalReference, false, res.status, `ops endpoint returned ${res.status}${said ? `: ${said}` : ''}`);
    /* A refusal (bad request, cancelled in the office, …) is not tried again at once; the sweep tries it again later.
       A timeout, a rate limit or a server fault is worth another go now. */
    const final = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
    return { ok: false, final };
  } catch (err) {
    await logAttempt(orderId, externalReference, false, null, err instanceof Error ? err.message : String(err));
    return { ok: false, final: false };
  }
}

/**
 * Outbound half of the Puriflow ops integration (Backend Spec.md §10 covers inbound intake;
 * this is the direction back). Fire-and-forget from the caller's perspective — never awaited
 * in the driver's completion request, since ops being slow or down must never delay or fail
 * a delivery completion. Every attempt is logged so "did ops get told" is answerable without
 * grepping server logs. What this does not manage in its first half-minute, the sweep below
 * finishes.
 */
export async function notifyOpsFulfillment(orderId: string): Promise<void> {
  const externalReference = await getIntegrationExternalReference(orderId);
  if (!externalReference) return; // order didn't originate from ops — nothing to call back

  const url = process.env.OPS_FULFILLMENT_WEBHOOK_URL;
  if (!url) {
    console.warn(`[ops-callback] OPS_FULFILLMENT_WEBHOOK_URL not configured — skipping notification for ${externalReference}`);
    return;
  }

  // Two shapes of fulfilment reach ops, and they are stored in different tables: a driver's
  // delivery (immutable `deliveries` row) and a technician's closed job card (`job_cards`).
  // Reading only the delivery meant every ops-originated filter service and installation
  // completed in silence — nothing sent, nothing even logged as failed.
  const payload = await buildFulfilmentPayload(orderId, externalReference);
  if (!payload) return;
  const body = JSON.stringify(payload);

  /* v135: then the signed note or job card, on its own call, so the bottles
     and the charge never wait on a document (services/signedDocuments.ts). */
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length + 1; attempt++) {
    const r = await attemptOnce(orderId, externalReference, url, body);
    if (r.ok || r.final) { void pushSignedDocument(orderId); return; }
    if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
  }

  console.error(
    `[ops-callback] ${externalReference}: Ops did not answer after ${RETRY_DELAYS_MS.length + 1} attempts — the sweep will keep trying`
  );
  void pushSignedDocument(orderId);
}

/* ── The sweep ───────────────────────────────────────────────────────
   The attempts above ran for about half a minute and then stopped for
   good. Every deploy of the office's server restarts it, and a driver
   completing a job during that minute — or while the office's server
   was otherwise unreachable — never reached the office at all: the
   order sat open there, the bottles unrecorded, with nothing to say so.
   And a completion still being retried when this server restarted was
   lost with the process.

   So every few minutes, every completed order that came from Ops and
   that Ops has not acknowledged is sent again — for two weeks, which is
   longer than any outage worth planning for. The office's side is
   replay-safe (a completion it already has changes nothing), so a
   repeat costs nothing.

   A refusal used to be final: "the same completion will be refused the
   same way". Ops v192.9.1 (2 November): eleven completions were refused
   by a fault in the office's server, and never sent again — the monthly
   exchanges done that day showed nowhere in the office. A refusal can be
   the office's own fault, put right by its next deploy, so a refused
   completion is tried again half an hour after its last refusal, up to
   144 refusals (three days of half-hours); the attempt log keeps what the
   office said each time. */
const REFUSED_TRIES = 144;
let sweeping = false;

export async function sweepUnacknowledged(limit = 50): Promise<{ tried: number; delivered: number }> {
  const url = process.env.OPS_FULFILLMENT_WEBHOOK_URL;
  if (!url || sweeping) return { tried: 0, delivered: 0 };
  sweeping = true;
  let tried = 0;
  let delivered = 0;
  try {
    const { rows } = await pool.query<{ id: string; external_reference: string }>(
      `select o.id, io.external_reference
         from orders o
         join integration_orders io on io.order_id = o.id
         left join deliveries d on d.order_id = o.id
         left join job_cards j on j.order_id = o.id
        where o.status = 'completed'
          and o.ops_notified_at is null
          and coalesce(d.completed_at, j.closed_at, now()) > now() - interval '14 days'
          and not exists (
            select 1 from ops_fulfillment_attempts a
             where a.order_id = o.id and a.response_status between 400 and 499
               and a.response_status not in (408, 429)
               and a.attempted_at > now() - interval '30 minutes'
          )
          and (select count(*) from ops_fulfillment_attempts a
                where a.order_id = o.id and a.response_status between 400 and 499
                  and a.response_status not in (408, 429)) < ${REFUSED_TRIES}
        order by coalesce(d.completed_at, j.closed_at) nulls last
        limit $1`,
      [limit]
    );
    for (const r of rows) {
      const payload = await buildFulfilmentPayload(r.id, r.external_reference);
      if (!payload) continue;
      tried++;
      const res = await attemptOnce(r.id, r.external_reference, url, JSON.stringify(payload));
      if (res.ok) delivered++;
    }
    if (tried) console.log(`[ops-callback] sweep: ${delivered} of ${tried} unacknowledged completion(s) now with Ops`);
  } catch (err) {
    console.error('[ops-callback] sweep failed', err);
    /* Ops v104: the office not hearing of finished work is worth an alert. */
    void reportError(err, { where: 'ops-callback sweep' });
  } finally {
    sweeping = false;
  }
  return { tried, delivered };
}

export function startOpsCallbackSweep(): void {
  const minutes = Number(process.env.OPS_CALLBACK_SWEEP_MINUTES ?? 5);
  if (!(minutes > 0)) return;
  /* Soon after a start, for anything a restart interrupted; then on the interval. */
  const both = () => { void sweepUnacknowledged(); void sweepOpsEvents(); void sweepSignedDocuments(); };
  setTimeout(both, 45_000).unref();
  setInterval(both, minutes * 60_000).unref();
}
