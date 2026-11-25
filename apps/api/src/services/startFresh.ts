import { pool } from '../db/pool.js';

/**
 * "Start fresh", the Driver App's half (Puriflow Ops v94).
 *
 * The office, 30 September: an option, for the owner only, "to erase
 * customer records and to delete all data … fresh from the package".
 * Puriflow Ops asks for it over the signed link once its own book is
 * cleared, so the two books agree about who exists.
 *
 *   customers   the customers and everything that hangs off them:
 *               orders, deliveries (and their photos and signatures),
 *               job cards, history, and the office notices still
 *               waiting about them;
 *   everything  that, and the day's working records: van counts, day
 *               summaries, duty and positions, and every office notice.
 *
 * Kept either way: the logins, vehicles, areas and routes, the content
 * labels and push subscriptions — set up from Render and the Management
 * screens, not records of the business's customers.
 */
export type FreshScope = 'customers' | 'everything';

const CUSTOMER_TABLES = [
  'delivery_media', 'deliveries', 'history_entries', 'job_cards', 'order_items',
  'ops_fulfillment_attempts', 'order_intake_exceptions', 'integration_orders',
  /* v132: a second driver's completion, kept for the office. */
  'second_completions', 'orders', 'customers'
];
const WORKING_TABLES = ['van_counts', 'day_summaries', 'driver_positions', 'driver_duty', 'ops_events'];

async function present(tables: string[]) {
  const { rows } = await pool.query<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = 'public' and table_name = any($1)`, [tables]);
  return tables.filter((t) => rows.some((r) => r.t === t));
}

export async function freshCounts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of await present(['customers', 'orders', 'deliveries', 'job_cards', 'van_counts', 'day_summaries'])) {
    const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from ${t}`);
    out[t] = rows[0]!.n;
  }
  return out;
}

export async function startFresh(scope: FreshScope): Promise<{ before: Record<string, number>; after: Record<string, number> }> {
  const before = await freshCounts();
  const client = await pool.connect();
  try {
    await client.query('begin');
    const customer = await present(CUSTOMER_TABLES);
    if (customer.length) await client.query(`truncate ${customer.join(', ')} restart identity cascade`);
    if (scope === 'everything') {
      const working = await present(WORKING_TABLES);
      if (working.length) await client.query(`truncate ${working.join(', ')} restart identity`);
    } else {
      /* Notices about orders that no longer exist would reach an office
         that no longer has them. Van counts, day summaries and password
         notices are not about customers, and still go. */
      await client.query(`delete from ops_events where delivered_at is null and kind not in ('password-reset', 'van-load', 'van-return', 'day-summary')`);
    }
    await client.query('commit');
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { before, after: await freshCounts() };
}

/**
 * v135 — the LAUNCH RESET, the Driver App's half (the owner's pre-launch
 * brief, §11–15): the field's working records go; the customers stay.
 *
 * Cleared: every order and what hangs off it (lines, deliveries with
 * their photos and signatures, job cards, history, the intake log and the
 * office's retry queue, second completions), the day's records (van
 * counts, day summaries, duty, the GPS trail, fuel slips) and the office
 * notices still waiting.
 *
 * Kept: the customers (with the bottle position the office sends), the
 * logins and their sessions, vehicles, areas and routes, the content
 * labels, training, push subscriptions.
 *
 * Once (launch_reset_runs): asked again it clears nothing and says when it
 * was done. And never past the office's own reset: given `since` (when the
 * office's ran), an order that reached here after it is real work, so
 * nothing is cleared and the office is told how many.
 *
 * One TRUNCATE of exactly these tables, without CASCADE: a table added
 * later that points at one of them makes this fail loudly, inside its
 * transaction, instead of being emptied without anyone deciding it.
 * Asked with { dryRun: true }, it only counts — the office's map.
 */
export const LAUNCH_CLEARED = [
  'delivery_media', 'deliveries', 'history_entries', 'job_cards', 'order_items',
  'ops_fulfillment_attempts', 'order_intake_exceptions', 'integration_orders', 'second_completions', 'orders',
  'van_counts', 'day_summaries', 'driver_positions', 'driver_duty', 'fuel_entries', 'ops_events'
] as const;
export const LAUNCH_KEPT = [
  'customers', 'drivers', 'vehicles', 'areas', 'suburb_routes', 'content_labels', 'training_progress', 'training_quizzes',
  'push_keys', 'push_subscriptions', 'refresh_sessions', 'login_failures', 'schema_migrations', 'launch_reset_runs',
  /* v143: each driver's licence and PrDP dates, from the office. */
  'driver_expiry'
] as const;

/** An order reached the Driver App after the office's reset: clearing now would lose real work. */
export class LaunchResetRefused extends Error {
  constructor(public readonly orders: number) {
    super(`${orders} order${orders === 1 ? ' has' : 's have'} reached the Driver App since the office's launch reset. Clearing it now would remove ${orders === 1 ? 'it' : 'them'}, so nothing was cleared.`);
  }
}

async function countsOf(tables: readonly string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of await present([...tables])) {
    const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from ${t}`);
    out[t] = rows[0]!.n;
  }
  return out;
}

export async function launchReset(dryRun: boolean, opts: { by?: string; since?: string } = {}): Promise<{
  cleared: Record<string, number>; kept: Record<string, number>; done: boolean; already: string | null }> {
  const cleared = await countsOf(LAUNCH_CLEARED);
  const kept = await countsOf(LAUNCH_KEPT);
  const doneAt = async (q: Pick<typeof pool, 'query'>) =>
    ((await q.query<{ done_at: Date }>('select done_at from launch_reset_runs where id = 1')).rows[0]?.done_at ?? null);
  if (dryRun) return { cleared, kept, done: false, already: (await doneAt(pool))?.toISOString() ?? null };
  const client = await pool.connect();
  try {
    await client.query('begin');
    /* One at a time; and once. */
    await client.query('lock table launch_reset_runs in share row exclusive mode');
    const was = await doneAt(client);
    if (was) {
      await client.query('rollback');
      return { cleared: {}, kept, done: true, already: was.toISOString() };
    }
    if (opts.since) {
      const { rows } = await client.query<{ n: number }>('select count(*)::int as n from orders where created_at > $1', [opts.since]);
      if (rows[0]!.n > 0) throw new LaunchResetRefused(rows[0]!.n);
    }
    const tables = await present([...LAUNCH_CLEARED]);
    if (tables.length) await client.query(`truncate ${tables.join(', ')} restart identity`);
    await client.query('insert into launch_reset_runs (id, done_by, cleared) values (1, $1, $2)', [opts.by ?? null, JSON.stringify(cleared)]);
    await client.query('commit');
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { cleared, kept: await countsOf(LAUNCH_KEPT), done: true, already: null };
}
