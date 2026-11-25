import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { FIELD_BRANCHES, FUEL_KM_JUMP, countText, fillFigures, randText, type FuelFill } from '@puriflow/shared';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { opsEventsUrl } from '../services/opsEvents.js';
import { pool } from '../db/pool.js';

/**
 * v114: FUEL CONSUMPTION — the owner, 8 October.
 *
 * A driver (or a technician who drives) records each fill-up on the phone:
 * the van, the litres, the rands, the odometer and a photo of the slip. It
 * is kept here and sent to Puriflow Ops over the signed link
 * (OPS_CALLBACK_SIGNING_SECRET), where it becomes a Fuel expense for the
 * branch (Ops: routes/expenses.ts), once — Ops files it by this entry's id,
 * so sending again never makes two. What did not get through (the office
 * asleep, no signal) is sent again the next time the list is opened.
 */
export const fuelRouter = Router();
fuelRouter.use(requireAuth, requireRole('driver', 'technician', 'management'));

const SLIP = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const saToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });

function fuelUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('fuel', ev).toString(); } catch { return null; }
}

type Row = { id: string; driver_id: string; driver_name: string; branch: string; vehicle: string; filled_on: string | Date; litres: string;
  amount: string; odometer: number; station: string; slip: string | null; had_slip: boolean; sent_at: Date | null; ops_ref: string | null;
  last_error: string | null; created_at: Date };
const day = (v: string | Date) => (v instanceof Date
  ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : String(v).slice(0, 10));
const shape = (r: Row) => ({
  id: r.id, branch: r.branch, vehicle: r.vehicle, filledOn: day(r.filled_on), litres: Number(r.litres), amount: Number(r.amount),
  odometer: r.odometer, station: r.station, hadSlip: r.had_slip, sentAt: r.sent_at, opsRef: r.ops_ref, lastError: r.last_error, createdAt: r.created_at
});

/* v136: each fill-up with what it says — the price of a litre, and against the same van's fill before it the
   kilometres since, kilometres a litre and rands a kilometre (packages/shared fuelFigures.ts). */
/* Ops release 3 (R3-h): the fuel check's distance is the one the office sets (Ops → Fleet, its warnings record), read
   over the signed link each time the Fuel screen opens or a slip is saved, so the phone and the office flag a slip by
   the same figure from the moment it is changed. When the office cannot be read, the last figure it gave stays; before
   any, 2,000 km. A figure only, nothing about anyone. */
let kmJumpKept: { at: number; km: number } | null = null;
export async function fuelKmJump(): Promise<number> {
  const ev = opsEventsUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  let url: string | null = null;
  try { url = ev ? new URL('fuel/settings', ev).toString() : null; } catch { url = null; }
  if (url && secret) {
    const body = JSON.stringify({ want: 'fuel' });
    const timestamp = String(Date.now());
    const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 5_000);
      const res = await fetch(url, { method: 'POST', body, signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` } });
      clearTimeout(t);
      const out = await res.json().catch(() => ({})) as { kmJump?: unknown };
      const km = Number(out.kmJump);
      /* The office's own limits (Ops services/warnings.ts): 100 to 20,000 km. Anything else is not taken. */
      if (res.ok && Number.isFinite(km) && km >= 100 && km <= 20_000) {
        kmJumpKept = { at: Date.now(), km: Math.round(km) };
        return kmJumpKept.km;
      }
    } catch { /* the office asleep: the last figure, or the standard one */ }
  }
  return kmJumpKept?.km ?? FUEL_KM_JUMP;
}

async function withFigures(rows: Row[], kmJump?: number) {
  if (!rows.length) return [];
  const jump = kmJump ?? await fuelKmJump();
  const { rows: prev } = await pool.query<{ id: string; prev: number | null }>(
    `select f.id, (select p.odometer from fuel_entries p where p.vehicle = f.vehicle and p.odometer < f.odometer order by p.odometer desc limit 1) as prev
       from fuel_entries f where f.id = any($1::uuid[])`, [rows.map((r) => r.id)]);
  const before = new Map(prev.map((x) => [x.id, x.prev]));
  return rows.map((r) => ({ ...shape(r), figures: fillFigures({ litres: Number(r.litres), amount: Number(r.amount), odometer: r.odometer }, before.get(r.id), jump) }));
}

/** Send one entry to Ops. True when Ops has it (now, or already). */
export async function sendFuel(r: Row): Promise<boolean> {
  const url = fuelUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) {
    await pool.query('update fuel_entries set last_error = $2 where id = $1', [r.id, 'The office link is not set up yet.']);
    return false;
  }
  const body = JSON.stringify({
    ref: r.id, as: { id: r.driver_id, name: r.driver_name }, branch: r.branch, filledOn: day(r.filled_on), vehicle: r.vehicle,
    litres: Number(r.litres), amount: Number(r.amount), odometer: r.odometer, station: r.station || undefined, slip: r.slip
  });
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20_000);
    const res = await fetch(url, { method: 'POST', body, signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` } });
    clearTimeout(t);
    const out = await res.json().catch(() => ({})) as { expense?: { ref?: string }; error?: { message?: string } | string };
    if (res.status >= 300) {
      const why = typeof out.error === 'string' ? out.error : out.error?.message ?? `The office answered ${res.status}.`;
      await pool.query('update fuel_entries set last_error = $2 where id = $1', [r.id, why.slice(0, 300)]);
      return false;
    }
    /* Arrived: the photo now lives with the expense in Ops. */
    await pool.query('update fuel_entries set sent_at = now(), ops_ref = $2, last_error = null, slip = null where id = $1',
      [r.id, out.expense?.ref ?? null]);
    return true;
  } catch {
    await pool.query('update fuel_entries set last_error = $2 where id = $1', [r.id, 'The office did not answer; it is sent again shortly.']);
    return false;
  }
}

