import type { PoolClient } from 'pg';
import type { Order } from '@puriflow/shared';
import { pool } from '../db/pool.js';
import { getJobCardByOrder } from '../repo/jobcards.js';

/* ── Who a job is for ────────────────────────────────────────────────
   The office decided (25 September): a filter service or installation
   goes to the technician it is assigned to; a job assigned to nobody
   goes to every technician. Until now the office's choice never left the
   office, so every technician saw every job.

   The office sends the name it chose and, where it has one, the login
   code its panel names ("lands on the DEMOTC4 login"). The code is
   matched first, then the name; either must match exactly one active
   login. No match leaves the job for everyone, with the name kept so
   the phone can still say who it was meant for. */

export interface Assignee { name: string; loginCode?: string }

export async function resolveAssignee(
  client: PoolClient | typeof pool,
  assignee: Assignee | null | undefined
): Promise<{ name: string | null; driverId: string | null }> {
  const name = assignee?.name?.trim();
  if (!name) return { name: null, driverId: null };
  const code = assignee?.loginCode?.trim();
  if (code) {
    const { rows } = await client.query<{ id: string }>(
      `select id from drivers where active and role <> 'management' and upper(login_code) = upper($1)`,
      [code]
    );
    if (rows.length === 1) return { name, driverId: rows[0].id };
  }
  const { rows } = await client.query<{ id: string }>(
    `select id from drivers where active and role <> 'management' and lower(btrim(name)) = lower($1)`,
    [name]
  );
  return { name, driverId: rows.length === 1 ? rows[0].id : null };
}

/**
 * May this technician open and work this job?
 *
 *   · a job for someone else: no, and it says whose;
 *   · a job for nobody that another technician has checked in to: no —
 *     checking in is taking the job, so two people do not work it;
 *   · otherwise yes.
 */
export async function technicianMayWork(order: Order, technicianId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const to = order.assignedTo;
  if (to?.driverId && to.driverId !== technicianId) {
    return { ok: false, error: `This job is for ${to.name}.` };
  }
  if (!to?.driverId) {
    const card = await getJobCardByOrder(order.id);
    if (card?.checkInAt && card.technicianId !== technicianId) {
      return { ok: false, error: `${card.technicianName} has started this job.` };
    }
  }
  return { ok: true };
}

/** The same rule as SQL, for the technician's lists and counts. Expects `o` (orders) and
 *  `jc` (job_cards, left-joined on order) in scope, and the technician's id at `$param`. */
export const visibleToTechnician = (param: string) =>
  `(o.assigned_driver_id = ${param} or (o.assigned_driver_id is null and (jc.check_in_at is null or jc.technician_id = ${param})))`;

/* ── Who a delivery is for (v89) ─────────────────────────────────────
   The office, 30 September: "on Puriflow Ops they select dispatch to
   Demo Person 37, dispatch to Demo Person 43 — will the order show for both of their
   accounts or only that specific person?" It showed for both, and
   Demo Person 43's orders were completed from Demo Person 37's login. Now a driver's
   lists and screens hold the orders dispatched to them, and any sent to
   nobody (or to a name that matches no login) — the rule technicians
   have had since 25 September. The office moves an order to another
   driver with Assign to … and Re-send. */
export function driverMayWork(order: Order, driverId: string): { ok: true } | { ok: false; error: string } {
  const to = order.assignedTo;
  if (to?.driverId && to.driverId !== driverId) {
    return { ok: false, error: `This order is for ${to.name}. The office can send it to you from Puriflow Ops if you are taking it.` };
  }
  return { ok: true };
}

/** The same rule as SQL, for the driver's lists. Expects `o` (orders) in scope and the driver's id at `$param`. */
export const visibleToDriver = (param: string) => `(o.assigned_driver_id is null or o.assigned_driver_id = ${param})`;
