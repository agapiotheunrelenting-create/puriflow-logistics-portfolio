import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pool } from '../db/pool.js';

/**
 * Ops v148: the Workshop (the owner, 21 October: "Add a new role election called workshop").
 *
 * A Workshop login repairs dispensers. On the phone it has its repairs list and the team chat. The repairs live in
 * Puriflow Ops (routes/workshop.ts there), reached over the signed link this server already uses
 * (OPS_CALLBACK_SIGNING_SECRET), speaking for the person signed in at their branch (Team logins), or every branch
 * when they have none. Nothing is kept here. A faulty dispenser reaches the list when a driver collects it on a
 * rental stop: the completion carries it to Ops (services/opsCallback.ts).
 */
export const workshopRouter = Router();
workshopRouter.use(requireAuth, requireRole('workshop', 'management'));

function workshopUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('workshop', ev).toString(); } catch { return null; }
}

async function ops(payload: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const url = workshopUrl();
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
/* The office unreachable reads as no connection on the phone; its own refusals are passed on as they are. */
const passOn = (res: import('express').Response, r: { status: number; body: any }) =>
  res.status(r.status === 401 || r.status >= 500 ? 503 : r.status).json({ error: said(r), code: r.body?.error?.code });

async function who(req: { auth?: { driverId: string; name: string; role?: string } }) {
  const { rows } = await pool.query<{ branch: string | null; role: string }>('select branch, role from drivers where id = $1', [req.auth!.driverId]);
  /* Management's own login reads every branch. */
  const branch = rows[0]?.role === 'management' ? null : rows[0]?.branch ?? null;
  return { id: req.auth!.driverId, name: req.auth!.name, branch };
}

workshopRouter.get('/repairs', async (req, res) => {
  const show = req.query.show === 'done' ? 'done' : 'open';
  const r = await ops({ op: 'list', as: await who(req), show });
  if (r.status >= 300) return passOn(res, r);
  res.json(r.body);
});

workshopRouter.get('/parts', async (req, res) => {
  const r = await ops({ op: 'parts', as: await who(req) });
  if (r.status >= 300) return passOn(res, r);
  res.json(r.body);
});

const id = z.string().uuid();
workshopRouter.post('/repairs/:id/start', async (req, res) => {
  const rid = id.safeParse(req.params.id);
  if (!rid.success) return res.status(404).json({ error: 'No such repair.' });
  const r = await ops({ op: 'start', as: await who(req), id: rid.data });
  if (r.status >= 300) return passOn(res, r);
  res.json(r.body);
});

const doneSchema = z.object({
  faultFound: z.string().trim().min(1).max(500),
  workDone: z.string().trim().max(1000).default(''),
  hours: z.number().min(0).max(500),
  outcome: z.enum(['to_stock', 'to_customer', 'written_off']),
  partsFrom: z.string().trim().max(80).optional(),
  parts: z.array(z.object({ itemId: z.string().trim().min(3).max(20), qty: z.number().gt(0).max(10_000) })).max(50).default([])
}).strict();
workshopRouter.post('/repairs/:id/done', async (req, res) => {
  const rid = id.safeParse(req.params.id);
  if (!rid.success) return res.status(404).json({ error: 'No such repair.' });
  const b = doneSchema.safeParse(req.body);
  if (!b.success) return res.status(422).json({ error: 'Say what the fault was, the hours, and where it goes.' });
  const r = await ops({ op: 'done', as: await who(req), id: rid.data, repair: b.data });
  if (r.status >= 300) return passOn(res, r);
  res.json(r.body);
});
