import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pool } from '../db/pool.js';

/**
 * v105: the Warehouse count, by the Warehouse Coordinator.
 *
 * The coordinator works from the store and goes with the drivers to the
 * Warehouse to count it. Here they get the Warehouse's items from Puriflow
 * Inventory and send what they counted; it lands in Inventory's Stock
 * count for the Warehouse (Ops: routes/fieldWarehouse.ts), where the
 * office sees the variances and finishes it. A blind count: no figure the
 * book expects ever reaches the phone.
 *
 * Nothing is kept on this server: the items and the count live in Puriflow
 * Ops, reached over the signed link this server already uses
 * (OPS_CALLBACK_SIGNING_SECRET), speaking for the person signed in. The
 * phone keeps an unsent count and sends it again with the same id, which
 * Ops records once. Ops v215: each send is answered with the office's
 * receipt, and a recount of the items far from the book goes on the same
 * count, beside the first, until the office takes it.
 */
export const warehouseRouter = Router();
warehouseRouter.use(requireAuth, requireRole('coordinator', 'management'));

function warehouseUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('warehouse', ev).toString(); } catch { return null; }
}

async function ops(payload: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const url = warehouseUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) return { status: 503, body: { error: 'The office link is not set up (OPS_FULFILLMENT_WEBHOOK_URL / OPS_CALLBACK_SIGNING_SECRET).' } };
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(url, { method: 'POST', body, signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` } });
    clearTimeout(t);
    return { status: res.status, body: await res.json().catch(() => ({})) };
  } catch (err) {
    return { status: 503, body: { error: `The office did not answer (${err instanceof Error ? err.message : String(err)}). If it was asleep it is waking — try again in a minute.` } };
  }
}

const said = (r: { status: number; body: any }) =>
  (typeof r.body?.error === 'string' ? r.body.error : r.body?.error?.message) ?? `The office answered ${r.status}.`;

async function who(req: { auth?: { driverId: string; name: string } }) {
  const { rows } = await pool.query<{ login_code: string | null }>('select login_code from drivers where id = $1', [req.auth!.driverId]);
  return { id: req.auth!.driverId, name: req.auth!.name, ...(rows[0]?.login_code ? { loginCode: rows[0].login_code } : {}) };
}

/* The items to count, and the months a count may be for. No figures. */
warehouseRouter.get('/items', async (req, res) => {
  const r = await ops({ op: 'items', as: await who(req) });
  /* The office unreachable reads as no connection on the phone, so the
     last list it kept is shown. */
  if (r.status >= 300) return res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: said(r) });
  res.json(r.body);
});

const monthField = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const countSchema = z.object({
  id: z.string().uuid(),
  month: monthField,
  /* Ops v215: a recount of the items the office flagged, on the count it named in its answer. */
  kind: z.enum(['count', 'recount']).optional(),
  countId: z.string().uuid().optional(),
  lines: z.array(z.object({ itemId: z.string().trim().min(3).max(20), qty: z.number().min(0).max(10_000_000) })).min(1).max(600)
}).strict();

/* Ops v215: the office answers each send with what it now holds — the count's number, this send, and which items are
   far from the book (names only: the phone stays blind). The phone shows it as the office's receipt. */
warehouseRouter.post('/count', async (req, res) => {
  const b = countSchema.safeParse(req.body);
  if (!b.success) return res.status(422).json({ error: 'Count at least one item, with whole or decimal figures of 0 or more.' });
  if (b.data.kind === 'recount' && !b.data.countId) return res.status(422).json({ error: 'A recount is sent for the count the office named.' });
  const r = await ops({ op: 'count', as: await who(req), id: b.data.id, month: b.data.month, at: new Date().toISOString(), lines: b.data.lines,
    ...(b.data.kind ? { kind: b.data.kind } : {}), ...(b.data.countId ? { countId: b.data.countId } : {}) });
  if (r.status >= 300) return res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: said(r), code: r.body?.error?.code });
  res.status(r.status).json(r.body);
});

/* Ops v215: what the office holds for a month's count, asked again (the answer to the last send, if it was missed). */
warehouseRouter.get('/status', async (req, res) => {
  const m = monthField.safeParse(req.query.month);
  if (!m.success) return res.status(422).json({ error: 'Say which month-end.' });
  const r = await ops({ op: 'status', as: await who(req), month: m.data });
  if (r.status >= 300) return res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: said(r), code: r.body?.error?.code });
  res.json(r.body);
});
