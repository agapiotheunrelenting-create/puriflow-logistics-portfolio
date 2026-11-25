import crypto from 'node:crypto';
import { pool } from '../db/pool.js';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** V91-DEV1: `phoneId` — the device the session was signed in on (its own id), so a sign-in or a removal ends that
 *  device's sessions only. */
export async function createRefreshSession(id: string, driverId: string, token: string, expiresAt: Date, phoneId: string | null = null): Promise<void> {
  await pool.query(`insert into refresh_sessions (id, driver_id, token_hash, expires_at, phone_id) values ($1,$2,$3,$4,$5)`, [
    id,
    driverId,
    hashToken(token),
    expiresAt.toISOString(),
    phoneId
  ]);
}

export async function isRefreshSessionValid(id: string, token: string): Promise<boolean> {
  const { rows } = await pool.query<{ token_hash: string; revoked: boolean; expires_at: string }>(
    `select token_hash, revoked, expires_at from refresh_sessions where id = $1`,
    [id]
  );
  const row = rows[0];
  if (!row || row.revoked) return false;
  if (new Date(row.expires_at).getTime() < Date.now()) return false;
  return row.token_hash === hashToken(token);
}

export async function revokeRefreshSession(id: string): Promise<void> {
  await pool.query(`update refresh_sessions set revoked = true where id = $1`, [id]);
}

/** Single-active-session enforcement: called on every successful login so signing in on a new
 * device or browser immediately invalidates whatever session was open elsewhere, rather than
 * leaving both active until the old one's access token happens to expire. */
/** V91-DEV1: the sessions of one device of a login (a sign-in there again, or Management removing it). */
export async function revokeSessionsForDevice(driverId: string, phoneId: string): Promise<void> {
  await pool.query(`update refresh_sessions set revoked = true where driver_id = $1 and phone_id = $2 and revoked = false`, [driverId, phoneId]);
}

export async function revokeAllSessionsForDriver(driverId: string): Promise<void> {
  await pool.query(`update refresh_sessions set revoked = true where driver_id = $1 and revoked = false`, [driverId]);
}

/** Every session but this one: a worker who changes their own password stays signed in where
 * they did it, and every other device signed in as them is signed out. */
export async function revokeOtherSessionsForDriver(driverId: string, keepSessionId: string | undefined): Promise<void> {
  await pool.query(
    `update refresh_sessions set revoked = true where driver_id = $1 and revoked = false and id is distinct from $2`,
    [driverId, keepSessionId ?? null]
  );
}

/** Cheap, token-less liveness check for an access token's sid — lets requireAuth reject a
 * revoked session immediately instead of waiting for its next refresh. */
export async function isSessionActive(id: string): Promise<boolean> {
  const { rows } = await pool.query<{ revoked: boolean; expires_at: string }>(
    `select revoked, expires_at from refresh_sessions where id = $1`,
    [id]
  );
  const row = rows[0];
  if (!row || row.revoked) return false;
  return new Date(row.expires_at).getTime() >= Date.now();
}

/* ── Ops v192.11 (the owner, 2 November: "Passkey and opening workers view") ─────────────────────────────────────
   Migration 049. Two things kept on the session's own row, so an update to the app keeps them. */

/** How long a Management passkey confirmation covers routine Team logins work: until sign-out or 12 hours. */
export const PASSKEY_SESSION_HOURS = 12;

/** A passkey confirmed on this session (at sign-in, or with "Use fingerprint or PIN"): trusted for 12 hours, never
 * past the session's own end. A worker's view is never trusted. */
export async function trustSession(id: string | undefined): Promise<Date | null> {
  if (!id) return null;
  const { rows } = await pool.query<{ passkey_until: Date }>(
    `update refresh_sessions
        set passkey_until = least(now() + make_interval(hours => $2), expires_at)
      where id = $1 and revoked = false and view_by is null
      returning passkey_until`,
    [id, PASSKEY_SESSION_HOURS]
  );
  return rows[0]?.passkey_until ?? null;
}

/** Until when this session's passkey still covers routine work, or null. */
export async function sessionTrustedUntil(id: string | undefined): Promise<Date | null> {
  if (!id) return null;
  const { rows } = await pool.query<{ passkey_until: Date | null }>(
    `select passkey_until from refresh_sessions
      where id = $1 and revoked = false and view_by is null and expires_at > now() and passkey_until > now()`,
    [id]
  );
  return rows[0]?.passkey_until ?? null;
}

/** How long a worker's view lasts. */
export const VIEW_MINUTES = 60;

/** A worker's view: a session of its own as the worker, opened by a manager. It never revokes the worker's own
 * sessions and never touches the phone that holds the login. */
export async function createViewSession(id: string, workerId: string, token: string, by: { id: string; name: string }): Promise<Date> {
  const { rows } = await pool.query<{ expires_at: Date }>(
    `insert into refresh_sessions (id, driver_id, token_hash, expires_at, view_by, view_by_name)
     values ($1, $2, $3, now() + make_interval(mins => $4), $5, $6) returning expires_at`,
    [id, workerId, hashToken(token), VIEW_MINUTES, by.id, by.name]
  );
  return rows[0].expires_at;
}

/** Who opened this session as a view, if it is one. */
export async function viewOf(id: string | undefined): Promise<{ byId: string; byName: string; until: Date } | null> {
  if (!id) return null;
  const { rows } = await pool.query<{ view_by: string | null; view_by_name: string | null; expires_at: Date }>(
    'select view_by, view_by_name, expires_at from refresh_sessions where id = $1', [id]);
  const r = rows[0];
  return r?.view_by ? { byId: r.view_by, byName: r.view_by_name ?? 'Management', until: r.expires_at } : null;
}
