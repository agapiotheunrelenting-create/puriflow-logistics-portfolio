import type { PoolClient } from 'pg';
import type { Customer, DriverCustomer, WaterType } from '@puriflow/shared';
import { pool } from '../db/pool.js';

interface CustomerRow {
  id: string;
  name: string;
  address: string;
  area: string;
  place?: string | null;
  water_type: WaterType;
  monthly_quota: string;
  phone: string | null;
  email: string | null;
  delivery_notes: string;
  bottle_balance: number;
  active: boolean;
}

function rowToCustomer(r: CustomerRow): Customer {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    area: r.area,
    place: r.place ?? null,
    waterType: r.water_type,
    monthlyQuota: Number(r.monthly_quota),
    phone: r.phone,
    email: r.email,
    deliveryNotes: r.delivery_notes,
    bottleBalance: r.bottle_balance,
    active: r.active
  };
}

export function toDriverProjection(c: Customer): DriverCustomer {
  const { phone, email, ...rest } = c;
  void phone;
  void email;
  return rest;
}

const SELECT = `select id, name, address, area, place, water_type, monthly_quota, phone, email, delivery_notes, bottle_balance, active from customers`;

export async function listCustomers(): Promise<Customer[]> {
  const { rows } = await pool.query<CustomerRow>(`${SELECT} order by area, name`);
  return rows.map(rowToCustomer);
}

/**
 * Several customers in one query.
 *
 * The run sheet reads a customer for every order on it. Done one at a
 * time that is thirty-one round trips to show thirty jobs, on a tablet
 * over mobile data, which is the difference between a run sheet that
 * appears and one a driver waits for at the depot gate.
 *
 * Returns a Map so the caller keeps the order it already has, and
 * quietly omits an id that no longer resolves rather than throwing —
 * a missing customer is a job that shows without a name, not a run
 * sheet that fails to load.
 */
export async function getCustomersByIds(
  ids: string[],
  client?: PoolClient
): Promise<Map<string, Customer>> {
  const out = new Map<string, Customer>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return out;
  const runner = client ?? pool;
  const { rows } = await runner.query<CustomerRow>(`${SELECT} where id = any($1::uuid[])`, [unique]);
  for (const row of rows) out.set(row.id, rowToCustomer(row));
  return out;
}

export async function getCustomer(id: string, client?: PoolClient): Promise<Customer | null> {
  const runner = client ?? pool;
  const { rows } = await runner.query<CustomerRow>(`${SELECT} where id = $1`, [id]);
  return rows[0] ? rowToCustomer(rows[0]) : null;
}

export async function lockCustomerForUpdate(id: string, client: PoolClient): Promise<Customer | null> {
  const { rows } = await client.query<CustomerRow>(`${SELECT} where id = $1 for update`, [id]);
  return rows[0] ? rowToCustomer(rows[0]) : null;
}

export async function updateCustomerBalance(id: string, newBalance: number, client: PoolClient): Promise<void> {
  await client.query(`update customers set bottle_balance = $2 where id = $1`, [id, newBalance]);
}

export interface CustomerPatch {
  name?: string;
  address?: string;
  area?: string;
  phone?: string | null;
  email?: string | null;
  monthlyQuota?: number;
  waterType?: WaterType;
  deliveryNotes?: string;
}

export async function patchCustomer(id: string, patch: CustomerPatch): Promise<Customer | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  const map: Record<string, unknown> = {
    name: patch.name,
    address: patch.address,
    area: patch.area,
    phone: patch.phone,
    email: patch.email,
    monthly_quota: patch.monthlyQuota,
    water_type: patch.waterType,
    delivery_notes: patch.deliveryNotes
  };
  for (const [col, val] of Object.entries(map)) {
    if (val !== undefined) {
      fields.push(`${col} = $${i++}`);
      values.push(val);
    }
  }
  if (fields.length === 0) return getCustomer(id);
  values.push(id);
  const { rows } = await pool.query<CustomerRow>(
    `update customers set ${fields.join(', ')} where id = $${i} returning id, name, address, area, water_type, monthly_quota, phone, email, delivery_notes, bottle_balance, active`,
    values
  );
  return rows[0] ? rowToCustomer(rows[0]) : null;
}
