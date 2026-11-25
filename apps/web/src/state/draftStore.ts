import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import type { PaymentMethod } from '../api/endpoints';
import { useAuthStore } from './authStore';

export interface DraftItem {
  /** The line's own id, so the count goes back to this line and no other (v111). */
  id?: string;
  productName: string;
  /** What was handed over. Starts at what was ordered. */
  qty: number;
  /** What the office ordered on this line. */
  ordered?: number;
  /** The bottle order's own line: its count is the Bottles delivered (or collected), not this. */
  bottles?: boolean;
}

/** v112 (REF-04): packs of water that go with this refill visit, counted and signed for with it. */
export interface DraftExtra {
  orderId: string;
  reference: string;
  items: DraftItem[];
}

interface DraftState {
  orderId: string | null;
  category: string | null;
  items: DraftItem[];
  delivered: number;
  collected: number;
  opening: number;
  notes: string;
  photo: string | null;
  signeeName: string;
  /** Something to recognise the order by if the completion has to wait on the phone. */
  label: string | null;
  /** The office marked this exchange for the free dispenser service. */
  serviceDue: boolean;
  /** The driver's answer: done, not done, or not yet answered. */
  serviced: boolean | null;
  /** Ops v148: on a rental stop, a faulty dispenser collected for the workshop; the fault; a working one left. */
  faulty: boolean;
  faultyFault: string;
  faultySwapped: boolean | null;
  /** The order moves bottles, so a count is needed before it can be sent. */
  hasBottles: boolean;
  /** The office asked for empties only. */
  collectOnly: boolean;
  /** Money taken at the door: the amount as typed, how, and the receipt or reference. */
  payAmount: string;
  payMethod: PaymentMethod;
  payReference: string;
  /** v136 (the owner, 18 October): the receipt for card or cash, as a photo or screenshot; or, for a card, the
   *  card machine emailed it to the office. */
  payReceipt: string | null;
  payReceiptEmailed: boolean;
  extras: DraftExtra[];
  start: (
    orderId: string,
    category: string | null,
    items: DraftItem[],
    totalBottles: number,
    opening: number,
    collected?: number,
    serviceDue?: boolean
  ) => void;
  patch: (p: Partial<Omit<DraftState, 'start' | 'patch' | 'clear'>>) => void;
  setItemQty: (index: number, qty: number) => void;
  setExtraQty: (extra: number, index: number, qty: number) => void;
  clear: () => void;
}

/* Release 13 (Stage C, N8): the delivery being filled in is kept on the phone. Opening the camera for the card machine's
   slip can make Android close the app behind it on a phone short of memory; the app then opens again on the same
   delivery, and what was typed — the amount, how it was paid, the reference, the delivery photo — is still there. A
   picture that does not fit is left out rather than the rest; anything older than two hours (the bottle count it started
   from may have moved), or after the driver signs out, is gone. Written at most every half second while typing (the
   pictures are large), and at once when the app goes behind another (the camera opening is that). */
export const DRAFT_KEY = 'puriflow-draft';
const DRAFT_KEEP_MS = 2 * 60 * 60 * 1000;
const DRAFT_WRITE_MS = 500;
const writeNow = (name: string, value: string) => {
  try { localStorage.setItem(name, value); return; } catch { /* full: try again without the pictures */ }
  try {
    const kept = JSON.parse(value) as { state?: { photo?: unknown; payReceipt?: unknown } };
    if (kept.state) { kept.state.photo = null; kept.state.payReceipt = null; }
    localStorage.setItem(name, JSON.stringify(kept));
  } catch { try { localStorage.removeItem(name); } catch { /* nothing kept */ } }
};
/* What waits is the draft itself, turned into text only when it is written (not at every keystroke: the pictures). */
let waiting: { name: string; value: unknown } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const flush = () => {
  if (timer) { clearTimeout(timer); timer = null; }
  if (waiting) {
    const w = waiting; waiting = null;
    let text: string | null = null;
    try { text = JSON.stringify(w.value); } catch { text = null; }
    if (text !== null) writeNow(w.name, text);
  }
};
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}
type Kept = DraftData & { savedAt: number };
const draftKeep: PersistStorage<Kept> = {
  getItem: (name) => {
    try { const text = localStorage.getItem(name); return text ? (JSON.parse(text) as StorageValue<Kept>) : null; } catch { return null; }
  },
  setItem: (name, value) => {
    waiting = { name, value };
    if (!timer) timer = setTimeout(flush, DRAFT_WRITE_MS);
  },
  removeItem: (name) => { waiting = null; if (timer) { clearTimeout(timer); timer = null; } try { localStorage.removeItem(name); } catch { /* nothing kept */ } }
};
/** Written now (a picture taken, the camera about to open): nothing waits for the half second. */
export const keepDraftNow = flush;
type DraftData = Omit<DraftState, 'start' | 'patch' | 'setItemQty' | 'setExtraQty' | 'clear'>;
const dataOf = (s: DraftState): DraftData => {
  const { start: _s, patch: _p, setItemQty: _q, setExtraQty: _e, clear: _c, ...data } = s;
  return data;
};

