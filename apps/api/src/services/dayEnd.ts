import { pool } from '../db/pool.js';
import { reportToOps, type DaySummaryEvent, type VanCountLine } from './opsEvents.js';

/* ── The driver's day ────────────────────────────────────────────────
   Counted from the delivery records, never typed: stops signed for
   today, bottles out and back, and money taken at the door by how it
   was taken. "Today" is the day in South Africa, whatever the server's
   clock is set to. */

export interface VanCountSent { at: string; branch: string; full: number; empty: number; lines: number; reported: boolean }
export interface DaySummary {
  day: string;
  stops: number;
  bottlesOut: number;
  bottlesBack: number;
  cash: number;
  card: number;
  /** What the driver has counted and sent to the office today, so they can see their own record. */
  sent?: { load: VanCountSent | null; back: VanCountSent | null; daySentAt: string | null };
}

const johannesburgDay = (at = new Date()) => at.toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });

export async function daySummaryFor(driverId: string, day = johannesburgDay()): Promise<DaySummary> {
  const { rows } = await pool.query<{ stops: string; out: string; back: string; cash: string; card: string }>(
    `select count(*)::text as stops,
            coalesce(sum(bottles_delivered), 0)::text as out,
            coalesce(sum(bottles_collected), 0)::text as back,
            coalesce(sum(payment_amount) filter (where payment_method = 'Cash'), 0)::text as cash,
            coalesce(sum(payment_amount) filter (where payment_method is not null and payment_method <> 'Cash'), 0)::text as card
       from deliveries
      where driver_id = $1
        and (completed_at at time zone 'Africa/Johannesburg')::date = $2::date`,
    [driverId, day]
  );
  const r = rows[0];
  return {
    day,
    stops: Number(r?.stops ?? 0),
    bottlesOut: Number(r?.out ?? 0),
    bottlesBack: Number(r?.back ?? 0),
    cash: Number(r?.cash ?? 0),
    card: Number(r?.card ?? 0),
    sent: await sentToday(driverId, day)
  };
}

/** The driver's own record of the day: the van counts sent and when the day went to the office. */
async function sentToday(driverId: string, day: string): Promise<NonNullable<DaySummary['sent']>> {
  const { rows } = await pool.query<{ kind: 'van-load' | 'van-return'; branch: string; counted_at: string; lines: { full?: number; empty?: number }[] }>(
    `select kind, branch, counted_at, lines from van_counts
      where driver_id = $1 and (counted_at at time zone 'Africa/Johannesburg')::date = $2::date
      order by counted_at desc`,
    [driverId, day]
  );
  const { rows: delivered } = await pool.query<{ kind: string; delivered_at: string | null }>(
    `select kind, delivered_at from ops_events
      where kind in ('van-load', 'van-return') and payload->>'driver' = (select name from drivers where id = $1)
        and (created_at at time zone 'Africa/Johannesburg')::date = $2::date order by created_at desc`,
    [driverId, day]
  );
  const pick = (kind: 'van-load' | 'van-return'): VanCountSent | null => {
    const row = rows.find((r) => r.kind === kind);
    if (!row) return null;
    const lines = Array.isArray(row.lines) ? row.lines : [];
    return {
      at: row.counted_at, branch: row.branch, lines: lines.length,
      full: lines.reduce((n, l) => n + Number(l.full ?? 0), 0), empty: lines.reduce((n, l) => n + Number(l.empty ?? 0), 0),
      reported: delivered.some((d) => d.kind === kind && !!d.delivered_at)
    };
  };
  const { rows: sentDay } = await pool.query<{ sent_at: string }>(
    'select sent_at from day_summaries where driver_id = $1 and day = $2::date order by sent_at desc limit 1', [driverId, day]
  );
  return { load: pick('van-load'), back: pick('van-return'), daySentAt: sentDay[0]?.sent_at ?? null };
}

/** The branch the driver counted the van for this morning, if they did. */
export async function branchOfDay(driverId: string, day = johannesburgDay()): Promise<string | null> {
  const { rows } = await pool.query<{ branch: string }>(
    `select branch from van_counts where driver_id = $1 and (counted_at at time zone 'Africa/Johannesburg')::date = $2::date
      order by counted_at desc limit 1`,
    [driverId, day]
  );
  return rows[0]?.branch ?? null;
}

/**
 * Sends the day to the office, once per set of figures: going off duty
 * for lunch and again at five sends the second time only if something
 * happened in between. Returns the summary and whether it went.
 */
export async function endOfDay(driverId: string, driverName: string, notes?: string): Promise<{ summary: DaySummary; sent: boolean }> {
  const summary = await daySummaryFor(driverId);
  const branch = await branchOfDay(driverId, summary.day);
  const figures = { stops: summary.stops, bottlesOut: summary.bottlesOut, bottlesBack: summary.bottlesBack, cash: summary.cash, card: summary.card, notes: notes?.trim() || undefined };
  const { rows: last } = await pool.query<{ summary: Partial<typeof figures> }>(
    'select summary from day_summaries where driver_id = $1 and day = $2::date order by sent_at desc limit 1',
    [driverId, summary.day]
  );
  /* Field by field: the database hands jsonb back with its keys in its
     own order, so the text of the two is never the same even when the
     figures are. */
  const same = (a: Partial<typeof figures> | undefined) =>
    !!a && a.stops === figures.stops && a.bottlesOut === figures.bottlesOut && a.bottlesBack === figures.bottlesBack
    && Number(a.cash) === figures.cash && Number(a.card) === figures.card && (a.notes ?? undefined) === figures.notes;
  if (same(last[0]?.summary)) return { summary, sent: false };
  const event: DaySummaryEvent = { kind: 'day-summary', driver: driverName, branch, at: new Date().toISOString(), ...figures };
  const id = await reportToOps(event);
  if (id) {
    await pool.query('insert into day_summaries (driver_id, day, summary) values ($1, $2::date, $3)', [driverId, summary.day, JSON.stringify(figures)]);
  }
  return { summary, sent: !!id };
}

/** The van's load or what came back, kept here and told to the office. */
export async function recordVanCount(
  driverId: string,
  driverName: string,
  vehicleRegistration: string | null,
  kind: 'van-load' | 'van-return',
  branch: string,
  lines: VanCountLine[]
): Promise<{ id: string; eventId: string | null }> {
  const { rows } = await pool.query<{ id: string }>(
    'insert into van_counts (driver_id, kind, branch, vehicle_registration, lines) values ($1, $2, $3, $4, $5) returning id',
    [driverId, kind, branch, vehicleRegistration, JSON.stringify(lines)]
  );
  const eventId = await reportToOps({ kind, branch, driver: driverName, at: new Date().toISOString(), lines });
  return { id: rows[0].id, eventId };
}
