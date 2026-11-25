import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pool } from '../db/pool.js';
import { getIntegrationExternalReference } from '../repo/orders.js';

/**
 * Ops release 12 (v216.8): site evaluations — the technician's notebook on site.
 *
 * On a call-out or site visit the technician writes what they find and what is needed: free notes, the site's facts
 * (each reading measured or estimated), the lines of what to install, replace or repair with the pipe size and type,
 * photos and one short video. The notebook lives in Puriflow Ops, reached over the signed link
 * (OPS_CALLBACK_SIGNING_SECRET), speaking for the technician signed in, by their login code; nothing is kept on this
 * server. The phone keeps what it could not send and sends it again: a save carries the revision it was made from, a
 * photo and a video part their own ids, and sending to the office an event id, so Ops records each once.
 */
export const surveysRouter = Router();
surveysRouter.use(requireAuth, requireRole('technician'));

function surveysUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('surveys', ev).toString(); } catch { return null; }
}

export async function ops(payload: Record<string, unknown>, timeoutMs = 25_000): Promise<{ status: number; body: any }> {
  const url = surveysUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) return { status: 503, body: { error: 'The office link is not set up (OPS_FULFILLMENT_WEBHOOK_URL / OPS_CALLBACK_SIGNING_SECRET).' } };
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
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

export async function who(req: { auth?: { driverId: string; name: string } }) {
  const { rows } = await pool.query<{ login_code: string | null }>('select login_code from drivers where id = $1', [req.auth!.driverId]);
  return { id: req.auth!.driverId, name: req.auth!.name, ...(rows[0]?.login_code ? { loginCode: rows[0].login_code } : {}) };
}

/** Ops' answer passed on: its words, its code, and what a stale save needs to start again (the office's copy). */
function pass(res: import('express').Response, r: { status: number; body: any }) {
  if (r.status >= 300) {
    const status = r.status === 401 || r.status >= 500 ? 503 : r.status;
    return res.status(status).json({ error: said(r), code: r.body?.error?.code, ...(r.body?.error?.detail ? { detail: r.body.error.detail } : {}) });
  }
  return res.status(r.status).json(r.body);
}

const id = z.string().uuid();

surveysRouter.get('/', async (req, res) => pass(res, await ops({ op: 'list', as: await who(req) })));
surveysRouter.get('/catalogue', async (req, res) => pass(res, await ops({ op: 'catalogue', as: await who(req) })));

/* From the list's call-outs by the office's order id; from a job card by this app's own job id, which came in on the
   office's reference. */
surveysRouter.post('/open', async (req, res) => {
  const b = z.object({ orderId: id.optional(), jobId: id.optional(), purpose: z.enum(['new_installation', 'existing_system', 'resurvey']).optional() })
    .strict().refine((x) => !!x.orderId !== !!x.jobId).safeParse(req.body);
  if (!b.success) return res.status(422).json({ error: 'Open the notebook from one of your jobs.' });
  const { orderId, jobId, purpose } = b.data;
  if (jobId) {
    const ref = await getIntegrationExternalReference(jobId);
    if (!ref) return res.status(404).json({ error: 'That job did not come from the office.' });
    return pass(res, await ops({ op: 'open', as: await who(req), orderRef: ref, ...(purpose ? { purpose } : {}) }));
  }
  pass(res, await ops({ op: 'open', as: await who(req), orderId, ...(purpose ? { purpose } : {}) }));
});

surveysRouter.get('/:id', async (req, res) => {
  const s = id.safeParse(req.params.id);
  if (!s.success) return res.status(404).json({ error: 'That site evaluation was not found.' });
  pass(res, await ops({ op: 'get', as: await who(req), surveyId: s.data }));
});

surveysRouter.put('/:id/draft', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const b = z.object({ baseRev: z.number().int().min(0), draft: z.record(z.unknown()) }).strict().safeParse(req.body);
  /* The save's own id (in the address, so a phone and an API of either age work together): the same save sent again
     after its answer was lost is known as a repeat by the office. */
  const save = id.safeParse(req.query.save);
  if (!s.success || !b.success) return res.status(422).json({ error: 'The notebook could not be read.' });
  pass(res, await ops({ op: 'save', as: await who(req), surveyId: s.data, ...b.data, ...(save.success ? { saveId: save.data } : {}) }));
});

surveysRouter.post('/:id/photos', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const b = z.object({ photoId: id, data: z.string().regex(/^data:image\/(jpeg|png|webp);base64,/).max(2_100_000), caption: z.string().trim().max(200).nullable().optional() }).strict().safeParse(req.body);
  if (!s.success || !b.success) return res.status(422).json({ error: 'The photo must be a JPEG, PNG or WebP picture.' });
  pass(res, await ops({ op: 'photo', as: await who(req), surveyId: s.data, ...b.data }));
});

surveysRouter.get('/:id/photos/:photoId', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const p = id.safeParse(req.params.photoId);
  if (!s.success || !p.success) return res.status(404).json({ error: 'That photo was not found.' });
  pass(res, await ops({ op: 'photoGet', as: await who(req), surveyId: s.data, photoId: p.data }));
});

surveysRouter.delete('/:id/photos/:photoId', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const p = id.safeParse(req.params.photoId);
  if (!s.success || !p.success) return res.status(404).json({ error: 'That photo was not found.' });
  pass(res, await ops({ op: 'photoRemove', as: await who(req), surveyId: s.data, photoId: p.data }));
});

surveysRouter.post('/:id/video/:videoId', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const v = id.safeParse(req.params.videoId);
  const b = z.object({ mime: z.string().trim().max(80), size: z.number().int().positive(), chunks: z.number().int().positive().max(40),
    idx: z.number().int().min(0), data: z.string().max(2_100_000), caption: z.string().trim().max(200).nullable().optional() }).strict().safeParse(req.body);
  if (!s.success || !v.success || !b.success) return res.status(422).json({ error: 'That part of the video could not be read.' });
  pass(res, await ops({ op: 'videoPart', as: await who(req), surveyId: s.data, videoId: v.data, ...b.data }, 45_000));
});

surveysRouter.delete('/:id/video/:videoId', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const v = id.safeParse(req.params.videoId);
  if (!s.success || !v.success) return res.status(404).json({ error: 'That video was not found.' });
  pass(res, await ops({ op: 'videoRemove', as: await who(req), surveyId: s.data, videoId: v.data }));
});

surveysRouter.post('/:id/submit', async (req, res) => {
  const s = id.safeParse(req.params.id);
  const b = z.object({ eventId: id, draft: z.record(z.unknown()) }).strict().safeParse(req.body);
  if (!s.success || !b.success) return res.status(422).json({ error: 'The notebook could not be read.' });
  pass(res, await ops({ op: 'submit', as: await who(req), surveyId: s.data, ...b.data }));
});
