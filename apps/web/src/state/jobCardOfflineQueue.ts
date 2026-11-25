import { del, entries, get, set } from 'idb-keyval';
import { create } from 'zustand';
import type { Customer, DriverCustomer, JobCard, JobCardMaterial, Order } from '@puriflow/shared';
import {
  checkInJobCard as apiCheckIn,
  checkOutJobCard as apiCheckOut,
  closeJobCard as apiClose,
  getJobCard as apiGetJobCard,
  getOrderDetail as apiGetOrderDetail,
  patchJobCard as apiPatch,
  type CloseJobCardPayload,
  type JobCardPatch
} from '../api/endpoints';
import type { EmailTarget } from '../api/endpoints';
import { ApiError } from '../api/client';
import { isHeld, isMine, mustWait, notThisLogin, onThePhone, signedIn, tellOffice, viewingNow, type KeptBy } from './keptFor';

const PENDING_PREFIX = 'pf-jobcard-pending:';
const CACHE_PREFIX = 'pf-jobcard-cache:';
const ORDER_CACHE_PREFIX = 'pf-jobcard-order-cache:';

interface PendingJobCardSync {
  checkIn?: { clientTimestamp: string };
  checkOut?: { clientTimestamp: string };
  /** Latest edit wins — repeated "Save progress" taps while offline replace this, not stack. */
  patch?: JobCardPatch;
  close?: CloseJobCardPayload;
  /** The server answered and said no. Kept and shown; never retried on its own. */
  refused?: { status: number; message: string; at: string };
  /** G1: whose work it is. Sent only under that login; held under anyone else's. */
  by?: KeptBy;
  /** Kept before `by`: the logins it was refused under as not theirs. */
  notFor?: string[];
  /** The office was told this phone holds it for someone else. */
  toldAt?: string;
  /** Whose it is, as the office said (kept before `by`). */
  keptFor?: string | null;
}
export interface PendingJobCard {
  orderId: string;
  refused?: PendingJobCardSync['refused'];
  by?: KeptBy;
  /** Whose it is, by name: the person kept with it, or as the office said. */
  keptFor?: string | null;
  /** Kept here for someone other than the person signed in. */
  held: boolean;
}

function isNetworkFailure(err: unknown): boolean {
  // A real validation/permission response from the server must surface to the technician, not
  // be queued — only "couldn't reach the server at all" (a thrown non-ApiError, or a 5xx) goes
  // into the retry queue. Mirrors the same rule the driver's offline completion queue uses.
  if (err instanceof ApiError) return err.status >= 500 || err.status === 0;
  return true;
}

async function getPending(orderId: string): Promise<PendingJobCardSync | undefined> {
  return get(`${PENDING_PREFIX}${orderId}`);
}

async function setPending(orderId: string, pending: PendingJobCardSync): Promise<void> {
  const hasAny = pending.checkIn || pending.checkOut || pending.patch || pending.close;
  /* A refusal with nothing left to send is nothing to keep. */
  if (!hasAny) {
    await del(`${PENDING_PREFIX}${orderId}`);
  } else {
    await set(`${PENDING_PREFIX}${orderId}`, pending);
  }
}

/** G1: the person signed in when the work was kept (an entry already kept keeps its person). */
function withBy(p: PendingJobCardSync): PendingJobCardSync {
  if (p.by) return p;
  const me = onThePhone();
  return me ? { ...p, by: { id: me.id, name: me.name } } : p;
}

const stepsOf = (p: PendingJobCardSync) => [
  ...(p.checkIn ? ['checked-in' as const] : []), ...(p.patch ? ['saved' as const] : []),
  ...(p.checkOut ? ['checked-out' as const] : []), ...(p.close ? ['completed' as const] : [])
];

async function cacheJobCard(orderId: string, jobCard: JobCard): Promise<void> {
  await set(`${CACHE_PREFIX}${orderId}`, jobCard);
}

async function getCachedJobCard(orderId: string): Promise<JobCard | undefined> {
  return get(`${CACHE_PREFIX}${orderId}`);
}

