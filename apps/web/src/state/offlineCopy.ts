import { del, entries, get, set } from 'idb-keyval';
import { ApiError } from '../api/client';
import { useAuthStore } from './authStore';

/**
 * What this phone last received from the server — the round, the order
 * lists, the jobs on them — kept so a driver with no signal still sees
 * the day's work and can open a job, count it and have it signed. The
 * completion then waits in the offline queue (offlineQueue.ts) until
 * there is signal.
 *
 * It is never passed off as live: a screen showing a copy says so, with
 * the time it was received ("No signal · as of 08:14"), and the network
 * wins whenever there is one. That is why the service worker still never
 * caches API calls (vite.config.ts): a silent stale round is the thing to
 * avoid; a labelled one in a basement is the thing a driver needs.
 *
 * Per driver, and wiped when the session ends, so another driver signing
 * in on the same phone never sees it. Unsent completions live under their
 * own keys and are never touched here.
 */
const PREFIX = 'pf-copy:';

interface Copy<T> {
  at: string;
  data: T;
}

const keyFor = (key: string) => `${PREFIX}${useAuthStore.getState().driver?.id ?? 'nobody'}:${key}`;

/** No signal, or the server is down — as opposed to the server answering "no". */
export const isNoConnection = (err: unknown) => !(err instanceof ApiError) || err.status === 0 || err.status >= 500;

export interface Loaded<T> {
  data: T;
  /** When the copy shown was received; null when it came from the server just now. */
  asOf: string | null;
}

export async function keepCopy<T>(key: string, data: T): Promise<void> {
  try {
    await set(keyFor(key), { at: new Date().toISOString(), data } satisfies Copy<T>);
  } catch {
    /* A phone out of storage still works online. */
  }
}

export async function readCopy<T>(key: string): Promise<Copy<T> | null> {
  try {
    return ((await get(keyFor(key))) as Copy<T> | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * From the server when there is one, kept for later; from the last copy
 * when there is no connection. A refusal (signed out, not yours, gone) is
 * never answered from a copy.
 */
export async function loadWithCopy<T>(key: string, load: () => Promise<T>): Promise<Loaded<T>> {
  try {
    const data = await load();
    await keepCopy(key, data);
    return { data, asOf: null };
  } catch (err) {
    if (isNoConnection(err)) {
      const copy = await readCopy<T>(key);
      if (copy) return { data: copy.data, asOf: copy.at };
    }
    throw err;
  }
}

/** Every copy, for every driver: at sign-out, and when another driver signs in. */
export async function wipeCopies(): Promise<void> {
  try {
    for (const [k] of await entries()) if (String(k).startsWith(PREFIX)) await del(k);
  } catch {
    /* Nothing stored, or storage unavailable: nothing to wipe. */
  }
}

/* A session that ends takes its copies with it. */
let lastDriver: string | null = useAuthStore.getState().driver?.id ?? null;
useAuthStore.subscribe((s) => {
  const now = s.driver?.id ?? null;
  if (lastDriver && now !== lastDriver) void wipeCopies();
  lastDriver = now;
});

/** "08:14", in South Africa, for "as of". */
export const asOfText = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });
