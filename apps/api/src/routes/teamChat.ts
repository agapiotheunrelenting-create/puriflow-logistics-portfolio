import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pushToDriver } from '../services/push.js';

/**
 * Team chat (Puriflow Ops v99, §17): "Drivers & technicians".
 *
 * One conversation for the office and the field — Admin ↔ driver, Admin ↔
 * technician, driver ↔ driver, driver ↔ technician, technician ↔
 * technician — to say a driver is unavailable, ask for a reassignment,
 * clarify an order, and keep it out of private messages the office never
 * sees. It is the office's own team chat (Ops, v91), so the messages live
 * there, once; this server reaches it over the signed link it already
 * uses for completions (OPS_CALLBACK_SIGNING_SECRET), speaking for the
 * person signed in here. No new credential, and nothing a phone can call
 * on Ops directly.
 *
 * Every signed-in role may read and write: drivers, technicians and the
 * management login. A new message from the field is pushed to the other
 * field phones that turned notifications on; one from the office arrives
 * through /integrations/chat/notify (routes/integrations.ts).
 */
export const teamChatRouter = Router();
teamChatRouter.use(requireAuth);

function chatUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('chat', ev).toString(); } catch { return null; }
}

async function ops(payload: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const url = chatUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) return { status: 503, body: { error: 'The office link is not set up (OPS_FULFILLMENT_WEBHOOK_URL / OPS_CALLBACK_SIGNING_SECRET).' } };
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(url, { method: 'POST', body, signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` } });
    clearTimeout(t);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
  } catch (err) {
    return { status: 503, body: { error: `The office did not answer (${err instanceof Error ? err.message : String(err)}). If it was asleep it is waking — try again in a minute.` } };
  }
}

/* v113 (CHAT-01): who is speaking, with their home branch from this server's
   own records — the office decides from it which branch channels they may use. */
async function as(req: { auth?: { driverId: string; name: string; role: string } }) {
  const { rows } = await pool.query<{ branch: string | null }>('select branch from drivers where id = $1', [req.auth!.driverId]);
  return { id: req.auth!.driverId, name: req.auth!.name, role: req.auth!.role, branch: rows[0]?.branch ?? null };
}
const channelQ = z.string().trim().max(60).regex(/^field(:[A-Za-z][A-Za-z ]{0,40})?$/).optional();
const said = (r: { status: number; body: any }) =>
  (typeof r.body?.error === 'string' ? r.body.error : r.body?.error?.message) ?? `The office answered ${r.status}.`;

teamChatRouter.get('/', async (req, res) => {
  const q = z.object({ after: z.coerce.number().int().min(0).optional(), before: z.coerce.number().int().positive().optional(), channel: channelQ,
    /* Ops v138: the reactions changed since then. */
    rx: z.string().datetime({ offset: true }).optional() }).safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid request.' });
  const r = await ops({ op: 'list', as: await as(req), ...q.data });
  if (r.status >= 300) return res.status(r.status === 401 ? 502 : r.status).json({ error: said(r) });
  res.json(r.body);
});

teamChatRouter.get('/unread', async (req, res) => {
  const r = await ops({ op: 'unread', as: await as(req) });
  if (r.status >= 300) return res.json({ unread: 0, offline: true });
  res.json(r.body);
});

/* Ops v138 (the owner, 19 October): a reaction, WhatsApp's way — one a person a message; null takes it off.
   Nobody is told: no push. */
const REACTIONS = ['👍', '✅', '❤️', '😂', '😮', '😢', '🙏'] as const;
teamChatRouter.post('/:id/react', async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  const b = z.object({ emoji: z.enum(REACTIONS).nullable(), channel: channelQ }).safeParse(req.body);
  if (!id.success || !b.success) return res.status(400).json({ error: 'Invalid request.' });
  const r = await ops({ op: 'react', as: await as(req), messageId: id.data, emoji: b.data.emoji, ...(b.data.channel ? { channel: b.data.channel } : {}) });
  if (r.status >= 300) return res.status(r.status === 401 ? 502 : r.status).json({ error: said(r) });
  res.json(r.body);
});

teamChatRouter.post('/read', async (req, res) => {
  const b = z.object({ upTo: z.number().int().min(0), channel: channelQ }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid request.' });
  const r = await ops({ op: 'read', as: await as(req), upTo: b.data.upTo, ...(b.data.channel ? { channel: b.data.channel } : {}) });
  if (r.status >= 300) return res.status(r.status === 401 ? 502 : r.status).json({ error: said(r) });
  res.json(r.body);
});

teamChatRouter.post('/', async (req, res) => {
  const b = z.object({
    body: z.string().max(3000),
    orderRef: z.string().trim().max(40).regex(/^[A-Za-z0-9-]+$/, 'An order number, like PF-2609-00007.').nullable().optional(),
    channel: channelQ
  }).safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: b.error.issues[0]?.message ?? 'Invalid request.' });
  const channel = b.data.channel ?? 'field';
  const r = await ops({ op: 'send', as: await as(req), body: b.data.body, orderRef: b.data.orderRef ?? null, channel });
  if (r.status >= 300) return res.status(r.status === 401 ? 502 : r.status).json({ error: said(r) });
  /* The other field phones hear it — for a branch, only that branch's (and
     management's). Never the author's own. */
  const branch = channel.startsWith('field:') ? channel.slice(6) : null;
  void pushField(req.auth!.driverId, { title: `${req.auth!.name}${branch ? ` · ${branch}` : ''}: team chat`, body: String(b.data.body).trim().slice(0, 140) }, branch);
  res.status(201).json(r.body);
});

/** To every active field login with notifications on, except one. Never throws. */
export async function pushField(exceptId: string | null, note: { title: string; body: string }, branch: string | null = null): Promise<{ phones: number; people: number } | null> {
  try {
    /* v113 (CHAT-01): a branch's message reaches that branch's people and
       management, never the other branch. */
    const { rows } = await pool.query<{ id: string }>(
      `select distinct d.id from drivers d join push_subscriptions s on s.driver_id = d.id
        where d.active and ($1::uuid is null or d.id <> $1)
          and ($2::text is null or d.role = 'management' or d.branch = $2)`, [exceptId, branch]);
    for (const r of rows) await pushToDriver(r.id, { ...note, url: '/chat', tag: 'team-chat' });
    /* v219.8 (P1-8): who it could reach — the people of the branch, and of them those with notifications on — so a
       message "not delivered" can be traced from the log (counts only). */
    const { rows: [all] } = await pool.query<{ n: number }>(
      `select count(*)::int as n from drivers d where d.active and d.erased_at is null and ($1::uuid is null or d.id <> $1)
         and d.role in ('driver', 'technician', 'coordinator', 'workshop', 'management') and ($2::text is null or d.role = 'management' or d.branch = $2)`, [exceptId, branch]);
    return { phones: rows.length, people: all?.n ?? 0 };
  } catch (err) {
    console.error('[team-chat] push failed', err instanceof Error ? err.message : err);
    return null;
  }
}
