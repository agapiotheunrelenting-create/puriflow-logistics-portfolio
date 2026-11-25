import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';

/**
 * ERASE PERMANENTLY, the Driver App's half (Puriflow Ops v137).
 *
 * The owner, 19 October: test accounts survived the launch reset (it keeps
 * customers), and "everything associated to test users must be completely
 * removed". The owner ticks them in Ops; Ops erases its own records and asks
 * here, over the signed link, for this app's copies:
 *
 *   customers   the office's customers named (by their Ops id): their copy
 *               here and every order of theirs, with what hangs off it —
 *               deliveries (photos and signatures), job cards, history, the
 *               intake log, the office's retry queue, second completions —
 *               and the office notices that name them;
 *   references  orders named by the office's reference (the ones Ops had);
 *   drivers     Team logins the owner ticked, switched off first: the login
 *               and its own records — duty, the GPS trail, van counts, day
 *               summaries, fuel slips, km, sessions, passkeys, its
 *               undertaking. A login that delivered or signed a job card
 *               for a customer who stays is refused: that is real work.
 *
 * Kept: everything else. One transaction; asked with mode 'dry' it only
 * counts; with 'list' it names the switched-off logins the owner may tick.
 */
export interface EraseAsk { customers: string[]; references: string[]; drivers: string[] }
export class EraseRefused extends Error {}

const ORDER_CHILDREN: { table: string; col: string }[] = [
  { table: 'delivery_media', col: 'delivery_id in (select id from deliveries where order_id = any($1::uuid[]))' },
  { table: 'delivery_media', col: 'job_card_id in (select id from job_cards where order_id = any($1::uuid[]))' },
  { table: 'deliveries', col: 'order_id = any($1::uuid[])' },
  { table: 'job_cards', col: 'order_id = any($1::uuid[])' },
  { table: 'history_entries', col: 'order_id = any($1::uuid[])' },
  { table: 'ops_fulfillment_attempts', col: 'order_id = any($1::uuid[])' },
  { table: 'integration_orders', col: 'order_id = any($1::uuid[])' },
  { table: 'second_completions', col: 'order_id = any($1::uuid[])' },
  { table: 'order_items', col: 'order_id = any($1::uuid[])' }
];
/* A switched-off login's own records: they go with it. */
const DRIVER_OWN = ['driver_duty', 'driver_positions', 'van_counts', 'day_summaries', 'fuel_entries', 'daily_km',
  'refresh_sessions', 'push_subscriptions', 'login_failures', 'driver_expiry'];
/* Work a login did for a customer: kept with the customer, so a login with any left is refused. */
const DRIVER_WORK = [{ table: 'deliveries', col: 'driver_id' }, { table: 'job_cards', col: 'technician_id' }, { table: 'second_completions', col: 'driver_id' }];