/** What the technician should see right now: the last-known server state with any not-yet-synced
 * local actions layered on top. Numbers here (total hours especially) are provisional until sync
 * — recomputed from the client-captured timestamps, then overwritten by the server's own figure. */
export function applyPendingOverlay(base: JobCard, pending: PendingJobCardSync | undefined): JobCard {
  if (!pending) return base;
  let jc = base;
  if (pending.checkIn) {
    jc = { ...jc, checkInAt: pending.checkIn.clientTimestamp, status: jc.status === 'open' ? 'in_progress' : jc.status };
  }
  if (pending.patch) {
    jc = {
      ...jc,
      jobNotes: pending.patch.jobNotes ?? jc.jobNotes,
      materials: (pending.patch.materials as JobCardMaterial[] | undefined) ?? jc.materials,
      partsDone: pending.patch.partsDone ?? jc.partsDone ?? [],
      ...(pending.patch.dispenserAnswers ? { dispenserAnswers: pending.patch.dispenserAnswers } : {}),
      /* V10.1 CO-1: a call-out's record kept on the phone shows as typed until it is sent. */
      ...(pending.patch.calloutRecord ? { calloutRecord: pending.patch.calloutRecord } : {}),
      vehicleRegistration: pending.patch.vehicleRegistration !== undefined ? pending.patch.vehicleRegistration : jc.vehicleRegistration
    };
  }
  if (pending.checkOut) {
    const totalHours = jc.checkInAt
      ? Math.round(((new Date(pending.checkOut.clientTimestamp).getTime() - new Date(jc.checkInAt).getTime()) / 3600000) * 100) / 100
      : jc.totalHours;
    jc = { ...jc, checkOutAt: pending.checkOut.clientTimestamp, totalHours };
  }
  if (pending.close) {
    jc = {
      ...jc,
      status: 'closed',
      signeeName: pending.close.signeeName,
      customerSignature: pending.close.customerSignature,
      technicianSignature: pending.close.technicianSignature
    };
  }
  return jc;
}

interface PendingJobCardsStore {
  pendingOrderIds: string[];
  pending: PendingJobCard[];
  refresh: () => Promise<void>;
}

export const usePendingJobCards = create<PendingJobCardsStore>((set_) => ({
  pendingOrderIds: [],
  pending: [],
  refresh: async () => {
    const all = await entries();
    const pending = all
      .filter(([k]) => String(k).startsWith(PENDING_PREFIX))
      .map(([k, v]) => {
        const p = v as PendingJobCardSync | undefined;
        return { orderId: String(k).slice(PENDING_PREFIX.length), refused: p?.refused, by: p?.by, keptFor: p?.by?.name ?? p?.keptFor ?? null,
          held: isHeld(p?.by, p?.notFor, onThePhone()) };
      });
    set_({ pending, pendingOrderIds: pending.map((p) => p.orderId) });
  }
}));

/**
 * Loads a job card for display: tries the network first (also refreshing the cache used for
 * offline fallback), and if that fails, falls back to the last-known copy plus anything queued
 * locally. A job card can only ever be *created* online (its number comes from a server
 * sequence) — this is for reopening one that was already created before signal dropped.
 */
export async function loadJobCard(orderId: string): Promise<{ jobCard: JobCard; offline: boolean; confirmed: JobCard }> {
  /* CO-5 (§C3): `confirmed` is the server's own copy (the last it acknowledged), without what still waits on the phone. */
  try {
    const r = await apiGetJobCard(orderId);
    await cacheJobCard(orderId, r.jobCard);
    const pending = await getPending(orderId);
    return { jobCard: applyPendingOverlay(r.jobCard, pending), offline: false, confirmed: r.jobCard };
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    const cached = await getCachedJobCard(orderId);
    if (!cached) throw err;
    const pending = await getPending(orderId);
    return { jobCard: applyPendingOverlay(cached, pending), offline: true, confirmed: cached };
  }
}

