import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { rateLimit } from '../middleware/rateLimit.js';
import {
  CODE_HOURS, KEY_HEADER, codeHash, forgetDevice, forgetLock, isRescueCode, kindOf, lockForcedOff, lockOn, lockStored, newCode, registerDevice,
  rescueSet, resolveDevice, UNUSED_DAYS
} from '../auth/deviceLock.js';

/*
 * Only registered devices (auth/deviceLock.ts).
 *   GET  /device/status              is the lock on, and is this device registered (the app asks when it opens)
 *   POST /device/register            the code typed on an unregistered device: Management's one-time code, or the
 *                                    emergency code in Render; its answer carries the device's key. Ten tries per 15 minutes.
 *   GET  /devices                    Settings → Devices (Management): the lock, the devices, the codes waiting, who has none
 *   POST /devices/codes              a one-time code for one device (shown once, works for 24 hours)
 *   POST /devices/codes/:id/cancel
 *   POST /devices/:id/remove         off the list; signed out on it at once (never the device in hand)
 *   PUT  /devices/lock               only registered devices: on or off
 */
export const deviceAccessRouter = Router();
const tries = rateLimit({ windowMs: 15 * 60_000, max: 10, message: 'Too many tries. Wait 15 minutes.' });

deviceAccessRouter.get('/status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await resolveDevice(req);
    const on = await lockOn();
    res.json({ lock: on, registered: !!req.device });
  } catch {
    /* Not known just now: the app carries on as before; the server still refuses what it must. */
    res.json({ lock: false, registered: !!req.device, unknown: true });
  }
});

deviceAccessRouter.post('/register', tries, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = z.object({ code: z.string().trim().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "That code doesn't work.", code: 'bad_code' });
  /* A registered device typing a code does not use it up. */
  await resolveDevice(req);
  if (req.device) return res.json({ ok: true });
  const code = parsed.data.code;
  if (isRescueCode(code)) {
    const d = await registerDevice(null, req, null, { via: 'rescue', by: null, name: 'Emergency code' });
    console.warn('[devices] a device was registered with the emergency code');
    return res.json({ ok: true, key: d.key });
  }
  const out = await withTransaction(async (c) => {
    const { rows: [k] } = await c.query<{ id: string; name: string; made_by: string }>(
      `select id, name, made_by from app_device_codes
        where code_hash = $1 and used_at is null and cancelled_at is null and expires_at > now() for update`, [codeHash(code)]);
    if (!k) return null;
    const d = await registerDevice(c, req, null, { via: 'code', by: k.made_by, name: k.name });
    await c.query(`update app_device_codes set used_at = now(), device_id = $2 where id = $1`, [k.id, d.id]);
    return d;
  });
  if (!out) {
    await pool.query(`insert into app_device_log (who_id, who_name, action, detail) values (null, 'A device not registered', 'wrong code', $1)`,
      [[kindOf(req.get('user-agent')), req.ip].filter(Boolean).join(' · ').slice(0, 120)]).catch(() => undefined);
    return res.status(400).json({ error: "That code doesn't work.", code: 'bad_code' });
  }
  res.json({ ok: true, key: out.key });
});

/* The people the lock would stop: a session still open that is tied to no device (an older copy of the app, or from
   before this release), or to a device whose key has never been used; or signed in in the last 30 days and on no
   registered device. The lock goes on when nobody is named (or Management says so knowing who). */
async function missingPeople(): Promise<string[]> {
  const { rows } = await pool.query<{ name: string }>(
    `select d.name from drivers d
      where d.active and (
        exists (select 1 from refresh_sessions s left join app_devices v on v.id = s.device_id and v.removed_at is null
                 where s.driver_id = d.id and not s.revoked and s.expires_at > now()
                   and (v.id is null or v.last_seen_at <= v.registered_at))
        or (exists (select 1 from refresh_sessions s where s.driver_id = d.id and s.created_at > now() - interval '30 days')
            and not exists (select 1 from app_device_users du join app_devices v on v.id = du.device_id
                             where du.user_id = d.id and v.removed_at is null)))
      order by d.name`);
  return rows.map((r) => r.name);
}

export const devicesRouter = Router();
devicesRouter.use(requireAuth, requireRole('management'));