/* My fill-ups, the vans, my branch — and anything not yet at the office is sent again. */
fuelRouter.get('/', async (req, res) => {
  const me = req.auth!.driverId;
  const { rows: waiting } = await pool.query<Row>('select * from fuel_entries where driver_id = $1 and sent_at is null order by created_at limit 10', [me]);
  for (const w of waiting) await sendFuel(w);
  const { rows } = await pool.query<Row>('select * from fuel_entries where driver_id = $1 order by filled_on desc, created_at desc limit 30', [me]);
  const { rows: who } = await pool.query<{ branch: string | null }>('select branch from drivers where id = $1', [me]);
  const { rows: duty } = await pool.query<{ vehicle_registration: string | null }>('select vehicle_registration from driver_duty where driver_id = $1', [me]);
  const { rows: vans } = await pool.query<{ registration: string; description: string; last_odo: number | null; last_on: string | Date | null }>(
    `select v.registration, v.description,
            (select f.odometer from fuel_entries f where f.vehicle = v.registration order by f.odometer desc limit 1) as last_odo,
            (select f.filled_on from fuel_entries f where f.vehicle = v.registration order by f.odometer desc limit 1) as last_on
       from vehicles v where v.active order by v.registration`);
  /* v115: each van's last twelve fill-ups, by anyone, so the phone reads a new
     slip against them before it is saved (shared fuelChecks: the same rules
     the office uses). */
  const { rows: recent } = await pool.query<{ vehicle: string; filled_on: string | Date; created_at: Date; odometer: number; amount: string }>(
    `select vehicle, filled_on, created_at, odometer, amount from (
       select f.*, row_number() over (partition by f.vehicle order by f.filled_on desc, f.created_at desc) as n
         from fuel_entries f where f.vehicle = any($1)) x
      where n <= 12 order by filled_on, created_at`, [vans.map((v) => v.registration)]);
  const fillsOf = (reg: string): FuelFill[] => recent.filter((r) => r.vehicle === reg)
    .map((r) => ({ spentOn: day(r.filled_on), createdAt: new Date(r.created_at).toISOString(), odometer: r.odometer, amount: Number(r.amount) }));
  const kmJump = await fuelKmJump();
  res.json({
    entries: await withFigures(rows, kmJump), branch: who[0]?.branch ?? null, branches: FIELD_BRANCHES, kmJump,
    vehicle: duty[0]?.vehicle_registration ?? null,
    vehicles: vans.map((v) => ({ registration: v.registration, description: v.description, lastOdometer: v.last_odo, lastOn: v.last_on ? day(v.last_on) : null,
      fills: fillsOf(v.registration) }))
  });
});

const entrySchema = z.object({
  id: z.string().uuid(),
  branch: z.string().trim().min(1).max(40),
  vehicle: z.string().trim().min(2).max(40),
  filledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  litres: z.number().positive().max(400),
  amount: z.number().positive().max(50_000),
  odometer: z.number().int().min(0).max(5_000_000),
  station: z.string().trim().max(120).optional(),
  slip: z.string().max(1_600_000).nullable().optional()
}).strict();

fuelRouter.post('/', async (req, res) => {
  const p = entrySchema.safeParse(req.body);
  if (!p.success) return res.status(422).json({ error: 'Fill in the van, the date, the litres, the amount and the odometer.' });
  const b = p.data;
  if (!(FIELD_BRANCHES as readonly string[]).includes(b.branch)) return res.status(422).json({ error: 'Choose the branch the van works from.' });
  if (b.filledOn > saToday()) return res.status(422).json({ error: 'The date is today or before.' });
  if (b.slip && !SLIP.test(b.slip)) return res.status(422).json({ error: 'The slip photo did not come through: take it again.' });
  /* A rand a litre outside R10–R60 is a typing slip (the litres and the rands swapped, or a comma lost). */
  const perLitre = b.amount / b.litres;
  if (perLitre < 10 || perLitre > 60) return res.status(422).json({ error: `That is ${randText(perLitre)} a litre: check the litres and the amount.` });
  const me = req.auth!.driverId;
  const { rows: had } = await pool.query<Row>('select * from fuel_entries where id = $1', [b.id]);
  if (had[0]) {
    if (!had[0].sent_at) await sendFuel(had[0]);
    const { rows } = await pool.query<Row>('select * from fuel_entries where id = $1', [b.id]);
    return res.json({ entry: (await withFigures(rows, await fuelKmJump()))[0] });
  }
  const vehicle = b.vehicle.toUpperCase().replace(/\s+/g, ' ');
  const { rows: last } = await pool.query<{ odometer: number; filled_on: string | Date }>(
    'select odometer, filled_on from fuel_entries where vehicle = $1 order by odometer desc limit 1', [vehicle]);
  if (last[0] && b.odometer < last[0].odometer) {
    return res.status(422).json({ error: `${vehicle} read ${countText(last[0].odometer)} km on ${day(last[0].filled_on)}: the odometer cannot be lower now. Check it.` });
  }
  await pool.query(
    `insert into fuel_entries (id, driver_id, driver_name, branch, vehicle, filled_on, litres, amount, odometer, station, slip, had_slip)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (id) do nothing`,
    [b.id, me, req.auth!.name, b.branch, vehicle, b.filledOn, b.litres, b.amount, b.odometer, b.station ?? '', b.slip ?? null, !!b.slip]);
  const { rows } = await pool.query<Row>('select * from fuel_entries where id = $1', [b.id]);
  await sendFuel(rows[0]!);
  const { rows: now } = await pool.query<Row>('select * from fuel_entries where id = $1', [b.id]);
  res.status(201).json({ entry: (await withFigures(now, await fuelKmJump()))[0] });
});
