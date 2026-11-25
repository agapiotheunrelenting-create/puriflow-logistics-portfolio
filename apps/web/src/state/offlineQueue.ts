import { del, entries, get, set } from 'idb-keyval';
import { create } from 'zustand';
import { completeOrder, reportNotDelivered, type CompletionPayload, type NotDeliveredPayload } from '../api/endpoints';
import { ApiError } from '../api/client';
import { isHeld, isMine, mustWait, notThisLogin, onThePhone, signedIn, tellOffice, viewingNow, type KeptBy } from './keptFor';

const KEY_PREFIX = 'pf-completion:';
/* v96: "couldn't deliver", said with no signal (at a gate, in a basement). */
const ND_PREFIX = 'pf-notdelivered:';

/** What the phone holds for a completion it could not send yet. */
export interface QueuedCompletion {
  payload: CompletionPayload;
  queuedAt: string;
  /** Something to recognise it by on the screen — the queue only knows the order id. */
  label?: string;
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
export interface PendingCompletion {
  orderId: string;
  queuedAt: string;
  label?: string;
  refused?: QueuedCompletion['refused'];
  by?: KeptBy;
  /** Whose it is, by name: the person kept with it, or as the office said. */
  keptFor?: string | null;
  /** Kept here for someone other than the person signed in. */
  held: boolean;
  /** G1: a "couldn't deliver" kept on the phone, shown with the deliveries. */
  kind?: 'not-delivered';
}
/** A "couldn't deliver" kept on the phone (v96), with its person (G1). */
interface QueuedNotDelivered {
  payload: NotDeliveredPayload; queuedAt: string; by?: KeptBy; notFor?: string[]; toldAt?: string; keptFor?: string | null;
  refused?: { status: number; message: string; at: string };
}
const byNow = (): KeptBy | undefined => onThePhone() ?? undefined;

interface PendingStore {
  pendingOrderIds: string[];
  pending: PendingCompletion[];
  refresh: () => Promise<void>;
}

/* Entries written before this shape existed were the bare payload. */
function normalise(v: unknown): QueuedCompletion {
  const o = v as Partial<QueuedCompletion> | undefined;
  if (o && typeof o === 'object' && 'payload' in o && o.payload) return o as QueuedCompletion;
  return { payload: v as CompletionPayload, queuedAt: new Date(0).toISOString() };
}
/* The server understood and refused (4xx). 0 is "no connection" in ApiError. */
const isRefusal = (err: unknown): err is ApiError => err instanceof ApiError && err.status < 500 && err.status !== 0;
const handledElsewhere = (err: unknown): boolean => err instanceof ApiError && err.status === 409 && err.code === 'handled_by';

export const usePendingCompletions = create<PendingStore>((set_) => ({
  pendingOrderIds: [],
  pending: [],
  refresh: async () => {
    const all = await entries();
    const me = onThePhone();
    const pending: PendingCompletion[] = all
      .filter(([k]) => String(k).startsWith(KEY_PREFIX))
      .map(([k, v]) => {
        const q = normalise(v);
        return { orderId: String(k).slice(KEY_PREFIX.length), queuedAt: q.queuedAt, label: q.label, refused: q.refused, by: q.by, keptFor: q.by?.name ?? q.keptFor ?? null,
          held: isHeld(q.by, q.notFor, me) };
      });
    /* G1: a "couldn't deliver" kept on the phone is shown too (it was counted nowhere). Not in pendingOrderIds: those
       mark a stop as delivered and waiting to send. */
    const notDelivered: PendingCompletion[] = all
      .filter(([k]) => String(k).startsWith(ND_PREFIX))
      .map(([k, v]) => {
        const q = v as QueuedNotDelivered;
        return { orderId: String(k).slice(ND_PREFIX.length), queuedAt: q.queuedAt, label: undefined, refused: q.refused, by: q.by,
          keptFor: q.by?.name ?? q.keptFor ?? null, held: isHeld(q.by, q.notFor, me), kind: 'not-delivered' as const };
      });
    set_({ pending: [...pending, ...notDelivered], pendingOrderIds: pending.map((p) => p.orderId) });
  }
}));

/**
 * A driver in an estate basement has no signal. This is the highest-risk
 * part of the whole system (Backend Spec.md §12) — a lost signature is
 * unacceptable, so completion always writes to IndexedDB durably even when
 * the network call is attempted first for the common (online) case.
 */
export async function submitCompletion(
  orderId: string,
  payload: CompletionPayload,
  label?: string
): Promise<{ queued: boolean; delivery?: Awaited<ReturnType<typeof completeOrder>>['delivery'] }> {
  try {
    const result = await completeOrder(orderId, payload);
    return { queued: false, delivery: result.delivery };
  } catch (err) {
    // A 4xx from the server (validation failure) must surface to the driver, not be queued —
    // only network-level failures (offline, timeout) go into the retry queue. Management's view keeps nothing (G1).
    if (isRefusal(err) || viewingNow()) throw err;
    /* Delivered after all: a "couldn't deliver" still waiting to go is
       overtaken by the delivery itself. */
    await del(`${ND_PREFIX}${orderId}`);
    await set(`${KEY_PREFIX}${orderId}`, { payload, queuedAt: new Date().toISOString(), label, by: byNow() } satisfies QueuedCompletion);
    await usePendingCompletions.getState().refresh();
    return { queued: true };
  }
}

/**
 * Sends what was queued, in order. A refusal from the server (the order
 * was cancelled while the phone was out of signal, the sign-in lapsed, a
 * figure the server will not take) does NOT delete the record: it used
 * to, silently, and a signed proof of delivery with its bottle counts
 * vanished with nobody told. The entry is marked refused, shown on the
 * Dashboard, and waits for the driver to retry or the office to say
 * what to do with it. Only a real "no connection" stops the flush.
 */
export function flushOfflineQueue(): Promise<void> {
  /* One at a time: the signal returning fires the "online" event, the app
     coming to the front and the timer together. A flush asked for while
     one runs joins it; anything queued meanwhile goes on the next. */
  if (!flushing) flushing = flushQueue().finally(() => { flushing = null; });
  return flushing;
}
let flushing: Promise<void> | null = null;

/**
 * "Couldn't deliver" (v96): sent now, or kept on the phone and sent when
 * there is signal — the driver has left the gate either way. A refusal
 * (the order was delivered or cancelled meanwhile) is shown, not queued.
 */
export async function submitNotDelivered(orderId: string, payload: NotDeliveredPayload): Promise<{ queued: boolean }> {
  try {
    await reportNotDelivered(orderId, payload);
    await del(`${ND_PREFIX}${orderId}`);
    return { queued: false };
  } catch (err) {
    if (isRefusal(err) || viewingNow()) throw err;
    await set(`${ND_PREFIX}${orderId}`, { payload, queuedAt: new Date().toISOString(), by: byNow() } satisfies QueuedNotDelivered);
    return { queued: true };
  }
}

/** Is a "couldn't deliver" for this order waiting on the phone? */
export async function notDeliveredWaiting(orderId: string): Promise<NotDeliveredPayload | null> {
  const v = (await get(`${ND_PREFIX}${orderId}`)) as { payload?: NotDeliveredPayload } | undefined;
  return v?.payload ?? null;
}

async function flushNotDelivered(held: HeldItem[]): Promise<void> {
  const me = signedIn();
  const all = await entries();
  for (const [key, value] of all) {
    const k = String(key);
    if (!k.startsWith(ND_PREFIX)) continue;
    const orderId = k.slice(ND_PREFIX.length);
    let q = value as QueuedNotDelivered;
    if (q.refused) continue;
    /* G1: someone else's, kept on this phone: never sent (or dropped) under this login. */
    if (!isMine(q.by, q.notFor, me)) {
      if (isHeld(q.by, q.notFor, me) && !q.toldAt) held.push({ key: k, orderId, keptForId: q.by?.id ?? null, steps: ['not-delivered'], queuedAt: q.queuedAt });
      continue;
    }
    try {
      await reportNotDelivered(orderId, q.payload);
      await del(k);
    } catch (err) {
      if (mustWait(err)) break;
      if (notThisLogin(err, q.by) && me) {
        q = { ...q, notFor: [...(q.notFor ?? []), me.id] };
        await set(k, q);
        if (!q.toldAt) held.push({ key: k, orderId, keptForId: null, steps: ['not-delivered'], queuedAt: q.queuedAt });
        continue;
      }
      /* Delivered, cancelled or gone meanwhile: nothing left to say. */
      if (err instanceof ApiError && [404, 409, 410].includes(err.status)) {
        await del(k);
        continue;
      }
      /* Any other refusal is kept and shown (G1: it used to be dropped, a 403 included). */
      if (isRefusal(err)) {
        await set(k, { ...q, refused: { status: err.status, message: err.message, at: new Date().toISOString() } });
        continue;
      }
      break;
    }
  }
}

interface HeldItem { key: string; orderId: string; keptForId: string | null; steps: ('delivered' | 'not-delivered')[]; queuedAt: string | null }
async function tellOfficeHeld(held: HeldItem[]): Promise<void> {
  if (!held.length) return;
  const told = await tellOffice(held.map(({ orderId, keptForId, steps, queuedAt }) => ({ orderId, keptForId, what: 'delivery' as const, steps, queuedAt })));
  for (const h of held) {
    if (!told.has(h.orderId)) continue;
    const v = await get(h.key) as { by?: KeptBy } | undefined;
    const keptFor = told.get(h.orderId);
    if (v) await set(h.key, { ...v, toldAt: new Date().toISOString(), ...(keptFor && !v.by ? { keptFor } : {}) });
  }
}

async function flushQueue(): Promise<void> {
  const me = signedIn();
  const held: HeldItem[] = [];
  await flushNotDelivered(held).catch(() => {});
  const all = await entries();
  for (const [key, value] of all) {
    const k = String(key);
    if (!k.startsWith(KEY_PREFIX)) continue;
    const q = normalise(value);
    if (q.refused) continue;
    const orderId = k.slice(KEY_PREFIX.length);
    /* G1: someone else's delivery, kept on this phone: never sent under this login. */
    if (!isMine(q.by, q.notFor, me)) {
      if (isHeld(q.by, q.notFor, me) && !q.toldAt) held.push({ key: k, orderId, keptForId: q.by?.id ?? null, steps: ['delivered'], queuedAt: q.queuedAt });
      continue;
    }
    try {
      await completeOrder(orderId, q.payload);
      await del(k);
    } catch (err) {
      /* The sign-in lapsed, the van not verified yet, outside hours: it waits, never marked refused. */
      if (mustWait(err)) break;
      /* Kept before G1 and not this login's: held for its own person. */
      if (notThisLogin(err, q.by) && me) {
        const next = { ...q, notFor: [...(q.notFor ?? []), me.id] };
        await set(k, next);
        if (!next.toldAt) held.push({ key: k, orderId, keptForId: null, steps: ['delivered'], queuedAt: q.queuedAt });
        continue;
      }
      /* v132: another driver signed for it first; the server kept this one for the office. */
      if (handledElsewhere(err)) {
        await del(k);
        continue;
      }
      if (isRefusal(err)) {
        await set(k, { ...q, refused: { status: err.status, message: err.message, at: new Date().toISOString() } });
        continue;
      }
      // Still offline / server unreachable — stop here, keep the rest queued, try again next sync.
      break;
    }
  }
  await tellOfficeHeld(held).catch(() => {});
  await usePendingCompletions.getState().refresh();
}

/** The driver asks for another go — after signing in again, or when the office has sorted it out. */
export async function retryRefusedCompletion(orderId: string): Promise<{ sent: boolean; message?: string }> {
  const k = `${KEY_PREFIX}${orderId}`;
  const stored = await get(k);
  if (!stored) return { sent: false, message: 'Nothing is waiting for this order.' };
  const q = normalise(stored);
  try {
    await completeOrder(orderId, q.payload);
    await del(k);
    await usePendingCompletions.getState().refresh();
    return { sent: true };
  } catch (err) {
    const message = err instanceof ApiError && err.status !== 0 ? err.message : 'No connection yet — it will be sent when there is one.';
    if (handledElsewhere(err)) {
      await del(k);
      await usePendingCompletions.getState().refresh();
      return { sent: false, message };
    }
    if (isRefusal(err)) {
      await set(k, { ...q, refused: { status: err.status, message: err.message, at: new Date().toISOString() } });
    } else {
      await set(k, { ...q, refused: undefined });
    }
    await usePendingCompletions.getState().refresh();
    return { sent: false, message };
  }
}

/** G1: a refused "couldn't deliver", tried again by the driver. */
export async function retryRefusedNotDelivered(orderId: string): Promise<{ sent: boolean; message?: string }> {
  const k = `${ND_PREFIX}${orderId}`;
  const q = (await get(k)) as QueuedNotDelivered | undefined;
  if (!q) return { sent: false, message: 'Nothing is waiting for this order.' };
  try {
    await reportNotDelivered(orderId, q.payload);
    await del(k);
    await usePendingCompletions.getState().refresh();
    return { sent: true };
  } catch (err) {
    const message = err instanceof ApiError && err.status !== 0 ? err.message : 'No connection yet — it will be sent when there is one.';
    if (err instanceof ApiError && [404, 409, 410].includes(err.status)) await del(k);
    else await set(k, { ...q, refused: isRefusal(err) && !mustWait(err) ? { status: err.status, message: err.message, at: new Date().toISOString() } : undefined });
    await usePendingCompletions.getState().refresh();
    return { sent: false, message };
  }
}
/** G1: dropped on purpose by the driver, once the office has it another way. */
export async function discardRefusedNotDelivered(orderId: string): Promise<void> {
  await del(`${ND_PREFIX}${orderId}`);
  await usePendingCompletions.getState().refresh();
}

/** Dropped on purpose, by the driver, once the office has the record another way. Never automatic. */
export async function discardRefusedCompletion(orderId: string): Promise<void> {
  await del(`${KEY_PREFIX}${orderId}`);
  await usePendingCompletions.getState().refresh();
}

/**
 * Sent when the phone says it is back online, when the app comes back to
 * the front, and every 30 seconds while anything is waiting. The "online"
 * event alone was not enough: it fires when the phone joins a network,
 * which can be a moment before the server is reachable, and a completion
 * whose one retry failed then waited for the next change of network or a
 * restart of the app.
 */
export function startOfflineSyncListener(everyMs = 30_000): () => void {
  const handler = () => void flushOfflineQueue();
  const onVisible = () => {
    if (document.visibilityState === 'visible') handler();
  };
  window.addEventListener('online', handler);
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(() => {
    if (usePendingCompletions.getState().pending.some((p) => !p.refused && !p.held)) handler();
  }, everyMs);
  void flushOfflineQueue();
  return () => {
    window.removeEventListener('online', handler);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(timer);
  };
}