/** Same online-first-then-fallback pattern as loadJobCard, for the order + customer details the
 * job card screens need alongside it — so reopening a job card while offline (e.g. after a
 * remount) doesn't lose the customer's name and address along with everything else. */
export async function loadOrderDetail(orderId: string): Promise<{ order: Order; customer: Customer | DriverCustomer; emailTo?: EmailTarget; offline: boolean }> {
  try {
    const r = await apiGetOrderDetail(orderId);
    await set(`${ORDER_CACHE_PREFIX}${orderId}`, { order: r.order, customer: r.customer, emailTo: r.emailTo });
    return { order: r.order, customer: r.customer, emailTo: r.emailTo, offline: false };
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    const cached = await get<{ order: Order; customer: Customer | DriverCustomer; emailTo?: EmailTarget }>(`${ORDER_CACHE_PREFIX}${orderId}`);
    if (cached) return { ...cached, offline: true };
    /* v105: or the copy kept from the job list (state/jobPrefetch.ts). */
    /* Loaded here, not at the top: only a phone with no signal needs it. */
    const { readCopy } = await import('./offlineCopy');
    const fromList = await readCopy<{ order: Order; customer: DriverCustomer | null }>(`order:${orderId}`);
    if (!fromList?.data.customer) throw err;
    return { order: fromList.data.order, customer: fromList.data.customer, offline: true };
  }
}

/**
 * v105: a technician's own open jobs, made ready on the phone while there is
 * signal (TechnicianOrdersScreen) — the job card and the order — so a site
 * with no signal still opens the card, checks in, ticks and saves. Once per
 * job per session; a job already made ready is not asked for again.
 */
const readied = new Set<string>();
export async function keepJobCardsForOffline(orderIds: string[]): Promise<void> {
  for (const id of orderIds) {
    if (readied.has(id)) continue;
    readied.add(id);
    try {
      await loadOrderDetail(id);
      await loadJobCard(id);
    } catch {
      readied.delete(id); /* not mine after all, or no signal: the next list tries again */
    }
  }
}

/* CO-5 Stage C round 3: every change to a card's waiting entry is read and written under the card's own lock, so a save on
   the screen and the queue sending never write over each other (two separate reads and writes could lose an answer). */
const cardLocks = new Map<string, Promise<unknown>>();
function underLock<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
  const run = (cardLocks.get(orderId) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => undefined);
  cardLocks.set(orderId, tail);
  void tail.then(() => { if (cardLocks.get(orderId) === tail) cardLocks.delete(orderId); });
  return run;
}
/** The entry as it is now, changed by `fn` and kept (or removed, when nothing is left to send), under the card's lock. */
function changePending(orderId: string, fn: (cur: PendingJobCardSync | undefined) => PendingJobCardSync | undefined): Promise<PendingJobCardSync | undefined> {
  return underLock(orderId, async () => {
    const next = fn(await getPending(orderId));
    if (next) await setPending(orderId, next);
    else await del(`${PENDING_PREFIX}${orderId}`);
    return next;
  });
}

type StepKey = 'checkIn' | 'checkOut' | 'patch' | 'close';
/** How long a joined step's screen waits for the send before saying it is kept on the phone. */
export const JOIN_WAIT_MS = 35_000;
/** Kept on the phone with no signal: the step added to whatever already waits (a patch merged into the one waiting). */
const addStep = (cur: PendingJobCardSync | undefined, key: StepKey, value: unknown): PendingJobCardSync => {
  const step = key === 'patch' ? { patch: { ...cur?.patch, ...(value as JobCardPatch) } } : { [key]: value };
  /* A legacy entry (kept before G1, no person on it) keeps no person: it is not claimed by whoever is signed in now. */
  return cur ? { ...cur, ...step } : withBy({ ...step });
};

/**
 * CO-5 Stage C (N1, round 3): while this login's own earlier work for the card waits on the phone, a step joins it and the
 * card is sent in order — check in, saves, check out, close — never ahead of it, never overwritten by it later. Earlier
 * work the server refused waits for Try again or Drop it on the home screen: a check-out or a close is not sent over it
 * (a save is — it takes out of the refused entry what it sent). Null when nothing of this login's waits: sent directly.
 */
