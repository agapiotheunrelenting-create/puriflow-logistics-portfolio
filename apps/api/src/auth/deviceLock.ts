import type { NextFunction, Request, Response } from 'express';
import type { PoolClient } from 'pg';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { pool, withTransaction } from '../db/pool.js';
import { verifyAccessToken, verifyRefreshToken } from './jwt.js';

/*
 * Only registered devices (the owner, 14 November 2026: "There's lack of security"; the Drivers App too, "the office
 * site and the drivers' phones"), as in Ops, HR and Expansion.
 *
 * A registered device keeps its own random key (the app sends it as X-Device-Key; only its hash is kept here). The app
 * and this server are two sites, so the key travels in a header, not a cookie. With the lock on, a device that is not
 * registered cannot sign in (anything under /auth) or use a session (any call with a bearer token): 403
 * device_not_registered, and the app shows "Sorry, you don't have access." on the owner's doors photo (five taps on the
 * line show the code box).
 *
 * Only sign-in and sessions are guarded, so everything else — Ops' signed calls (/integrations, HMAC), the health
 * check, crash reports, Clara's voice lines — is never stopped, and a call with neither does no database work.
 *
 * With the lock off, a device that signs in is registered by itself, its key in the sign-in's own answer
 * (X-Device-Key-Issued; deviceForSignIn); a session from before this release registers its device at its first call,
 * once (enrol). Only an app that keeps the key is registered: it always sends the header (the word "none" until it has
 * a key). An older copy of the app, still open on a phone until Reload, sends no header and is left alone, so no call
 * ever adds a device it could not keep. So Management turns the lock on once the drivers' phones and the office's
 * computers are in the list (Settings → Devices).
 */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The registered device this request came from. */
      device?: { id: string };
      /** The key names a device Management removed (or unused for six months): never registered again by itself. */
      deviceRemoved?: boolean;
    }
  }
}

export const KEY_HEADER = 'x-device-key';
export const ISSUED_HEADER = 'X-Device-Key-Issued';
export const UNUSED_DAYS = 180;
export const CODE_HOURS = 24;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

/* ── The lock ─────────────────────────────────────────────────────────── */
/** DEVICE_GATE=off in Render turns the lock off whatever Settings says: the way back if Management is ever locked out. */
export const lockForcedOff = () => (process.env.DEVICE_GATE ?? '').trim().toLowerCase() === 'off';
let lockSeen: { on: boolean; since: string | null; at: number } | null = null;
async function lockState(): Promise<{ on: boolean; since: string | null }> {
  if (lockForcedOff()) return { on: false, since: null };
  if (lockSeen && Date.now() - lockSeen.at < 10_000) return lockSeen;
  const { rows } = await pool.query<{ on: boolean | null; since: string | null }>(
    `select (value->>'on')::boolean as on, value->>'at' as since from app_settings where key = 'device_gate'`);
  lockSeen = { on: rows[0]?.on === true, since: rows[0]?.since ?? null, at: Date.now() };
  return lockSeen;
}
export const lockOn = async () => (await lockState()).on;
/** The lock as Management set it, whatever DEVICE_GATE says (for the log). */
export async function lockStored(): Promise<boolean> {
  const { rows } = await pool.query<{ on: boolean | null }>(`select (value->>'on')::boolean as on from app_settings where key = 'device_gate'`);
  return rows[0]?.on === true;
}
export const forgetLock = () => { lockSeen = null; };

/* ── Which device a key names ─────────────────────────────────────────── */
type Seen = { id: string; removed: boolean; at: number };
const known = new Map<string, Seen>();
async function deviceOf(key: string): Promise<Seen | null> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(key)) return null;
  const h = hash(key);
  const hit = known.get(h);
  if (hit && Date.now() - hit.at < 30_000) return hit;
  const { rows: [r] } = await pool.query<{ id: string; removed: boolean }>(
    `select id, removed_at is not null as removed from app_devices where key_hash = $1`, [h]);
  const seen = r ? { id: r.id, removed: r.removed, at: Date.now() } : null;
  if (seen) known.set(h, seen); else known.delete(h);
  if (known.size > 5000) known.clear();
  return seen;
}
/** For the routes outside the gate (the status and the code box): which device this is, if any. */
export async function resolveDevice(req: Request): Promise<void> {
  const key = req.get(KEY_HEADER) ?? '';
  const d = key ? await deviceOf(key) : null;
  if (d && !d.removed) req.device = { id: d.id };
  else if (d?.removed) req.deviceRemoved = true;
}
export function forgetDevice(id: string) { for (const [k, v] of known) if (v.id === id) known.delete(k); }

