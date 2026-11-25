import { pool } from '../db/pool.js';

export async function setDuty(driverId: string, onDuty: boolean, vehicleRegistration: string | null): Promise<void> {
  await pool.query(
    `insert into driver_duty (driver_id, on_duty, vehicle_registration, since) values ($1,$2,$3, now())
     on conflict (driver_id) do update set on_duty = excluded.on_duty, vehicle_registration = excluded.vehicle_registration, since = now()`,
    [driverId, onDuty, vehicleRegistration]
  );
}

export interface PositionFix { lat: number; lng: number; accuracyM: number | null; at?: Date | null; fixId?: string | null; vehicle?: string | null }

export async function insertPosition(params: {
  driverId: string;
  vehicleRegistration: string | null;
  lat: number;
  lng: number;
  accuracyM: number | null;
  at?: Date | null;
  fixId?: string | null;
}): Promise<void> {
  await insertPositions(params.driverId, params.vehicleRegistration, [params]);
}

/**
 * V10.1 A1: one or more fixes, each at the time the phone took it (now when none is given), each for the van it was
 * taken in (its own, else the session's). A van no longer on the fleet list is written as none rather than refusing the
 * lot (Stage C M1). A fix the phone already sent (the same fix_id for this driver) is not written again. Returns how
 * many were written.
 */
export async function insertPositions(driverId: string, vehicleRegistration: string | null, fixes: PositionFix[]): Promise<number> {
  if (!fixes.length) return 0;
  const { rowCount } = await pool.query(
    `insert into driver_positions (driver_id, vehicle_registration, lat, lng, accuracy_m, recorded_at, fix_id, on_duty)
     select $1, (select v.registration from vehicles v where v.registration = coalesce(f.van, $2)), f.lat, f.lng, f.acc, coalesce(f.at, now()), f.fix_id, true
       from unnest($3::numeric[], $4::numeric[], $5::numeric[], $6::timestamptz[], $7::text[], $8::text[]) as f(lat, lng, acc, at, fix_id, van)
     on conflict (driver_id, fix_id) where fix_id is not null do nothing`,
    [driverId, vehicleRegistration, fixes.map((f) => f.lat), fixes.map((f) => f.lng), fixes.map((f) => f.accuracyM ?? null),
      fixes.map((f) => f.at ?? null), fixes.map((f) => f.fixId ?? null), fixes.map((f) => f.vehicle ?? null)]
  );
  return rowCount ?? 0;
}

export interface LiveFleetRow {
  driverId: string;
  driverName: string;
  vehicleRegistration: string | null;
  onDuty: boolean;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  recordedAt: string | null;
  /** When the driver went on duty (or last changed duty). */
  dutySince: string | null;
  /** Ops W82: the driver's home branch, as Management sets it on Team logins (migration 031); null when none is set.
   *  Puriflow Ops shows an Admin or a Supervisor only their own branch's vans by it. */
  branch: string | null;
}

export async function listLiveFleet(): Promise<LiveFleetRow[]> {
  const { rows } = await pool.query<{
    driver_id: string;
    driver_name: string;
    vehicle_registration: string | null;
    on_duty: boolean;
    lat: string | null;
    lng: string | null;
    accuracy_m: string | null;
    recorded_at: string | null;
    duty_since: string | null;
    branch: string | null;
  }>(
    `select d.id as driver_id, d.name as driver_name, dd.vehicle_registration, coalesce(dd.on_duty, false) as on_duty,
            dd.since as duty_since, p.lat, p.lng, p.accuracy_m, p.recorded_at, nullif(trim(d.branch), '') as branch
     from drivers d
     left join driver_duty dd on dd.driver_id = d.id
     left join lateral (
       select lat, lng, accuracy_m, recorded_at from driver_positions
       where driver_id = d.id order by recorded_at desc limit 1
     ) p on true
     where d.role = 'driver' and d.active = true
     order by d.name`
  );
  return rows.map((r) => ({
    driverId: r.driver_id,
    driverName: r.driver_name,
    vehicleRegistration: r.vehicle_registration,
    onDuty: r.on_duty,
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
    accuracyM: r.accuracy_m === null ? null : Number(r.accuracy_m),
    recordedAt: r.recorded_at,
    dutySince: r.duty_since,
    branch: r.branch
  }));
}
