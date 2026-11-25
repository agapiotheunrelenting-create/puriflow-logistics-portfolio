import type { PoolClient } from 'pg';
import type { HistoryEntry } from '@puriflow/shared';
import { pool } from '../db/pool.js';

interface HistoryRow {
  id: string;
  customer_id: string;
  date: string;
  title: string;
  detail: string;
  balance: number | null;
}

function rowToHistory(r: HistoryRow): HistoryEntry {
  return { id: r.id, customerId: r.customer_id, date: r.date, title: r.title, detail: r.detail, balance: r.balance };
}

export async function listHistoryForCustomer(customerId: string): Promise<HistoryEntry[]> {
  const { rows } = await pool.query<HistoryRow>(
    `select id, customer_id, date, title, detail, balance from history_entries where customer_id = $1 order by date desc`,
    [customerId]
  );
  return rows.map(rowToHistory);
}

export async function insertHistoryEntry(
  entry: Omit<HistoryEntry, 'id' | 'date'> & { orderId: string },
  client: PoolClient
): Promise<void> {
  await client.query(
    `insert into history_entries (customer_id, order_id, date, title, detail, balance) values ($1,$2,(now() at time zone 'Africa/Johannesburg')::date,$3,$4,$5)`,
    [entry.customerId, entry.orderId, entry.title, entry.detail, entry.balance]
  );
}
