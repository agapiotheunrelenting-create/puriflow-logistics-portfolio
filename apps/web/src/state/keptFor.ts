import { ApiError } from '../api/client';
import { reportKeptOnPhone, type KeptItem } from '../api/endpoints';
import { useAuthStore } from './authStore';

/**
 * G1 (the owner's quality reset, 16 November; PF-2611-00155). The phone keeps what it could not send for the person who
 * did it. It is sent only under that person's login: under anyone else's the server refuses it as not theirs (or, on a
 * job nobody was assigned, takes it as theirs). So under another login it is held, shown to whoever is signed in, and the
 * office is told once.
 */
export interface KeptBy { id: string; name: string }

export function signedIn(): (KeptBy & { role: string }) | null {
  const { driver, viewing, vehicleVerified } = useAuthStore.getState();
  if (!driver || viewing) return null;
  /* A driver's round needs the van verified first (the server refuses a delivery before it): until then nothing is sent,
     rather than the driver's own signed delivery being refused for good on the way in. */
  if (driver.role === 'driver' && !vehicleVerified) return null;
  return { id: driver.id, name: driver.name, role: driver.role };
}

/** The person signed in on the phone, van or not (for saying whose work is whose; sending waits on signedIn()). */
export function onThePhone(): KeptBy | null {
  const { driver, viewing } = useAuthStore.getState();
  return driver && !viewing ? { id: driver.id, name: driver.name } : null;
}

/** Management's read-only view of a worker: nothing is kept on the phone to be sent later under the worker's login. */
export const viewingNow = (): boolean => !!useAuthStore.getState().viewing;

/** Whose turn it is. Kept before this rule (no `by`): tried once under each login, held after one says it is not theirs. */
export function isMine(by: KeptBy | undefined, notFor: string[] | undefined, me: KeptBy | null): boolean {
  if (!me) return false;
  if (by) return by.id === me.id;
  return !(notFor ?? []).includes(me.id);
}

/** Held on this phone for someone else (only once it is known not to be the signed-in person's). */
export function isHeld(by: KeptBy | undefined, notFor: string[] | undefined, me: KeptBy | null): boolean {
  if (!me) return false;
  if (by) return by.id !== me.id;
  return (notFor ?? []).includes(me.id);
}

/** Not a refusal of the work: the sign-in lapsed, the van is not verified yet, it is outside access hours, the phone is
 *  not yet registered again (the device lock), or a view
 *  that only reads. The work waits for the next send and is never marked refused (or, for "couldn't deliver", dropped). */
const WAIT_CODES = new Set(['vehicle_not_verified', 'outside_access_hours', 'view_only', 'device_not_registered']);
export const mustWait = (err: unknown): boolean =>
  err instanceof ApiError && (err.status === 401 || (err.status === 403 && !!err.code && WAIT_CODES.has(err.code)));

/** Kept before this rule and refused by the server as another person's job (or another role's): held for its own
 *  person, not refused. Only the server's coded answer counts; any other 403 is a refusal of the work. */
export const notThisLogin = (err: unknown, by: KeptBy | undefined): boolean =>
  !by && err instanceof ApiError && err.status === 403 && (err.code === 'not_your_job' || err.code === 'wrong_role');

/** Tell the office what this phone holds for someone else. Returns, by order id, whose the office says it is (the order's
 *  own person when the phone did not know). Orders missing from the answer are asked about again on the next send. */
export async function tellOffice(items: KeptItem[]): Promise<Map<string, string | null>> {
  const me = signedIn();
  if (!items.length || !me || !['driver', 'technician', 'coordinator', 'workshop'].includes(me.role)) return new Map();
  try {
    const r = await reportKeptOnPhone(items.slice(0, 20));
    return new Map(r.results.filter((x) => x.told).map((x) => [x.orderId, x.keptFor ?? null]));
  } catch {
    return new Map(); /* no signal: asked again on the next send */
  }
}