export function kindOf(ua: string | undefined): string {
  const s = ua ?? '';
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows'
    : /Mac OS X/.test(s) ? 'Mac' : /CrOS/.test(s) ? 'Chromebook' : /Linux/.test(s) ? 'Linux' : '';
  const app = /; wv\)/.test(s) ? 'the Android app' : /Edg\//.test(s) ? 'Edge' : /Firefox\/|FxiOS/.test(s) ? 'Firefox'
    : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Chrome\/|CriOS/.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : '';
  return [app, os].filter(Boolean).join(' on ').slice(0, 60);
}

export type Via = 'code' | 'signed-in' | 'rescue';
/** A new device: its key goes back to it (in the header, and in the answer of the code box); its hash stays here. */
export async function registerDevice(c: PoolClient | null, req: Request, res: Response | null,
  d: { via: Via; by: string | null; name: string; userId?: string | null; sid?: string | null }): Promise<{ id: string; key: string }> {
  const key = randomBytes(32).toString('base64url');
  const q = c ?? pool;
  const { rows: [r] } = await q.query<{ id: string }>(
    `insert into app_devices (key_hash, name, kind, via, registered_by, last_user_id) values ($1, $2, $3, $4, $5, $6) returning id`,
    [hash(key), d.name.slice(0, 80), kindOf(req.get('user-agent')), d.via, d.by, d.userId ?? null]);
  if (d.userId) await q.query(`insert into app_device_users (device_id, user_id) values ($1, $2) on conflict do nothing`, [r!.id, d.userId]);
  if (d.sid) await q.query(`update refresh_sessions set device_id = $1 where id = $2 and device_id is null`, [r!.id, d.sid]);
  await q.query(`insert into app_device_log (who_id, who_name, action, device_id, detail) values ($1, $2, 'registered', $3, $4)`,
    [d.userId ?? d.by, d.name.slice(0, 80) || 'Device', r!.id, d.via === 'code' ? 'with a code' : d.via === 'rescue' ? 'with the emergency code' : 'signed in']);
  if (res) res.setHeader(ISSUED_HEADER, key);
  req.device = { id: r!.id };
  if (!c) known.set(hash(key), { id: r!.id, removed: false, at: Date.now() });
  return { id: r!.id, key };
}

/* ── After a session is read: who uses the device, and its session tied to it ────────────────────────────────────── */
const touched = new Map<string, number>();
function touch(deviceId: string, userId: string, sid: string | undefined) {
  const k = `${deviceId}:${userId}:${sid ?? ''}`;
  const now = Date.now();
  if (now - (touched.get(k) ?? 0) < 5 * 60_000) return;
  touched.set(k, now);
  if (touched.size > 10_000) touched.clear();
  void pool.query(
    `with d as (update app_devices set last_seen_at = now(), last_user_id = $2 where id = $1 and removed_at is null returning id)
     insert into app_device_users (device_id, user_id, last_at) select id, $2, now() from d
     on conflict (device_id, user_id) do update set last_at = now()`, [deviceId, userId]).catch(() => touched.delete(k));
  if (sid) void pool.query(`update refresh_sessions set device_id = $1 where id = $2 and device_id is null`, [deviceId, sid]).catch(() => undefined);
}

/* ── The gate ─────────────────────────────────────────────────────────── */
const routed = (req: Request) => req.path.toLowerCase().replace(/\/+$/, '') || '/';
const authPath = (p: string) => p === '/auth' || p.startsWith('/auth/');
const bearerOf = (req: Request) => {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice('Bearer '.length) : null;
};
const claimsOf = (token: string) => { try { return verifyAccessToken(token); } catch { return null; } };

