import pg from 'pg';
import 'dotenv/config';

// Managed Postgres providers (Render, Heroku, etc.) terminate SSL with a certificate
// that isn't in Node's default trust store — reject-unauthorized has to be off to connect
// at all. Local/self-hosted Postgres (this sandbox, an Afrihost VPS) has no SSL listener,
// so this only turns on when explicitly told to.
const useSsl = process.env.DATABASE_SSL === 'true';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  /* A connection that never answers is a hung request for ever without
     this; ten seconds is longer than any healthy connect. Both services
     share one small managed database, so the pool stays modest. */
  max: Number(process.env.DB_POOL_MAX ?? 8),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000
});

/* An idle connection failing — the database restarting, a network blip —
   is not a request failing, but the pool reports it as an 'error' event,
   and an event nobody listens for is thrown. Logged instead; the pool
   opens a fresh connection for the next query on its own. */
pool.on('error', (err) => {
  console.error('[db] idle client error', err);
});

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
