import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { grantStepUp } from '../auth/stepUp.js';
import { PasskeyError, confirm, confirmOptions, passkeysOf, register, registrationOptions, shapePasskey, siteOf } from '../auth/passkeys.js';
import { routineCheck } from './management.js';
import { trustSession } from '../repo/sessions.js';

/**
 * v136 — a manager's passkeys (auth/passkeys.ts says why).
 *
 *   GET    /passkeys                    this login's passkeys, and whether this site can use them
 *   POST   /passkeys/register/options   the authorisation code (or a passkey's key) first, then the device is asked
 *   POST   /passkeys/register           the device's answer, checked and kept (the public half only)
 *   POST   /passkeys/confirm/options    ask the device to confirm
 *   POST   /passkeys/confirm            its answer, checked: a key good for five minutes in place of the code
 *   DELETE /passkeys/:id                taken off (with the code or a passkey's key)
 */
export const passkeysRouter = Router();
passkeysRouter.use(requireAuth, requireRole('management'));

const keyOf = (req: Request) => req.auth!.sid ?? req.auth!.driverId;
const fail = (res: Response, e: unknown) => {
  if (e instanceof PasskeyError) return res.status(e.status).json({ error: e.message });
  throw e;
};

passkeysRouter.get('/', async (req, res) => {
  let site: string | null = null;
  try { site = siteOf(req.get('origin')).rpId; } catch { site = null; }
  res.json({ site, passkeys: (await passkeysOf(req.auth!.driverId)).map(shapePasskey) });
});

passkeysRouter.post('/register/options', async (req, res) => {
  const check = await routineCheck(req, req.body?.code);
  if (!check.ok) return res.status(check.status).json({ error: check.error, ...(check.code ? { code: check.code } : {}) });
  const { rows: [me] } = await pool.query<{ login_code: string; name: string }>('select login_code, name from drivers where id = $1', [req.auth!.driverId]);
  try {
    res.json({ options: await registrationOptions({ id: req.auth!.driverId, loginCode: me?.login_code ?? '', name: me?.name ?? req.auth!.name }, keyOf(req), req.get('origin')) });
  } catch (e) { fail(res, e); }
});

passkeysRouter.post('/register', async (req, res) => {
  const parsed = z.object({ response: z.record(z.unknown()), name: z.string().trim().min(1).max(60) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Name this device.' });
  try {
    await register(req.auth!.driverId, keyOf(req), parsed.data.response as never, parsed.data.name);
  } catch (e) { return fail(res, e); }
  console.log(`[passkeys] ${req.auth!.name} added a passkey: ${parsed.data.name}`);
  res.status(201).json({ passkeys: (await passkeysOf(req.auth!.driverId)).map(shapePasskey) });
});

passkeysRouter.post('/confirm/options', async (req, res) => {
  try { res.json({ options: await confirmOptions(req.auth!.driverId, keyOf(req), req.get('origin')) }); }
  catch (e) { fail(res, e); }
});

passkeysRouter.post('/confirm', async (req, res) => {
  const parsed = z.object({ response: z.record(z.unknown()) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'No answer from the device.' });
  let device: string;
  try { device = await confirm(req.auth!.driverId, keyOf(req), parsed.data.response as never); }
  catch (e) { return fail(res, e); }
  const { key, until } = grantStepUp(req.auth!.driverId);
  /* Ops v192.11: "Use fingerprint or PIN" also puts this session's 12 hours back (repo/sessions.ts). */
  const passkeyUntil = await trustSession(req.auth!.sid);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ key, until: new Date(until).toISOString(), device, passkeyUntil: passkeyUntil ? passkeyUntil.toISOString() : null });
});

passkeysRouter.delete('/:id', async (req, res) => {
  const check = await routineCheck(req, req.body?.code);
  if (!check.ok) return res.status(check.status).json({ error: check.error, ...(check.code ? { code: check.code } : {}) });
  const { rowCount } = await pool.query(`delete from driver_passkeys where id = $1 and driver_id = $2`, [req.params.id, req.auth!.driverId]);
  if (!rowCount) return res.status(404).json({ error: 'No such passkey.' });
  res.json({ passkeys: (await passkeysOf(req.auth!.driverId)).map(shapePasskey) });
});
