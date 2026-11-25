import { cleanedKm, type Fix } from '@puriflow/shared';
import { pool } from '../db/pool.js';

/**
 * v136 — the kilometres driven on duty, by day, driver and van (migration 041), from the positions the phone sends
 * every few seconds while on duty, cleaned (packages/shared fuelFigures.ts cleanedKm). A day is worked out again
 * until it is over (South African time); then it is final and kept. Run at start for the last 30 days not yet
 * final, and every hour for today and yesterday.
 */
const SA_TODAY = "(now() at time zone 'Africa/Johannesburg')::date";
/** driverId: that driver only (late positions from one phone, V10.1 A1); none: every driver. */
export async function rollUpDay(day: string, driverId?: string): Promise<number> {
  const { rows } = await pool.query<{ driver_id: string; vehicle: string | null; lat: string; lng: string; accuracy_m: string | null; at: Date }>(
    `select driver_id, vehicle_registration as vehicle, lat, lng, accuracy_m, recorded_at as at from driver_positions
      where on_duty and recorded_at >= ($1::date::timestamp at time zone 'Africa/Johannesburg')
        and recorded_at < (($1::date + 1)::timestamp at time zone 'Africa/Johannesburg')
        and ($2::uuid is null or driver_id = $2::uuid)
      order by driver_id, recorded_at`, [day, driverId ?? null]);
  const groups = new Map<string, Fix[]>();
  for (const r of rows) {
    const k = `${r.driver_id}|${r.vehicle ?? ''}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push({ lat: Number(r.lat), lng: Number(r.lng), accuracyM: r.accuracy_m === null ? null : Number(r.accuracy_m), at: new Date(r.at).getTime() });
  }
  const { rows: [t] } = await pool.query<{ today: string }>(`select (${SA_TODAY})::text as today`);
  const final = day < (t?.today ?? day);
  for (const [k, fixes] of groups) {
    const [driverId, vehicle] = k.split('|') as [string, string];
    const { km, used } = cleanedKm(fixes);
    await pool.query(
      `insert into daily_km (day, driver_id, vehicle, km, fixes, final, updated_at) values ($1, $2, $3, $4, $5, $6, now())
       on conflict (day, driver_id, vehicle) do update set km = excluded.km, fixes = excluded.fixes, final = excluded.final, updated_at = now()`,
      [day, driverId, vehicle, km, used, final]);
  }
  return groups.size;
}

export async function rollUpOpenDays(daysBack = 30): Promise<void> {
  const { rows } = await pool.query<{ day: string }>(
    `select d::date::text as day from generate_series(${SA_TODAY} - $1::int, ${SA_TODAY}, interval '1 day') d
      where not exists (select 1 from daily_km k where k.day = d::date and k.final)`, [daysBack]);
  for (const r of rows) await rollUpDay(r.day);
}

export function startDailyKm(): void {
  const run = () => rollUpOpenDays().catch((e) => console.error(`[daily-km] ${String(e).slice(0, 200)}`));
  void run();
  setInterval(() => { void rollUpOpenDays(1).catch((e) => console.error(`[daily-km] ${String(e).slice(0, 200)}`)); }, 60 * 60_000).unref();
}

/** The office's Fuel report asks for these, signed (routes/integrations.ts). */
export async function kmBetween(from: string, to: string) {
  await rollUpOpenDays(1);
  const { rows } = await pool.query<{ day: string; driver: string; vehicle: string; km: string }>(
    `select k.day::text as day, d.name as driver, k.vehicle, k.km::text as km from daily_km k join drivers d on d.id = k.driver_id
      where k.day between $1::date and $2::date and k.km > 0 order by k.day, d.name`, [from, to]);
  return rows.map((r) => ({ day: r.day, driver: r.driver, vehicle: r.vehicle, km: Number(r.km) }));
}