export function refuse(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(403).json({ error: "Sorry, you don't have access.", code: 'device_not_registered' });
}

/** Before every route: sign-in and sessions only from a registered device, while the lock is on. */
export async function deviceGate(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'OPTIONS') return next();
  const p = routed(req);
  /* The app's question "am I registered?" and the code box: the way back in, for any device (they read the key themselves). */
  if (p === '/device/status' || p === '/device/register') return next();
  /* Signing out only ends a session: never stopped, and never registers anything. */
  if (p === '/auth/logout') return next();
  const bearer = bearerOf(req);
  const signIn = authPath(p);
  /* Nothing of a session in it (Ops' signed calls, the health check, crash reports, the code box itself): never stopped,
     and no database work, so a slow database never stops Ops talking to the app. */
  if (!bearer && !signIn) return next();
  const claims = bearer ? claimsOf(bearer) : null;
  /* An expired (or broken) token opens nothing: it goes on to the sign-in check's 401, so the app refreshes it, and
     the refresh is where a session from before the lock is let in. */
  if (bearer && !claims && !signIn) return next();
  const key = req.get(KEY_HEADER) ?? '';
  try {
    const d = key ? await deviceOf(key) : null;
    if (d && !d.removed) req.device = { id: d.id };
    else if (d?.removed) req.deviceRemoved = true;
    if (req.device) {
      /* A worker's view opened on this device is not the worker using it: not noted. */
      if (claims && !claims.viewBy) touch(req.device.id, claims.sub, claims.sid);
      return next();
    }
    /* A removed device: refused at every call while the lock is on (its open app shows the page); never registered again
       by itself while it is off. */
    const lock = await lockState();
    /* The app that keeps a key always sends the header ("none" until it has one); an older copy sends none. */
    const keeps = req.get(KEY_HEADER) !== undefined;
    if (!lock.on) {
      if (claims?.sid && keeps && !req.deviceRemoved && !claims.viewBy) await enrol(req, res, { sub: claims.sub, name: claims.name, sid: claims.sid });
      return next();
    }
    if (req.deviceRemoved || !keeps) return refuse(res);
    /* A live session made on this device before the lock went on, tied to no device yet: registered now, so nobody
       already working is stopped. A session tied to another device (a copied token), or made after the lock, is not. */
    const sess = claims ? { sub: claims.sub, name: claims.name, sid: claims.sid }
      : p === '/auth/refresh' && typeof req.body?.refreshToken === 'string' ? refreshOf(req.body.refreshToken) : null;
    if (sess?.sid) {
      const sid = sess.sid;
      const pass = await withTransaction<string | null>(async (c) => {
        const { rows: [row] } = await c.query<{ device_id: string | null; before: boolean; live: boolean; name: string }>(
          `select s.device_id, ($2::timestamptz is null or s.created_at < $2::timestamptz) as before,
                  (not s.revoked and s.expires_at > now() and d.active) as live, d.name
             from refresh_sessions s join drivers d on d.id = s.driver_id
            where s.id = $1 for update of s`, [sid, lock.since]);
        if (!row || !row.live || !row.before) return null;
        /* Tied to a device already: refused without its key, even a call made at the same moment as the one that
           registered it (the app waits for the key that answer brings, and asks again with it). */
        if (row.device_id !== null) return null;
        return (await registerDevice(c, req, res, { via: 'signed-in', by: sess.sub, name: sess.name ?? row.name, userId: sess.sub, sid })).id;
      });
      if (pass) { req.device = { id: pass }; return next(); }
    }
    return refuse(res);
  } catch (e) {
    /* The lock or the device list could not be read. Last known off: nothing changes. Otherwise sign-in and sessions
       wait (503); everything else was let through above. */
    console.error('[devices] the lock could not be read', e);
    if (lockForcedOff() || (lockSeen && !lockSeen.on)) return next();
    return res.status(503).json({ error: 'The app cannot check this device just now. Try again in a minute.', code: 'unavailable' });
  }
}
/** A sign-in that worked (routes/auth.ts): its new session tied to this device. A device not on the list yet (the lock
    off; with it on, the gate has refused the sign-in already) is registered here, its key in the sign-in's own answer,
    which the app always reads. An older copy of the app (no key header) is left alone. Never stops a sign-in. */
