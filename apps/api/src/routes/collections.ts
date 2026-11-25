import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pool } from '../db/pool.js';

/**
 * Ops v195: Supply Collections — the driver fetches a purchase order from the supplier.
 *
 * The office sends an order's outstanding lines to a driver from Puriflow Inventory. At the supplier the driver
 * ticks each line against the supplier's delivery note (the quantity when short), types the note's number, takes a
 * photo of it and sends it; the office sees it before the goods arrive. Stock moves only when the office receives
 * the goods in Inventory.
 *
 * As with the warehouse count, nothing is kept on this server: the collection lives in Puriflow Ops, reached over
 * the signed link (OPS_CALLBACK_SIGNING_SECRET), speaking for the person signed in. The phone keeps an answer it
 * could not send and sends it again with the same id, which Ops records once.
 */
export const collectionsRouter = Router();
collectionsRouter.use(requireAuth, requireRole('driver', 'management'));

function collectionsUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('collections', ev).toString(); } catch { return null; }
}

async function ops(payload: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const url = collectionsUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) return { status: 503, body: { error: 'The office link is not set up (OPS_FULFILLMENT_WEBHOOK_URL / OPS_CALLBACK_SIGNING_SECRET).' } };
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 20_000);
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

/* The collections for this driver: those still to fetch, and those answered in the last week. No prices. */
collectionsRouter.get('/', async (req, res) => {
  const r = await ops({ op: 'list', as: await who(req) });
  if (r.status >= 300) return res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: said(r) });
  res.json(r.body);
});

const reportSchema = z.object({
  eventId: z.string().uuid(),
  supplierRef: z.string().trim().max(80).optional(),
  note: z.string().trim().max(1000).optional(),
  lines: z.array(z.object({
    lineId: z.string().uuid(),
    got: z.boolean(),
    qty: z.number().min(0).max(10_000_000),
    note: z.string().trim().max(300).optional()
  })).min(1).max(200),
  /* Photos of the supplier's delivery note, made small on the phone (photo.ts). */
  photos: z.array(z.string().regex(/^data:image\/(jpeg|png|webp);base64,/).max(2_100_000)).max(3).optional()
}).strict();

collectionsRouter.post('/:id/report', async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'That collection was not found.' });
  const b = reportSchema.safeParse(req.body);
  if (!b.success) return res.status(422).json({ error: 'Tick each line, with whole or decimal figures of 0 or more.' });
  const r = await ops({ op: 'report', as: await who(req), collectionId: id.data, at: new Date().toISOString(), ...b.data });
  if (r.status >= 300) return res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: said(r), code: r.body?.error?.code });
  res.status(r.status).json(r.body);
});
