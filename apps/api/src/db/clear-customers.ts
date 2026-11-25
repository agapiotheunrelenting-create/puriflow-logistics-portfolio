/**
 * Clears the customers and their orders and deliveries, and nothing else
 * (v89 — the office, 30 September: "scrap all the customer data on
 * Puriflow Ops and the driver's app so I can start a new test").
 *
 * The Driver App's side of the office's own `npm run clear-customers` in
 * Puriflow Ops (api/src/db/clear-customers.ts); run both, or the two
 * books disagree about who exists.
 *
 * Kept: the logins, vehicles, areas and routes, the content labels, the
 * drivers' duty, positions and van counts, the day summaries, push
 * subscriptions and the office's password-reset notices — none of it is
 * a customer's.
 *
 * Two guards, as there:
 *   · it refuses to run without --yes on the command line;
 *   · on the live service (Render sets RENDER=true) it refuses unless
 *     ALLOW_DESTRUCTIVE=true is set as well.
 *
 * Run from the service's Shell on Render:
 *   ALLOW_DESTRUCTIVE=true npm run db:clear-customers -- --yes
 */
import 'dotenv/config';
import { pool } from './pool.js';

const TABLES = [
  'delivery_media',
  'deliveries',
  'history_entries',
  'job_cards',
  'order_items',
  'ops_fulfillment_attempts',
  'order_intake_exceptions',
  'integration_orders',
  'orders',
  'customers'
];
const LIVE = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

async function counts() {
  const out: Record<string, number> = {};
  for (const t of ['customers', 'orders', 'deliveries', 'job_cards']) {
    const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from ${t}`);
    out[t] = rows[0].n;
  }
  return out;
}

async function main() {
  if (!process.argv.includes('--yes')) {
    console.error(
      'This deletes every customer, order and delivery on the Driver App.\n' +
        'Logins, vehicles, areas and settings are kept.\n\n' +
        'Run it again with --yes if that is what you want.'
    );
    process.exit(1);
  }
  if (LIVE && process.env.ALLOW_DESTRUCTIVE !== 'true') {
    console.error('Refusing to clear the live database.\nSet ALLOW_DESTRUCTIVE=true as well if you really mean it.');
    process.exit(1);
  }
  console.log('before:', await counts());
  const { rows } = await pool.query<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = 'public' and table_name = any($1)`,
    [TABLES]
  );
  const present = TABLES.filter((t) => rows.some((r) => r.t === t));
  await pool.query(`truncate ${present.join(', ')} restart identity cascade`);
  /* Office notices about orders that no longer exist would be sent to an
     office that no longer has them either. */
  await pool.query(`delete from ops_events where delivered_at is null and kind not in ('password-reset', 'van-load', 'van-return', 'day-summary')`);
  console.log('after: ', await counts());
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