async function joinWaiting(orderId: string, key: StepKey, value: unknown): Promise<{ jobCard: JobCard; queued: boolean } | null> {
  const cur = await getPending(orderId);
  if (!cur || !isMine(cur.by, cur.notFor, signedIn())) return null;
  if (cur.refused) {
    if (key === 'patch') return null;
    throw new ApiError(409, 'Earlier work on this job card was not accepted. Open it on the home screen: Try again or Drop it first.', 'waiting_refused');
  }
  const base = await getCachedJobCard(orderId);
  if (!base) return null;
  await changePending(orderId, (c) => addStep(c, key, value));
  await usePendingJobCards.getState().refresh();
  /* Round 5: the step is kept already; the screen waits for the send a while (35 s), never for ever — after that it reads
     "on this phone" and the queue goes on sending in the background. */
  await Promise.race([flushJobCardQueue(orderId, { join: true }), new Promise<void>((done) => setTimeout(done, JOIN_WAIT_MS))]);
  const left = await getPending(orderId);
  /* Round 3 (4): the server refused what was just joined: said as a refusal, as an online save's would be (it is kept,
     marked, for Try again or Drop it). */
  if (left?.refused && left[key] !== undefined) throw new ApiError(left.refused.status || 409, left.refused.message, 'waiting_refused');
  const card = (await getCachedJobCard(orderId)) ?? base;
  return { jobCard: applyPendingOverlay(card, left), queued: left?.[key] !== undefined };
}

/** No signal: the step kept on the phone (to the last known copy), sent when there is. */
async function keepOffline(orderId: string, key: StepKey, value: unknown, err: unknown): Promise<{ jobCard: JobCard; queued: boolean }> {
  if (!isNetworkFailure(err) || viewingNow()) throw err;
  const base = await getCachedJobCard(orderId);
  if (!base) throw err;
  const pending = await changePending(orderId, (c) => addStep(c, key, value));
  await usePendingJobCards.getState().refresh();
  return { jobCard: applyPendingOverlay(base, pending), queued: true };
}

export async function queueCheckIn(orderId: string): Promise<{ jobCard: JobCard; queued: boolean }> {
  const clientTimestamp = new Date().toISOString();
  const joined = await joinWaiting(orderId, 'checkIn', { clientTimestamp });
  if (joined) return joined;
  try {
    const r = await apiCheckIn(orderId, clientTimestamp);
    await cacheJobCard(orderId, r.jobCard);
    return { jobCard: r.jobCard, queued: false };
  } catch (err) {
    return keepOffline(orderId, 'checkIn', { clientTimestamp }, err);
  }
}

export async function queueCheckOut(orderId: string): Promise<{ jobCard: JobCard; queued: boolean }> {
  const clientTimestamp = new Date().toISOString();
  const joined = await joinWaiting(orderId, 'checkOut', { clientTimestamp });
  if (joined) return joined;
  try {
    const r = await apiCheckOut(orderId, clientTimestamp);
    await cacheJobCard(orderId, r.jobCard);
    return { jobCard: r.jobCard, queued: false };
  } catch (err) {
    return keepOffline(orderId, 'checkOut', { clientTimestamp }, err);
  }
}

export async function queuePatch(orderId: string, patch: JobCardPatch): Promise<{ jobCard: JobCard; queued: boolean }> {
  const joined = await joinWaiting(orderId, 'patch', patch);
  if (joined) return joined;
  try {
    const r = await apiPatch(orderId, patch);
    await cacheJobCard(orderId, r.jobCard);
    /* N1: a patch still kept here (refused, waiting for the technician) no longer carries what this save just sent — a retry
       would put the older answers back over it. */
    const me = signedIn();
    let stripped = false;
    await changePending(orderId, (c) => {
      /* Round 4 (A): only an entry the server refused — one still waiting is newer than this save and goes after it. */
      if (!c?.patch || !c.refused || !isMine(c.by, c.notFor, me)) return c;
      stripped = true;
      const rest = Object.fromEntries(Object.entries(c.patch).filter(([k]) => !(k in patch))) as JobCardPatch;
      return { ...c, patch: Object.keys(rest).length ? rest : undefined };
    });
    if (stripped) await usePendingJobCards.getState().refresh();
    return { jobCard: r.jobCard, queued: false };
  } catch (err) {
    return keepOffline(orderId, 'patch', patch, err);
  }
}

