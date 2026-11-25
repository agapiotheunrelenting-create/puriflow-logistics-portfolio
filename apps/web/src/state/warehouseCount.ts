import { del, get, set } from 'idb-keyval';
import { create } from 'zustand';
import { ApiError } from '../api/client';
import { getWarehouseStatus, sendWarehouseCount, type WarehouseCountLine, type WarehouseReceipt } from '../api/endpoints';
import { useAuthStore } from './authStore';
import { isNoConnection } from './offlineCopy';

/**
 * v105: the Warehouse count on the phone — what has been typed, kept as it
 * is typed (a warehouse with no signal, a phone that locks, a page that
 * reloads lose nothing), and a count sent with no signal, kept and sent
 * again by itself. Each count carries one id from the moment it is sent, so
 * Puriflow Ops records it once however often the phone repeats it.
 * Ops v215: the office answers each send with its receipt (kept on the
 * phone): the count's number, this send, and which items are far from what
 * it expects; a recount of those goes on the same count, beside the first.
 */
export interface Typed { bales: string; loose: string }
export interface Draft { month: string; typed: Record<string, Typed> }
interface Waiting { id: string; month: string; lines: WarehouseCountLine[]; at: string; kind?: 'count' | 'recount'; countId?: string; refused?: string }

const who = () => useAuthStore.getState().driver?.id ?? 'nobody';
const draftKey = () => `pf-warehouse-draft:${who()}`;
const waitingKey = () => `pf-warehouse-waiting:${who()}`;
const receiptKey = () => `pf-warehouse-receipt:${who()}`;
const recountKey = () => `pf-warehouse-recount:${who()}`;

export async function readDraft(): Promise<Draft | null> {
  try { return ((await get(draftKey())) as Draft | undefined) ?? null; } catch { return null; }
}
export async function keepDraft(d: Draft): Promise<void> {
  try { await set(draftKey(), d); } catch { /* a phone out of storage still counts */ }
}
export async function dropDraft(): Promise<void> {
  try { await del(draftKey()); } catch { /* nothing kept */ }
}
/** Ops v215: what is typed for a recount, kept apart from the count's own draft. */
export interface RecountDraft { month: string; countId: string; items: { itemId: string; sku: string; name: string }[]; typed: Record<string, Typed> }
export async function readRecount(): Promise<RecountDraft | null> {
  try { return ((await get(recountKey())) as RecountDraft | undefined) ?? null; } catch { return null; }
}
export async function keepRecount(d: RecountDraft): Promise<void> {
  try { await set(recountKey(), d); } catch { /* still counts */ }
}
export async function dropRecount(): Promise<void> {
  try { await del(recountKey()); } catch { /* nothing kept */ }
}

/** Bales and loose, as one number of units: 3 bales of 12 and 5 loose is 41. */
export function unitsOf(t: Typed | undefined, packQty: number | null): number | null {
  if (!t) return null;
  const b = t.bales.trim(), l = t.loose.trim();
  if (b === '' && l === '') return null;
  const bales = b === '' ? 0 : Number(b.replace(',', '.'));
  const loose = l === '' ? 0 : Number(l.replace(',', '.'));
  if (!Number.isFinite(bales) || !Number.isFinite(loose) || bales < 0 || loose < 0) return null;
  return Math.round(((packQty ?? 0) * bales + loose) * 100) / 100;
}

interface State {
  waiting: Waiting | null;
  sending: boolean;
  /** Ops v215: the office's answer to the last send (or asked again), kept on this phone. */
  receipt: WarehouseReceipt | null;
  checking: boolean;
  /** Why asking the office did not give an answer, in words. */
  checkSaid: string;
  load: () => Promise<void>;
  send: (month: string, lines: WarehouseCountLine[], o?: { kind?: 'count' | 'recount'; countId?: string }) => Promise<'sent' | 'kept' | 'refused'>;
  flush: () => Promise<void>;
  drop: () => Promise<void>;
  check: (month: string) => Promise<void>;
}

const keepReceipt = async (r: WarehouseReceipt | null) => {
  try { if (r) await set(receiptKey(), r); else await del(receiptKey()); } catch { /* shown, not kept */ }
};

export const useWarehouseCount = create<State>((setState, getState) => ({
  waiting: null,
  sending: false,
  receipt: null,
  checking: false,
  checkSaid: '',
  load: async () => {
    try {
      setState({ waiting: ((await get(waitingKey())) as Waiting | undefined) ?? null,
        receipt: ((await get(receiptKey())) as WarehouseReceipt | undefined) ?? null });
    } catch { /* none */ }
  },
  send: async (month, lines, o = {}) => {
    const w: Waiting = { id: crypto.randomUUID(), month, lines, at: new Date().toISOString(),
      ...(o.kind === 'recount' && o.countId ? { kind: 'recount' as const, countId: o.countId } : {}) };
    try { await set(waitingKey(), w); } catch { /* sent at once below, or lost with the page */ }
    setState({ waiting: w });
    await getState().flush();
    const after = getState().waiting;
    return !after ? 'sent' : after.refused ? 'refused' : 'kept';
  },
  flush: async () => {
    const w = getState().waiting;
    if (!w || w.refused || getState().sending) return;
    setState({ sending: true });
    try {
      const r = await sendWarehouseCount({ id: w.id, month: w.month, lines: w.lines, ...(w.kind ? { kind: w.kind, countId: w.countId } : {}) });
      try { await del(waitingKey()); } catch { /* gone with the page */ }
      if (w.kind === 'recount') await dropRecount(); else await dropDraft();
      await keepReceipt(r);
      setState({ waiting: null, receipt: r, checkSaid: '' });
    } catch (err) {
      if (!isNoConnection(err)) {
        const refused = { ...w, refused: err instanceof ApiError ? err.message : 'The office refused the count.' };
        try { await set(waitingKey(), refused); } catch { /* kept in memory */ }
        setState({ waiting: refused });
      }
    } finally {
      setState({ sending: false });
    }
  },
  drop: async () => {
    try { await del(waitingKey()); } catch { /* none */ }
    setState({ waiting: null });
  },
  check: async (month) => {
    if (getState().checking) return;
    setState({ checking: true, checkSaid: '' });
    try {
      const r = await getWarehouseStatus(month);
      await keepReceipt(r);
      setState({ receipt: r });
    } catch (err) {
      setState({ checkSaid: !(err instanceof ApiError) || err.status === 0 ? 'No signal: try again when there is.'
        : err.status === 404 ? 'The office holds no count for that month yet.'
        : err.status >= 500 ? 'The office did not answer: try again in a moment.'
        : err.message });
    } finally {
      setState({ checking: false });
    }
  }
}));

/* A count kept with no signal goes when the signal is back, when the app
   comes to the front, and every half-minute meanwhile. */
if (typeof window !== 'undefined') {
  const again = () => { if (useWarehouseCount.getState().waiting) void useWarehouseCount.getState().flush(); };
  window.addEventListener('online', again);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') again(); });
  setInterval(again, 30_000);
}
