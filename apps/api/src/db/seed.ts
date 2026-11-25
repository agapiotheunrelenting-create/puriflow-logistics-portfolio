import 'dotenv/config';
import bcrypt from 'bcryptjs';
import {
  SEED_AREAS,
  SEED_CUSTOMERS,
  SEED_DEMO_JOBS,
  SEED_DRIVERS,
  SEED_HISTORY,
  SEED_MANAGEMENT,
  SEED_ORDERS,
  SEED_TECHNICIANS,
  SEED_VEHICLES,
  seedPasswordKey
} from '@puriflow/shared';
import { pool } from './pool.js';

/**
 * Real passwords come from the environment, never from the repository. The values committed in
 * @puriflow/shared are obvious placeholders for local development; on a deployed environment set
 * `SEED_PW_<LOGIN_CODE>` (e.g. SEED_PW_DEMOMG1, SEED_PW_DEMODR3 — see seedPasswordKey) and that wins. Anything committed to git is
 * readable by everyone with repo access forever, which is not where credentials to a system
 * holding customer names, addresses and phone numbers belong.
 *
 * Changing the variable in Render and redeploying is how a password is rotated from Render. It
 * used to be written on EVERY run — so a reset made in Settings → Passwords lasted only until the
 * next restart. See upsertLogin: a login's password is now set here only when the login is new
 * or its Render value has been changed since the seed last saw it.
 */
/**
 * Where a login's password comes from, first found wins:
 *   SEED_PW_DEMODR3    the current code (seedPasswordKey — letters, digits and _ only);
 *   SEED_PW_<code>     the code exactly as written, should a future code carry other characters;
 *   SEED_PW_DR001      the code the login had before — a password set in Render before the
 *                      codes changed carries over rather than falling back to the placeholder.
 */
function passwordSource(loginCode: string, previous: string[] = []): string | null {
  const keys = [seedPasswordKey(loginCode), `SEED_PW_${loginCode}`, ...previous.map(seedPasswordKey)];
  return keys.find((k) => process.env[k]?.trim()) ?? null;
}

type PasswordOutcome = 'created' | 'set from Render' | 'kept';

/**
 * A login, created if it is new, its password set from Render only when that is deliberate.
 *
 *   · a new login gets its Render password (or the placeholder, if Render has none);
 *   · an existing login keeps whatever password it has — including one a manager reset in
 *     Settings → Passwords — unless its SEED_PW_ value in Render has CHANGED since the seed
 *     last saw it. That is the one deliberate way to set a password from Render.
 *
 * To tell a change from the same value again, the seed keeps a bcrypt hash of the Render value
 * it last saw (seed_password_hash) — a one-way hash, like the password; the value itself is never
 * stored. On the first start with that column empty, a password that already matches Render is
 * left alone, and so is one a manager has reset since (password_set_by): until now every restart
 * overwrote resets, so a password that differs from Render with a manager's name on it is a reset
 * made since the last start, and it stands.
 */
