import { Router } from 'express';
import crypto from 'node:crypto';
import { requireAuth } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pool } from '../db/pool.js';

/**
 * Ops v192.12 (the owner, 2 November: "SOPs should be available for different departments … drivers see their own
 * SOP"). The SOPs live in Puriflow Ops (My work → Documents → SOPs), approved there by a Senior Manager; nothing is
 * kept here. The phone reads its own role's, approved ones only, over the signed link this server already uses
 * (OPS_CALLBACK_SIGNING_SECRET): a driver the drivers' SOP and the one for everyone, a technician the technicians',
 * the Warehouse coordinator the count, the Workshop its own, Management all of them.
 *
 *   GET /sops                the list for this login's role
 *   GET /sops/:slug          one SOP's text
 *   POST /sops/:slug/read    Ops v217.6 (W68): "Read and understood" of the version published now, kept in Ops
 * Each carries who is reading (their id here, name and branch), so Ops keeps one record per person and version.
 */
export const sopsRouter = Router();
sopsRouter.use(requireAuth);

const FIELD_ROLES = new Set(['driver', 'technician', 'coordinator', 'workshop', 'management']);

async function ops(payload: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const ev = opsEventsUrl();
  let url: string | null = null;
  try { url = ev ? new URL('sops', ev).toString() : null; } catch { url = null; }
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) return { status: 503, body: { error: 'The office link is not set up.' } };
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
  } catch {
    return { status: 503, body: { error: 'The office did not answer. Try again in a minute.' } };
  }
}
/* v217.6 (W68): who is reading, as Ops keeps it. */
async function whoOf(driverId: string): Promise<{ id: string; name: string; branch: string | null } | null> {
  const { rows: [d] } = await pool.query<{ id: string; name: string; branch: string | null }>(
    'select id::text, name, branch from drivers where id = $1 and erased_at is null', [driverId]);
  return d ? { id: d.id, name: d.name, branch: d.branch ?? null } : null;
}
const said = (r: { status: number; body: any }) =>
  (typeof r.body?.error === 'string' ? r.body.error : r.body?.error?.message) ?? `The office answered ${r.status}.`;
/* The office asleep or unreachable reads as no connection on the phone; a refusal keeps its own status. */
const relay = (r: { status: number }) => (r.status === 401 || r.status >= 500 ? 503 : r.status);

sopsRouter.get('/', async (req, res) => {
  const role = req.auth!.role;
  if (!FIELD_ROLES.has(role)) return res.json({ sops: [] });
  const who = await whoOf(req.auth!.driverId);
  const r = await ops({ role, ...(who ? { who } : {}) });
  if (r.status >= 300) return res.status(relay(r)).json({ error: said(r) });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ sops: Array.isArray(r.body?.sops) ? r.body.sops : [] });
});

sopsRouter.get('/:slug', async (req, res) => {
  const role = req.auth!.role;
  const slug = String(req.params.slug ?? '');
  if (!FIELD_ROLES.has(role) || !/^[a-z0-9-]{2,60}$/.test(slug)) return res.status(404).json({ error: 'That SOP is not here.' });
  const who = await whoOf(req.auth!.driverId);
  const r = await ops({ role, slug, ...(who ? { who } : {}) });
  if (r.status >= 300) return res.status(relay(r)).json({ error: said(r) });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ sop: r.body?.sop ?? null });
});

sopsRouter.post('/:slug/read', async (req, res) => {
  const role = req.auth!.role;
  const slug = String(req.params.slug ?? '');
  const version = Number(req.body?.version);
  if (!FIELD_ROLES.has(role) || !/^[a-z0-9-]{2,60}$/.test(slug)) return res.status(404).json({ error: 'That SOP is not here.' });
  if (!Number.isInteger(version) || version < 1) return res.status(400).json({ error: 'Which version?' });
  const who = await whoOf(req.auth!.driverId);
  if (!who) return res.status(401).json({ error: 'Sign in again.' });
  const r = await ops({ role, slug, who, read: { version } });
  if (r.status >= 300) return res.status(relay(r)).json({ error: said(r) });
  res.status(r.status).json({ read: r.body?.read ?? null });
});