export const useDraftStore = create<DraftState>()(persist((set) => ({
  orderId: null,
  category: null,
  items: [],
  delivered: 0,
  collected: 0,
  opening: 0,
  notes: '',
  photo: null,
  signeeName: '',
  label: null,
  serviceDue: false,
  serviced: null,
  faulty: false,
  faultyFault: '',
  faultySwapped: null,
  hasBottles: false,
  collectOnly: false,
  payAmount: '',
  payMethod: 'Cash',
  payReference: '',
  payReceipt: null,
  payReceiptEmailed: false,
  extras: [],
  start: (orderId, category, items, totalBottles, opening, collected = 0, serviceDue = false) =>
    set({ orderId, category, items, delivered: totalBottles, collected, opening, notes: '', photo: null, signeeName: '', label: null, serviceDue, serviced: null, faulty: false, faultyFault: '', faultySwapped: null, hasBottles: false, collectOnly: false, payAmount: '', payMethod: 'Cash', payReference: '', payReceipt: null, payReceiptEmailed: false, extras: [] }),
  patch: (p) => set(p),
  /* A goods line is counted from nought to what was ordered, never above it (v111). */
  setItemQty: (index, qty) =>
    set((s) => ({ items: s.items.map((it, i) => (i === index
      ? { ...it, qty: Math.max(0, Math.min(Math.trunc(qty), typeof it.ordered === 'number' && !it.bottles ? it.ordered : Number.MAX_SAFE_INTEGER)) }
      : it)) })),
  setExtraQty: (extra, index, qty) =>
    set((s) => ({ extras: s.extras.map((x, e) => (e === extra
      ? { ...x, items: x.items.map((it, i) => (i === index
          ? { ...it, qty: Math.max(0, Math.min(Math.trunc(qty), typeof it.ordered === 'number' ? it.ordered : Number.MAX_SAFE_INTEGER)) }
          : it)) }
      : x)) })),
  /* A delivery done (or left) is gone from the phone at once, never brought back by an app closed in the next half second. */
  clear: () => {
    set({ orderId: null, category: null, items: [], delivered: 0, collected: 0, opening: 0, notes: '', photo: null, signeeName: '', label: null, serviceDue: false, serviced: null, faulty: false, faultyFault: '', faultySwapped: null, hasBottles: false, collectOnly: false, payAmount: '', payMethod: 'Cash', payReference: '', payReceipt: null, payReceiptEmailed: false, extras: [] });
    flush();
  }
}), {
  name: DRAFT_KEY,
  storage: draftKeep,
  partialize: (s) => ({ ...dataOf(s), savedAt: Date.now() }),
  merge: (kept, current) => {
    const k = kept as Partial<DraftData> & { savedAt?: number } | null;
    if (!k || !k.orderId || typeof k.savedAt !== 'number' || Date.now() - k.savedAt > DRAFT_KEEP_MS) return current;
    const { savedAt: _t, ...data } = k;
    return { ...current, ...data };
  }
}));

/* A draft never outlives the driver's session on this phone. */
useAuthStore.subscribe((now, before) => {
  if (before.driver && !now.driver && useDraftStore.getState().orderId) useDraftStore.getState().clear();
});