async function upsertLogin(l: {
  name: string; employeeNo: string; loginCode: string; role: 'driver' | 'technician' | 'management';
  active: boolean; placeholder: string; previous?: string[]; keepName?: boolean;
}): Promise<PasswordOutcome> {
  const key = passwordSource(l.loginCode, l.previous);
  const fromRender = key ? process.env[key]!.trim() : null;
  const { rows } = await pool.query<{ id: string; password_hash: string; seed_password_hash: string | null; password_set_by: string | null;
    managed_in_app_at: Date | null }>(
    'select id, password_hash, seed_password_hash, password_set_by, managed_in_app_at from drivers where employee_no = $1',
    [l.employeeNo]
  );
  const existing = rows[0];

  if (!existing) {
    const hash = await bcrypt.hash(fromRender ?? l.placeholder, 10);
    try {
      await pool.query(
        `insert into drivers (name, employee_no, login_code, password_hash, role, active, seed_password_hash)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [l.name, l.employeeNo, l.loginCode, hash, l.role, l.active, fromRender ? hash : null]
      );
    } catch (err) {
      /* v99: the code is already a login someone made in Team logins. Theirs
         stands; the coded one is not made, and the start goes on. */
      if ((err as { code?: string }).code === '23505') {
        console.warn(`[seed] ${l.loginCode} is already a login made in the app — the coded one was not added`);
        return 'kept';
      }
      throw err;
    }
    return 'created';
  }

  /* The name and the code follow the list in the code, as they always have
     — unless the login has been edited in the app (Settings → Team logins,
     v99): then the app's name and code stand. */
  if (!existing.managed_in_app_at) {
    await pool.query(
      l.keepName
        ? 'update drivers set login_code = $2 where id = $1'
        : 'update drivers set login_code = $2, name = $3 where id = $1',
      l.keepName ? [existing.id, l.loginCode] : [existing.id, l.loginCode, l.name]
    ).catch((err: { code?: string }) => {
      if (err.code === '23505') {
        console.warn(`[seed] ${l.loginCode} is already a login made in the app — ${l.employeeNo} keeps its code`);
        return;
      }
      throw err;
    });
  }

  /* Nothing in Render for this login: its password is whatever it is. */
  if (!fromRender) return 'kept';
  /* The same Render value as last time: not a change, so not the seed's to set. */
  if (existing.seed_password_hash && (await bcrypt.compare(fromRender, existing.seed_password_hash))) return 'kept';

  let apply = true;
  if (!existing.seed_password_hash) {
    if (await bcrypt.compare(fromRender, existing.password_hash)) apply = false;
    else if (existing.password_set_by) apply = false;
  }
  const hash = await bcrypt.hash(fromRender, 10);
  if (apply) {
    await pool.query(
      `update drivers set password_hash = $2, seed_password_hash = $2, password_changed_at = now(), password_set_by = null,
              password_kept_at = null
        where id = $1`,
      [existing.id, hash]
    );
    return 'set from Render';
  }
  await pool.query('update drivers set seed_password_hash = $2 where id = $1', [existing.id, hash]);
  return 'kept';
}

async function main() {
  console.log('Seeding database...');
  const outcomes = new Map<string, PasswordOutcome>();

  // Areas, vehicles, and every account are all upserted (on conflict do update), so this
  // half is always safe to re-run — e.g. adding a new seed account like the technician role
  // to an already-seeded database just creates that one new row.
  for (const a of SEED_AREAS) {
    await pool.query(
      `insert into areas (name, lat, lng, route_seq) values ($1,$2,$3,$4)
       on conflict (name) do update set lat = excluded.lat, lng = excluded.lng, route_seq = excluded.route_seq`,
      [a.name, a.lat, a.lng, a.routeSeq]
    );
  }

  for (const v of SEED_VEHICLES) {
    await pool.query(
      `insert into vehicles (registration, description, active) values ($1,$2,$3)
       on conflict (registration) do update set description = excluded.description, active = excluded.active`,
      [v.registration, v.description, v.active]
    );
  }

  for (const d of SEED_DRIVERS) {
    outcomes.set(d.loginCode, await upsertLogin({ name: d.name, employeeNo: d.employeeNo, loginCode: d.loginCode,
      role: 'driver', active: d.active, placeholder: d.password, previous: d.previousLoginCodes }));
  }
  outcomes.set(SEED_MANAGEMENT.loginCode, await upsertLogin({ name: SEED_MANAGEMENT.name, employeeNo: 'MGMT-001',
    loginCode: SEED_MANAGEMENT.loginCode, role: 'management', active: true, placeholder: SEED_MANAGEMENT.password,
    keepName: true }));
  for (const t of SEED_TECHNICIANS) {
    outcomes.set(t.loginCode, await upsertLogin({ name: t.name, employeeNo: t.employeeNo, loginCode: t.loginCode,
      role: 'technician', active: t.active, placeholder: t.password, previous: t.previousLoginCodes }));
  }

  // Demo data — sample customers, a September round, sample technician jobs — is for trying the
  // app, not for a live business: on a live system drivers saw made-up jobs beside the office's
  // real ones, and they came back on every restart. SEED_DEMO_DATA=false turns it off and clears
  // whatever of it nobody has touched (see removeDemoData). Left unset, it behaves as before.
  if (process.env.SEED_DEMO_DATA === 'false') {
    await removeDemoData();
  } else {
    await seedDemoData();
  }

  console.log('Seed complete.');
  console.log('Accounts (a password set through SEED_PW_<code> is never printed — deploy logs are readable):');
  const describe = (name: string, loginCode: string, placeholder: string, previous: string[] = []) => {
    const key = passwordSource(loginCode, previous);
    const outcome = outcomes.get(loginCode);
    const what = !key
      ? (outcome === 'created' ? 'placeholder password ' + placeholder + ' — set ' + seedPasswordKey(loginCode) : 'password kept — nothing in ' + seedPasswordKey(loginCode))
      : outcome === 'kept'
        ? 'password kept (' + key + ' unchanged, or reset in Settings → Team logins)'
        : 'password set from ' + key;
    console.log(`  ${name}: ${loginCode} / ${what}`);
  };
  for (const d of SEED_DRIVERS) describe(d.name, d.loginCode, d.password, d.previousLoginCodes);
  describe(SEED_MANAGEMENT.name, SEED_MANAGEMENT.loginCode, SEED_MANAGEMENT.password);
  for (const t of SEED_TECHNICIANS) describe(t.name, t.loginCode, t.password, t.previousLoginCodes);

  await pool.end();
}

/**
 * Removes the demo data, keeping anything that has been used.
 *
 * Only a demo order still pending is removed — one a driver has started, completed or had
 * re-sent is work, not sample data. Only a demo customer with nothing left pointing at it goes.
 * Each removal runs inside a savepoint, so a row any other table still refers to (a delivery,
 * a job card, a history line from real work) makes the database refuse, the savepoint undoes
 * that one removal, and the row stays. A sample customer is recognised by name AND address and
 * only when it has no Ops external id: a customer synced from the office always has one.
 */
async function removeDemoData() {
  const refs = [...SEED_ORDERS.map((o) => o.reference), ...SEED_DEMO_JOBS.map((j) => j.order.reference)];
  const client = await pool.connect();
  let orders = 0;
  let customers = 0;
  let kept = 0;
  try {
    await client.query('begin');
    const { rows: demoOrders } = await client.query<{ id: string }>(
      `select id from orders where reference = any($1::text[]) and status = 'pending'`,
      [refs]
    );
    for (const o of demoOrders) {
      await client.query('savepoint demo');
      try {
        await client.query('delete from orders where id = $1', [o.id]);
        await client.query('release savepoint demo');
        orders++;
      } catch {
        await client.query('rollback to savepoint demo');
        kept++;
      }
    }

    const { rows: demoCustomers } = await client.query<{ id: string }>(
      `select c.id from customers c
        where (c.external_id is null
               and (c.name, c.address) in (select * from unnest($1::text[], $2::text[])))
           or c.external_id = any($3::text[])`,
      [
        SEED_CUSTOMERS.map((c) => c.name),
        SEED_CUSTOMERS.map((c) => c.address),
        SEED_DEMO_JOBS.map((j) => j.customer.externalId)
      ]
    );
    for (const c of demoCustomers) {
      await client.query('savepoint demo');
      try {
        /* The sample history belongs to the sample customer. If real work was recorded against
           this customer, its orders still refer to it and the whole removal is undone. */
        await client.query('delete from history_entries where customer_id = $1', [c.id]);
        await client.query('delete from customers where id = $1', [c.id]);
        await client.query('release savepoint demo');
        customers++;
      } catch {
        await client.query('rollback to savepoint demo');
        kept++;
      }
    }
    await client.query('commit');
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  console.log(
    `Demo data off (SEED_DEMO_DATA=false): removed ${orders} demo orders and ${customers} demo customers` +
      (kept ? `; kept ${kept} that real work refers to.` : '.')
  );
}

async function seedDemoData() {
  // Customers, orders, and history are plain inserts (no natural conflict key to upsert on),
  // so this half only ever runs once against an empty database.
  const { rows: existing } = await pool.query<{ count: string }>('select count(*)::text as count from customers');
  if (Number(existing[0]?.count ?? 0) > 0) {
    console.log('Customers already present — skipping customer/order/history seed data.');
  } else {
    const customerIdMap = new Map<string, string>();
    for (const c of SEED_CUSTOMERS) {
      const { rows } = await pool.query(
        `insert into customers (name, address, area, water_type, monthly_quota, phone, email, delivery_notes, bottle_balance, active)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
        [c.name, c.address, c.area, c.waterType, c.monthlyQuota, c.phone, c.email, c.deliveryNotes, c.bottleBalance, c.active]
      );
      customerIdMap.set(c.id, rows[0].id);
    }

    for (const o of SEED_ORDERS) {
      const customerId = customerIdMap.get(o.customerId);
      if (!customerId) throw new Error(`unknown seed customer ${o.customerId}`);
      const { rows } = await pool.query(
        `insert into orders (reference, customer_id, kind, category, service_type, type_label, source, status, has_bottles, notes, scheduled_month)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [o.reference, customerId, o.kind, o.category, o.serviceType, o.typeLabel, o.source, o.status, o.hasBottles, o.notes, o.scheduledMonth]
      );
      for (const item of o.items) {
        await pool.query(
          `insert into order_items (order_id, product_name, qty_ordered, qty_delivered) values ($1,$2,$3,$4)`,
          [rows[0].id, item.productName, item.qtyOrdered, item.qtyDelivered]
        );
      }
    }

    for (const h of SEED_HISTORY) {
      const customerId = customerIdMap.get(h.customerId);
      if (!customerId) continue;
      await pool.query(
        `insert into history_entries (customer_id, date, title, detail, balance) values ($1,$2,$3,$4,$5)`,
        [customerId, h.date, h.title, h.detail, h.balance]
      );
    }
  }

  // Demo technician jobs: insert-if-absent, keyed on the customer's external_id and the order's
  // reference (both unique). Safe to re-run on every deploy, and safe against a database that
  // already holds live data — an existing row is left exactly as the office last edited it.
  let demoCustomersAdded = 0;
  let demoOrdersAdded = 0;
  for (const job of SEED_DEMO_JOBS) {
    const { rows: existingCustomer } = await pool.query<{ id: string }>(
      'select id from customers where external_id = $1',
      [job.customer.externalId]
    );
    let customerId = existingCustomer[0]?.id;
    if (!customerId) {
      const { rows } = await pool.query<{ id: string }>(
        `insert into customers (name, address, area, water_type, monthly_quota, delivery_notes, bottle_balance, active, external_id)
         values ($1,$2,$3,$4,0,'',0,true,$5) returning id`,
        [job.customer.name, job.customer.address, job.customer.area, job.customer.waterType, job.customer.externalId]
      );
      customerId = rows[0].id;
      demoCustomersAdded++;
    }

    const { rows: insertedOrder } = await pool.query<{ id: string }>(
      `insert into orders (reference, customer_id, kind, category, service_type, type_label, source, status, has_bottles, notes)
       values ($1,$2,'other',$3,$4,$5,$6,'pending',false,$7)
       on conflict (reference) do nothing
       returning id`,
      [
        job.order.reference,
        customerId,
        job.order.category,
        job.order.serviceType,
        job.order.typeLabel,
        job.order.source,
        job.order.notes
      ]
    );
    // No row back means the order already existed — leave its items alone rather than duplicating them.
    if (insertedOrder[0]) {
      demoOrdersAdded++;
      for (const item of job.order.items) {
        await pool.query(`insert into order_items (order_id, product_name, qty_ordered) values ($1,$2,$3)`, [
          insertedOrder[0].id,
          item.productName,
          item.qtyOrdered
        ]);
      }
    }
  }
  console.log(`Demo technician jobs: ${demoCustomersAdded} customers added, ${demoOrdersAdded} jobs added (existing rows untouched).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