export async function queueClose(orderId: string, payload: CloseJobCardPayload): Promise<{ jobCard: JobCard; queued: boolean }> {
  const joined = await joinWaiting(orderId, 'close', payload);
  if (joined) return joined;
  try {
    const r = await apiClose(orderId, payload);
    await cacheJobCard(orderId, r.jobCard);
    return { jobCard: r.jobCard, queued: false };
  } catch (err) {
    return keepOffline(orderId, 'close', payload, err);
  }
}

/**
 * Replays queued actions in the order a job card actually progresses — check in, save
 * progress, check out, close — so e.g. a close never reaches the server ahead of the check-in
 * it depends on. Every step is naturally idempotent server-side, so re-running a step that
 * partially landed before a previous flush was interrupted is always safe.
 */
export function flushJobCardQueue(only?: string, opts: { join?: boolean } = {}): Promise<void> {
  /* One at a time, as the delivery queue (offlineQueue.ts). A step that joined a card's waiting work while a run is going
     asks for one more run (it may have joined after the run passed its card); the timer, the signal coming back and the
     app coming to the front never do (round 5: on a network that never answers they would keep a run going for ever), and
     a run goes again at most three times. A step joining sends that card only (round 3). */
  if (flushingCards) { if (opts.join) flushAgain = true; return flushingCards; }
  flushingCards = (async () => {
    let one = only;
    try {
      let rounds = 0;
      do { flushAgain = false; await flushCards(one); one = undefined; rounds += 1; } while (flushAgain && rounds < 4);
    } finally {
      /* Round 4 (D): cleared the moment the run ends, so a step joining after it starts a run of its own. */
      flushingCards = null; flushAgain = false;
    }
  })();
  return flushingCards;
}
let flushingCards: Promise<void> | null = null;
let flushAgain = false;

