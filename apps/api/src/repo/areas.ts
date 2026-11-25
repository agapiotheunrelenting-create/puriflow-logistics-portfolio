import type { Area } from '@puriflow/shared';
import { pool } from '../db/pool.js';

interface AreaRow {
  name: string;
  lat: string;
  lng: string;
  route_seq: number;
}

function rowToArea(r: AreaRow): Area {
  return { name: r.name, lat: Number(r.lat), lng: Number(r.lng), routeSeq: r.route_seq };
}

export async function listAreas(): Promise<Area[]> {
  const { rows } = await pool.query<AreaRow>('select name, lat, lng, route_seq from areas order by route_seq');
  return rows.map(rowToArea);
}

export async function getDepot(): Promise<{ lat: number; lng: number }> {
  const first = (await listAreas())[0];
  return first ? { lat: first.lat, lng: first.lng } : { lat: -25.995, lng: 27.99 };
}

/**
 * Insert a new area at the position computed by nearest-neighbour (Backend
 * Spec.md §7). Existing areas at or past that position shift down by one so
 * the sequence stays contiguous.
 */
export async function insertAreaAtSeq(area: { name: string; lat: number; lng: number }, seq: number): Promise<void> {
  await pool.query('update areas set route_seq = route_seq + 1 where route_seq >= $1', [seq]);
  await pool.query('insert into areas (name, lat, lng, route_seq) values ($1,$2,$3,$4)', [area.name, area.lat, area.lng, seq]);
}