async function present(q: Pick<PoolClient, 'query'>, tables: string[]) {
  const { rows } = await q.query<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = 'public' and table_name = any($1)`, [tables]);
  return new Set(rows.map((r) => r.t));
}

/** The switched-off Team logins, for the owner to tick. */
export async function erasableDrivers() {
  const { rows } = await pool.query<{ id: string; name: string; role: string; login_code: string | null; branch: string | null }>(
    `select id, name, role, login_code, branch from drivers where active = false and erased_at is null order by name`);
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, loginCode: r.login_code, branch: r.branch }));
}

export async function erase(ask: EraseAsk, dryRun: boolean): Promise<{ erased: Record<string, number> }> {
  const client = await pool.connect();
  const erased: Record<string, number> = {};
  const count = (t: string, n: number) => { if (n) erased[t] = (erased[t] ?? 0) + n; };
  try {
    await client.query('begin');
    /* v140: the one transaction allowed to delete a signed delivery (migration 043). */
    await client.query(`select set_config('puriflow.erasing', 'on', true)`);
    const have = await present(client, ['delivery_media', 'deliveries', 'job_cards', 'history_entries', 'ops_fulfillment_attempts',
      'integration_orders', 'second_completions', 'order_items', 'order_intake_exceptions', 'ops_events', ...DRIVER_OWN]);
    const { rows: cust } = await client.query<{ id: string }>('select id from customers where external_id = any($1::text[])', [ask.customers]);
    const cids = cust.map((r) => r.id);
    const { rows: ord } = await client.query<{ id: string; reference: string }>(
      'select id, reference from orders where customer_id = any($1::uuid[]) or reference = any($2::text[])', [cids, ask.references]);
    const oids = ord.map((r) => r.id);
    const refs = [...new Set([...ask.references, ...ord.map((r) => r.reference)])];
    for (const c of ORDER_CHILDREN) {
      if (!have.has(c.table)) continue;
      count(c.table, (await client.query(`delete from ${c.table} where ${c.col}`, [oids])).rowCount ?? 0);
    }
    if (have.has('history_entries')) count('history_entries', (await client.query('delete from history_entries where customer_id = any($1::uuid[])', [cids])).rowCount ?? 0);
    if (have.has('order_intake_exceptions')) count('order_intake_exceptions', (await client.query('delete from order_intake_exceptions where external_reference = any($1::text[])', [refs])).rowCount ?? 0);
    if (have.has('integration_orders')) count('integration_orders', (await client.query('delete from integration_orders where external_reference = any($1::text[])', [refs])).rowCount ?? 0);
    count('orders', (await client.query('delete from orders where id = any($1::uuid[])', [oids])).rowCount ?? 0);
    count('customers', (await client.query('delete from customers where id = any($1::uuid[])', [cids])).rowCount ?? 0);

    /* The logins: switched off, and with no work left for a customer who stays. */
    const { rows: drv } = await client.query<{ id: string; name: string; active: boolean }>(
      'select id, name, active from drivers where id = any($1::uuid[])', [ask.drivers]);
    const on = drv.filter((d) => d.active);
    if (on.length) throw new EraseRefused(`${on.map((d) => d.name).join(', ')} ${on.length === 1 ? 'is' : 'are'} still switched on. Switch ${on.length === 1 ? 'it' : 'them'} off first.`);
    const dids = drv.map((d) => d.id);
    /* v140 (the owner, 19 October: "delete them, keep the deliveries"): a login that did work for customers who stay
       is retired, not refused. Its own records go below, and so does the login: no code, no password, on no list. The
       row stays, so the customers' signed delivery notes and job cards keep the name as signed. */
    const worked = new Set<string>();
    for (const w of DRIVER_WORK) {
      if (!have.has(w.table)) continue;
      const { rows: hit } = await client.query<{ id: string }>(`select distinct ${w.col}::text as id from ${w.table} where ${w.col} = any($1::uuid[])`, [dids]);
      for (const r of hit) worked.add(r.id);
    }
    for (const t of DRIVER_OWN) {
      if (!have.has(t)) continue;
      count(t, (await client.query(`delete from ${t} where driver_id = any($1::uuid[])`, [dids])).rowCount ?? 0);
    }
    /* Their name comes off whatever stays. */
    await client.query('update orders set assigned_driver_id = null where assigned_driver_id = any($1::uuid[])', [dids]);
    await client.query('update orders set not_delivered_by = null where not_delivered_by = any($1::uuid[])', [dids]);
    await client.query('update content_labels set updated_by = null where updated_by = any($1::uuid[])', [dids]);
    await client.query('update drivers set password_set_by = null where password_set_by = any($1::uuid[])', [dids]);
    const gone = dids.filter((id) => !worked.has(id));
    const kept = dids.filter((id) => worked.has(id));
    count('drivers', (await client.query('delete from drivers where id = any($1::uuid[])', [gone])).rowCount ?? 0);
    if (kept.length) {
      /* Retired: what cascades on a delete (passkeys, resets, tutorials, the undertaking, the sealed password) goes by
         hand, then the login itself. */
      for (const t of ['driver_passkeys', 'password_resets', 'training_progress', 'undertakings']) {
        if ((await present(client, [t])).has(t)) count(t, (await client.query(`delete from ${t} where driver_id = any($1::uuid[])`, [kept])).rowCount ?? 0);
      }
      count('logins retired, their deliveries kept', (await client.query(
        /* A code that cannot be typed (a sign-in drops the dash), so the real one is free again; no password matches '!'. */
        `update drivers set erased_at = now(), login_code = 'ERASED-' || upper(left(id::text, 8)), password_hash = '!erased', email = null,
                is_owner = false, active = false
          where id = any($1::uuid[])`, [kept])).rowCount ?? 0);
    }

    /* The office notices that name any of them. */
    /* (Not a retired login's: its notices about real customers' deliveries may not have reached the office yet.) */
    const retired = new Set(kept);
    const names = [...refs, ...ask.customers, ...dids.filter((id) => !retired.has(id)), ...drv.filter((d) => !retired.has(d.id)).map((d) => d.name)]
      .filter((s) => s && s.length >= 4);
    if (have.has('ops_events') && names.length) {
      count('ops_events', (await client.query(
        `delete from ops_events where exists (select 1 from unnest($1::text[]) n where strpos(payload::text, n) > 0)`, [names])).rowCount ?? 0);
    }
    await client.query(dryRun ? 'rollback' : 'commit');
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { erased };
}