async function flushCards(only?: string): Promise<void> {
  const all = await entries();
  const orderIds = all.filter(([k]) => String(k).startsWith(PENDING_PREFIX)).map(([k]) => String(k).slice(PENDING_PREFIX.length))
    .filter((id) => !only || id === only);

  const me = signedIn();
  const held: string[] = [];
  for (const orderId of orderIds) {
    let pending = await getPending(orderId);
    if (!pending) continue;
    /* Refused by the server last time: waits for the technician or the office. */
    if (pending.refused) continue;
    /* G1: someone else's work, kept on this phone: never sent under this login. */
    if (!isMine(pending.by, pending.notFor, me)) {
      if (isHeld(pending.by, pending.notFor, me) && !pending.toldAt) held.push(orderId);
      continue;
    }
    /* Each step cleared from the entry as it now stands, under the card's lock (round 3) — never from the copy read before
       the request, which would wipe answers kept while it was in flight; a patch is cleared only if it is the one sent. */
    const clear = async (key: StepKey) => (pending = (await changePending(orderId, (c) => c && { ...c, [key]: undefined })) ?? {});
    try {
      if (pending.checkIn) {
        const r = await apiCheckIn(orderId, pending.checkIn.clientTimestamp);
        await cacheJobCard(orderId, r.jobCard);
        await clear('checkIn');
      }
      /* N2: a newer save kept while one was being sent goes too, before the check-out and the close (a few rounds; one
         still newer waits for the next run, and so do the check-out and the close). */
      for (let round = 0; pending.patch && round < 5; round += 1) {
        const sentPatch: JobCardPatch = pending.patch;
        const r = await apiPatch(orderId, sentPatch);
        await cacheJobCard(orderId, r.jobCard);
        /* Gone meanwhile (dropped on purpose): it stays gone. */
        pending = (await changePending(orderId, (c) => c && { ...c, patch: JSON.stringify(c.patch ?? null) === JSON.stringify(sentPatch) ? undefined : c.patch })) ?? {};
      }
      if (pending.patch) continue;
      if (pending.checkOut) {
        const r = await apiCheckOut(orderId, pending.checkOut.clientTimestamp);
        await cacheJobCard(orderId, r.jobCard);
        await clear('checkOut');
      }
      if (pending.patch) continue;
      if (pending.close) {
        const r = await apiClose(orderId, pending.close);
        await cacheJobCard(orderId, r.jobCard);
        await clear('close');
      }
    } catch (err) {
      /* The sign-in lapsed, outside hours, and the like: it waits, never marked refused. */
      if (mustWait(err)) break;
      /* Kept before G1 and not this login's: held for its own person. */
      if (notThisLogin(err, pending.by) && me) {
        pending = (await changePending(orderId, (c) => c && { ...c, notFor: [...(c.notFor ?? []), me.id] })) ?? pending;
        if (!pending.toldAt) held.push(orderId);
        continue;
      }
      if (!isNetworkFailure(err)) {
        // A genuine refusal on a queued step (the card was locked, the job withdrawn by the
        // office, the sign-in lapsed). The queued work — a signed close included — is NOT
        // thrown away: it used to be, silently. It is marked refused, shown on the home
        // screen, and waits for the technician to retry or the office to say what to do.
        const e = err as ApiError;
        await changePending(orderId, (c) => c && { ...c, refused: { status: e.status ?? 0, message: e.message, at: new Date().toISOString() } });
        continue;
      }
      // Still offline / server unreachable — stop here, keep this and the rest queued, try again next sync.
      break;
    }
  }
  if (held.length) {
    const items = [];
    for (const orderId of held) {
      const p = await getPending(orderId);
      if (p) items.push({ orderId, keptForId: p.by?.id ?? null, what: 'job-card' as const, steps: stepsOf(p), queuedAt: null });
    }
    /* Ticks alone are not news for the office (no word follows them when they are sent). */
    const told = await tellOffice(items.filter((x) => x.steps.some((s) => s !== 'saved')));
    for (const [orderId, keptFor] of told) {
      await changePending(orderId, (p) => p && { ...p, toldAt: new Date().toISOString(), ...(keptFor && !p.by ? { keptFor } : {}) });
    }
  }
  await usePendingJobCards.getState().refresh();
}

/** The technician asks for another go — after signing in again, or once the office has sorted it out. */
export async function retryRefusedJobCard(orderId: string): Promise<{ sent: boolean; message?: string }> {
  const pending = await changePending(orderId, (p) => p && { ...p, refused: undefined });
  if (!pending) return { sent: false, message: 'Nothing is waiting for this job card.' };
  /* Round 6 (L2): the same time limit as a joined step. */
  await Promise.race([flushJobCardQueue(orderId, { join: true }), new Promise<void>((done) => setTimeout(done, JOIN_WAIT_MS))]);
  const after = await getPending(orderId);
  if (!after) return { sent: true };
  return { sent: false, message: after.refused?.message ?? 'No connection yet — it will be sent when there is one.' };
}

/** Dropped on purpose, by the technician, once the office has the record another way. Never automatic. */
export async function discardRefusedJobCard(orderId: string): Promise<void> {
  await changePending(orderId, () => undefined);
  await usePendingJobCards.getState().refresh();
}

/* As the delivery queue: the "online" event, the app back to the front,
   and a timer while anything waits. */
export function startJobCardOfflineSyncListener(everyMs = 30_000): () => void {
  const handler = () => void flushJobCardQueue();
  const onVisible = () => {
    if (document.visibilityState === 'visible') handler();
  };
  window.addEventListener('online', handler);
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(handler, everyMs);
  void flushJobCardQueue();
  return () => {
    window.removeEventListener('online', handler);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(timer);
  };
}
