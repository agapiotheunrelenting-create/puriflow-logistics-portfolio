import { keepCopy } from './offlineCopy';

/* The version of each job last written on this phone, so a list refreshed
   every minute does not write every job again every minute: a job is
   written when it is new to the phone or the office changed it. */
const saved = new Map<string, string>();

interface ListRow {
  order: { id: string; status: string };
  customer: unknown;
}

/**
 * Every open job on a list the driver has just loaded, kept on the phone
 * so a driver who loaded the round at the depot can open, count and have
 * signed any stop on it in a basement with no signal.
 *
 * Kept from the list itself: each row carries the job and its customer —
 * everything the job, delivery and signing screens read — so every job
 * is there the moment the list is, with no download per job. (Fetching
 * each job's detail one by one took as long as the list was long: a
 * driver who lost signal a few seconds after the round loaded could not
 * open the stops the phone had not reached yet.) Opening a job with
 * signal replaces its copy with the server's full answer.
 */
export async function keepJobsForOffline(rows: ListRow[]): Promise<void> {
  for (const row of rows) {
    const { order } = row;
    if (order.status === 'completed' || order.status === 'cancelled' || !row.customer) continue;
    const version = JSON.stringify(row);
    if (saved.get(order.id) === version) continue;
    await keepCopy(`order:${order.id}`, { order: row.order, customer: row.customer, delivery: null });
    saved.set(order.id, version);
  }
}