export async function deviceForSignIn(req: Request, res: Response, who: { id: string; name: string }, sid: string) {
  try {
    if (req.device) {
      await pool.query(`update refresh_sessions set device_id = $1 where id = $2`, [req.device.id, sid]);
      await pool.query(`insert into app_device_users (device_id, user_id, last_at) values ($1, $2, now())
                        on conflict (device_id, user_id) do update set last_at = now()`, [req.device.id, who.id]);
      await pool.query(`update app_devices set last_seen_at = now(), last_user_id = $2 where id = $1`, [req.device.id, who.id]);
      return;
    }
    if (req.deviceRemoved || req.get(KEY_HEADER) === undefined || (await lockOn())) return;
    await registerDevice(null, req, res, { via: 'signed-in', by: who.id, name: who.name, userId: who.id, sid });
  } catch (e) {
    console.error('[devices] the device of a sign-in could not be noted', e);
  }
}

/* The lock off, a session tied to no device (made before this release, or by an older copy of the app): its device
   registered at its first call from the new app, once — calls made at the same moment wait for that and are not
   registered again. A session tied to a device never hands out a key again: a call with its token and no key (a token
   copied to another device, or an app whose answer never arrived) gets none. Settings → Devices lists that person until
   the device's key has been used, and with the lock on they need a code. */
async function enrol(req: Request, res: Response, s: { sub: string; name: string; sid: string }) {
  await withTransaction(async (c) => {
    const { rows: [row] } = await c.query<{ device_id: string | null }>(
      `select device_id from refresh_sessions where id = $1 and not revoked and expires_at > now() for update`, [s.sid]);
    if (row && !row.device_id) await registerDevice(c, req, res, { via: 'signed-in', by: s.sub, name: s.name, userId: s.sub, sid: s.sid });
  });
}
function refreshOf(token: string): { sub: string; name?: string; sid: string } | null {
  try { const c = verifyRefreshToken(token); return { sub: c.sub, sid: c.sid }; } catch { return null; }
}

/* ── One-time codes ───────────────────────────────────────────────────── */
/* No 0/O, 1/I/L, so a code read over the phone or typed from a WhatsApp is not mistyped. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCode(): string {
  let s = '';
  for (let i = 0; i < 8; i += 1) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
export const codeKey = (typed: string) => String(typed ?? '').toUpperCase().replace(/[\s-]/g, '');
export const codeHash = (typed: string) => hash(`pf-drv-device:${codeKey(typed)}`);
/** The emergency code in Render (DEVICE_RESCUE_CODE, 12 characters or more): registers the device it is typed on. */
export const rescueSet = () => (process.env.DEVICE_RESCUE_CODE ?? '').trim().length >= 12;
export function isRescueCode(typed: string): boolean {
  const want = (process.env.DEVICE_RESCUE_CODE ?? '').trim();
  if (want.length < 12) return false;
  return timingSafeEqual(createHash('sha256').update(codeKey(typed)).digest(), createHash('sha256').update(codeKey(want)).digest());
}

/* ── Housekeeping ─────────────────────────────────────────────────────── */
export async function pruneDevices(): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(
    `update app_devices set removed_at = now(), removed_why = 'unused'
      where removed_at is null and last_seen_at < now() - ($1 || ' days')::interval returning id`, [String(UNUSED_DAYS)]);
  if (rows.length) {
    const ids = rows.map((r) => r.id);
    await pool.query(`update refresh_sessions set revoked = true where device_id = any($1::uuid[]) and not revoked`, [ids]);
    await pool.query(`insert into app_device_log (who_id, who_name, action, device_id, detail)
                      select null, 'The app', 'removed', d.id, d.name || ' (unused for ${UNUSED_DAYS} days)' from app_devices d where d.id = any($1::uuid[])`, [ids]);
    rows.forEach((r) => forgetDevice(r.id));
  }
  return rows.length;
}
