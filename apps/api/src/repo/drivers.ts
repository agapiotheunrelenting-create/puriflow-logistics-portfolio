import type { Role } from '@puriflow/shared';
import { pool } from '../db/pool.js';

export interface DriverRow {
  id: string;
  name: string;
  employee_no: string;
  login_code: string;
  password_hash: string;
  role: Role;
  active: boolean;
  /** Who last set the password: the worker themselves, a manager (a reset), or null (the seed). */
  password_set_by: string | null;
  /** When they kept the password they were given rather than choosing their own (v92). */
  password_kept_at: Date | null;
}

/** The same row by id: the passkey or code step of a management sign-in (routes/auth.ts) finishes with it. */
export async function findActiveDriverById(id: string): Promise<DriverRow | null> {
  const { rows } = await pool.query<DriverRow>(
    `select id, name, employee_no, login_code, password_hash, role, active, password_set_by, password_kept_at
     from drivers where id = $1 and active = true`, [id]);
  return rows[0] ?? null;
}
export async function findActiveDriverByLoginCode(loginCode: string): Promise<DriverRow | null> {
  const { rows } = await pool.query<DriverRow>(
    `select id, name, employee_no, login_code, password_hash, role, active, password_set_by, password_kept_at
     from drivers where login_code = $1 and active = true`,
    /* Typed on a phone: "Ptech1100 " is DEMOTC4. */
    [loginCode.trim().toUpperCase()]
  );
  return rows[0] ?? null;
}

export async function getDriverById(id: string): Promise<DriverRow | null> {
  const { rows } = await pool.query<DriverRow>(
    `select id, name, employee_no, login_code, password_hash, role, active, password_set_by, password_kept_at from drivers where id = $1`,
    [id]
  );
  return rows[0] ?? null;
}

export async function recordLoginFailure(driverId: string | null, ip: string): Promise<void> {
  await pool.query(`insert into login_failures (driver_id, ip) values ($1, $2)`, [driverId, ip]);
}

export interface RecentFailures {
  /** Failed attempts on this login code, from anywhere. */
  account: number;
  /** Failed attempts from this address, against any login code. */
  ip: number;
}

/**
 * Failed sign-ins in the window, counted two ways.
 *
 * These used to be one number — `where (driver_id = $1 or ip = $2)` —
 * and five of them locked the door. That meant five wrong passwords
 * from ONE ADDRESS locked out every account behind it, and at a branch
 * every tablet is behind one connection; a mobile network puts many
 * devices behind one address too. One driver fumbling their password
 * five times could lock the branch out of the app for a quarter of an
 * hour, first thing in the morning, with the van loaded. That is an
 * outage, not a defence.
 *
 * Separating the counts keeps both jobs:
 *
 *   account  guards one login against having its password guessed,
 *            and it counts across every address, so moving to another
 *            connection does not reset the attacker's budget.
 *
 *   ip       guards against one connection working through a list of
 *            login codes. It sits far above anything ordinary typing
 *            produces, so the branch is never shut out by a colleague's
 *            bad morning.
 *
 * One query rather than two: this runs on the hot path of every sign-in.
 */
export async function countRecentFailures(
  driverId: string | null,
  ip: string,
  windowMinutes = 15
): Promise<RecentFailures> {
  const { rows } = await pool.query<{ account: string; ip: string }>(
    `select count(*) filter (where driver_id = $1)::text as account,
            count(*) filter (where ip = $2)::text as ip
       from login_failures
      where (driver_id = $1 or ip = $2)
        and occurred_at > now() - ($3 || ' minutes')::interval`,
    [driverId, ip, String(windowMinutes)]
  );
  return { account: Number(rows[0]?.account ?? 0), ip: Number(rows[0]?.ip ?? 0) };
}

/** The vehicle as the table spells it, when it is active: the plate typed or tapped with or without its spaces
    (the owner, 25 October: the truck DEMO 02 GP and the bakkie DEMO 01 GP). */
export async function activeVehicle(registration: string): Promise<string | null> {
  const { rows } = await pool.query<{ registration: string }>(
    `select registration from vehicles where active and replace(upper(registration), ' ', '') = replace(upper($1), ' ', '') limit 1`, [registration.trim()]);
  return rows[0]?.registration ?? null;
}
export async function isVehicleActive(registration: string): Promise<boolean> {
  return (await activeVehicle(registration)) !== null;
}