devicesRouter.get('/', async (req, res) => {
  const [devices, codes, missing, on] = await Promise.all([
    pool.query(`select d.id, d.name, d.kind, d.via, d.registered_at, d.last_seen_at, r.name as registered_by,
                       coalesce((select array_agg(u.name order by du.last_at desc) from app_device_users du join drivers u on u.id = du.user_id
                                  where du.device_id = d.id), '{}') as used_by
                  from app_devices d left join drivers r on r.id = d.registered_by
                 where d.removed_at is null order by d.last_seen_at desc`),
    pool.query(`select k.id, k.name, k.expires_at, m.name as made_by from app_device_codes k join drivers m on m.id = k.made_by
                 where k.used_at is null and k.cancelled_at is null and k.expires_at > now() order by k.made_at desc`),
    missingPeople(),
    lockOn()
  ]);
  res.json({ on, forcedOff: lockForcedOff(), rescue: rescueSet(), thisDevice: req.device?.id ?? null, unusedDays: UNUSED_DAYS,
    devices: devices.rows, codes: codes.rows, missing });
});

devicesRouter.post('/codes', rateLimit({ windowMs: 60 * 60_000, max: 30, key: (req) => `device-codes:${req.auth?.driverId}` }), async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Say whose device it is.' });
  const code = newCode();
  const { rows: [k] } = await pool.query<{ id: string; expires_at: string }>(
    `insert into app_device_codes (code_hash, name, made_by, expires_at) values ($1, $2, $3, now() + ($4 || ' hours')::interval)
     returning id, expires_at`, [codeHash(code), parsed.data.name, req.auth!.driverId, String(CODE_HOURS)]);
  await pool.query(`insert into app_device_log (who_id, who_name, action, detail) values ($1, $2, 'code made', $3)`,
    [req.auth!.driverId, req.auth!.name, parsed.data.name]);
  res.status(201).json({ id: k!.id, code, name: parsed.data.name, expiresAt: k!.expires_at });
});

devicesRouter.post('/codes/:id/cancel', async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'That code was not found.' });
  const { rows: [k] } = await pool.query<{ name: string }>(
    `update app_device_codes set cancelled_at = now() where id = $1 and used_at is null and cancelled_at is null returning name`, [id.data]);
  if (!k) return res.status(404).json({ error: 'That code was not found.' });
  await pool.query(`insert into app_device_log (who_id, who_name, action, detail) values ($1, $2, 'code cancelled', $3)`,
    [req.auth!.driverId, req.auth!.name, k.name]);
  res.json({ ok: true });
});

devicesRouter.post('/:id/remove', async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'That device was not found.' });
  /* Never the device in hand: with the lock on, its manager would be locked out. */
  if (req.device?.id === id.data) return res.status(409).json({ error: "This is the device you're using.", code: 'this_device' });
  const out = await withTransaction(async (c) => {
    const { rows: [d] } = await c.query<{ name: string }>(
      `update app_devices set removed_at = now(), removed_by = $2, removed_why = 'removed' where id = $1 and removed_at is null returning name`,
      [id.data, req.auth!.driverId]);
    if (!d) return null;
    /* Signed out on it too: whatever was open there stops at its next request. */
    const { rowCount } = await c.query(`update refresh_sessions set revoked = true where device_id = $1 and not revoked`, [id.data]);
    await c.query(`insert into app_device_log (who_id, who_name, action, device_id, detail) values ($1, $2, 'removed', $3, $4)`,
      [req.auth!.driverId, req.auth!.name, id.data, d.name]);
    return { name: d.name, signedOut: rowCount ?? 0 };
  });
  if (!out) return res.status(404).json({ error: 'That device was not found.' });
  forgetDevice(id.data);
  res.json({ ok: true, ...out });
});

devicesRouter.put('/lock', async (req, res) => {
  const parsed = z.object({ on: z.boolean(), anyway: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'On or off.' });
  const on = parsed.data.on;
  /* Never on from a device that is not on the list itself: it would lock its manager out. */
  if (on && !req.device) return res.status(409).json({ error: 'This device is not registered. Sign out and in again first.', code: 'not_registered' });
  /* Never on while someone would be stopped, unless Management says so knowing who (counted again now). */
  if (on && !parsed.data.anyway) {
    const missing = await missingPeople();
    if (missing.length) return res.status(409).json({ error: 'These people would be stopped.', code: 'people_missing', missing });
  }
  const before = await lockStored();
  await pool.query(
    `insert into app_settings (key, value, updated_by) values ('device_gate', jsonb_build_object('on', $1::boolean, 'at', now()), $2)
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, [on, req.auth!.driverId]);
  forgetLock();
  if (before !== on) {
    await pool.query(`insert into app_device_log (who_id, who_name, action, detail) values ($1, $2, 'lock', $3)`,
      [req.auth!.driverId, req.auth!.name, on ? 'on' : 'off']);
  }
  res.json({ on: await lockOn(), forcedOff: lockForcedOff() });
});

/* The device key's header, for the app's request wrapper and CORS. */
export const DEVICE_KEY_HEADER = KEY_HEADER;
