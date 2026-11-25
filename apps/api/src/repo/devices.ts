import { pool } from '../db/pool.js';

/* ── The devices a login is used on (the owner, 25 October; several devices: V91-DEV1, 24 November 2026) ──────────
   Drivers and technicians: the first device a login ever signs in on is approved by itself (as before); a new one
   waits for Management's yes in Settings → Team logins, and is told so. Approving one never signs another out; removing
   one signs out that device only (routes/auth.ts keeps a session to its own device). The device's id is one it made
   for itself and keeps (state/device.ts); the app cannot prove a phone is a phone, so this is a guard against a login
   being used on a device nobody approved, not a lock against a determined one — the password still is. */

export interface LoginDevice { id: string; deviceId: string; deviceName: string; heldSince: Date; lastSeenAt: Date; approvedAt: Date | null; approvedBy: string | null }
/** Kept for the words of a refusal (the first device's name and day). */
export type HeldDevice = LoginDevice;

type Row = { id: string; device_id: string; device_name: string; held_since: Date; last_seen_at: Date; approved_at: Date | null; approved_by_name: string | null;
  removed_at: Date | null };
const COLS = 'id::text as id, device_id, device_name, held_since, last_seen_at, approved_at, approved_by_name, removed_at';
/* Stage C (M1): a device Management removed is kept, so it waits if it asks again (never approving itself); it is shown
   again only once it has asked since it was removed. */
const SHOWN = '(removed_at is null or last_seen_at > removed_at)';
const lock = (c: { query: (q: string, v: unknown[]) => Promise<unknown> }, driverId: string) => c.query('select pg_advisory_xact_lock(hashtext($1))', [`login-devices:${driverId}`]);
const shape = (r: Row): LoginDevice => ({ id: r.id, deviceId: r.device_id, deviceName: r.device_name, heldSince: r.held_since, lastSeenAt: r.last_seen_at,
  approvedAt: r.approved_at, approvedBy: r.approved_by_name });

export async function devicesFor(driverId: string): Promise<LoginDevice[]> {
  const { rows } = await pool.query<Row>(`select ${COLS} from driver_devices where driver_id = $1 and ${SHOWN} order by held_since`, [driverId]);
  return rows.map(shape);
}

/**
 * This device signing in: an approved one is let in and its visit noted; the first device a login ever uses is approved
 * by itself; any other is kept as waiting for Management and refused, told so. One transaction under the login's own
 * lock, so two devices signing in at once cannot both be taken as the first.
 */
export async function holdDevice(driverId: string, deviceId: string, deviceName: string):
  Promise<{ ok: true } | { ok: false; waiting: LoginDevice; approved: LoginDevice[]; first: boolean }> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await lock(c, driverId);
    const { rows } = await c.query<Row>(`select ${COLS} from driver_devices where driver_id = $1`, [driverId]);
    const mine = rows.find((r) => r.device_id === deviceId);
    if (mine?.approved_at) {
      await c.query(`update driver_devices set last_seen_at = clock_timestamp(), device_name = coalesce(nullif($3, ''), device_name) where driver_id = $1 and device_id = $2`,
        [driverId, deviceId, deviceName]);
      await c.query('commit');
      return { ok: true };
    }
    if (!rows.length) {
      /* Stage C (M1): no device ever (a new login, or every device let go by Release): this one is the login's first.
         A login whose devices were removed one by one keeps them on record, so the next one waits. */
      await c.query(`insert into driver_devices (driver_id, device_id, device_name, approved_at) values ($1, $2, $3, clock_timestamp())
                       on conflict (driver_id, device_id) do update set approved_at = clock_timestamp(), last_seen_at = clock_timestamp(), device_name = excluded.device_name`,
        [driverId, deviceId, deviceName]);
      await c.query('commit');
      return { ok: true };
    }
    const { rows: [w] } = await c.query<Row & { created: boolean }>(
      `insert into driver_devices (driver_id, device_id, device_name) values ($1, $2, $3)
         on conflict (driver_id, device_id) do update set last_seen_at = clock_timestamp(), device_name = coalesce(nullif(excluded.device_name, ''), driver_devices.device_name)
       returning ${COLS}, (xmax = 0) as created`, [driverId, deviceId, deviceName]);
    await c.query('commit');
    /* first: the device asked for the first time, or the first time since it was removed (the office is told then, never
       on each try). */
    const askedAgain = !!mine?.removed_at && mine.last_seen_at <= mine.removed_at;
    return { ok: false, waiting: shape(w!), approved: rows.filter((r) => r.approved_at).map(shape), first: !!w!.created || askedAgain };
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** Management approves a waiting device: it signs in from then on; every other device stays as it is. */
export async function approveDevice(driverId: string, rowId: string, by: string): Promise<LoginDevice | null> {
  const { rows } = await pool.query<Row>(
    `update driver_devices set approved_at = coalesce(approved_at, clock_timestamp()), approved_by_name = coalesce(approved_by_name, $3), removed_at = null
      where driver_id = $1 and id::text = $2 and ${SHOWN} returning ${COLS}`, [driverId, rowId, by]);
  return rows[0] ? shape(rows[0]) : null;
}

/** Whether a device may sign in now (checked again once its session is made: a removal in between wins). */
export async function deviceApproved(driverId: string, deviceId: string): Promise<boolean> {
  const { rows } = await pool.query(`select 1 from driver_devices where driver_id = $1 and device_id = $2 and approved_at is not null`, [driverId, deviceId]);
  return rows.length > 0;
}

/** Management removes one device: it is signed out (routes/management.ts) and asks again if it signs in later. */
export async function removeDevice(driverId: string, rowId: string): Promise<LoginDevice | null> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await lock(c, driverId);
    const { rows } = await c.query<Row>(
      `update driver_devices set approved_at = null, approved_by_name = null, removed_at = clock_timestamp(), last_seen_at = least(last_seen_at, clock_timestamp())
        where driver_id = $1 and id::text = $2 and ${SHOWN} returning ${COLS}`, [driverId, rowId]);
    await c.query('commit');
    return rows[0] ? shape(rows[0]) : null;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** Every device let go at once (the Release of a screen from before V91-DEV1): the next device to sign in is the first. */
export async function releaseDevice(driverId: string): Promise<LoginDevice | null> {
  const { rows } = await pool.query<Row>(`delete from driver_devices where driver_id = $1 returning ${COLS}`, [driverId]);
  return rows.length ? shape(rows[0]!) : null;
}

export async function devicesOf(driverIds: string[]): Promise<Map<string, LoginDevice[]>> {
  if (!driverIds.length) return new Map();
  const { rows } = await pool.query<Row & { driver_id: string }>(
    `select driver_id, ${COLS} from driver_devices where driver_id = any($1::uuid[]) and ${SHOWN} order by held_since`, [driverIds]);
  const out = new Map<string, LoginDevice[]>();
  for (const r of rows) out.set(r.driver_id, [...(out.get(r.driver_id) ?? []), shape(r)]);
  return out;
}
