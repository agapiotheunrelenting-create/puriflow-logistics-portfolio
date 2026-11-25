import { pool } from '../db/pool.js';

/**
 * How long the van positions are kept.
 *
 * On the move a phone now sends every 5 s (v85), about 700 positions an
 * hour per driver — nearly 6,000 a working day each. Nothing reads them
 * after the fact: the office's map and list take each driver's latest.
 * A driver's movements are personal information (POPIA: keep no longer
 * than needed), and the table would otherwise grow without end.
 *
 * Kept: the last POSITION_RETENTION_DAYS days (default 30, enough to
 * answer "where was the van on Tuesday" for a month), and each driver's
 * latest position whatever its age, so the office still sees where a
 * van was last seen. Run at start and every six hours.
 */
const DAYS = Math.max(1, Number(process.env.POSITION_RETENTION_DAYS ?? 30));
const EVERY_MS = 6 * 60 * 60_000;

export async function prunePositions(days = DAYS): Promise<number> {
  const { rowCount } = await pool.query(
    `delete from driver_positions p
      where p.recorded_at < now() - make_interval(days => $1::int)
        and p.id <> (select l.id from driver_positions l where l.driver_id = p.driver_id order by l.recorded_at desc limit 1)`,
    [days]
  );
  return rowCount ?? 0;
}

export function startPositionsPrune(): void {
  const run = () => prunePositions()
    .then((n) => { if (n) console.log(`[positions] ${n} van position${n === 1 ? '' : 's'} older than ${DAYS} days removed`); })
    .catch((e) => console.warn('[positions] prune failed:', e instanceof Error ? e.message : e));
  void run();
  setInterval(run, EVERY_MS).unref();
}
