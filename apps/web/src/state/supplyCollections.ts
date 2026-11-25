import { del, get, set } from 'idb-keyval';
import { create } from 'zustand';
import { ApiError } from '../api/client';
import { sendCollectionReport, type CollectionReport } from '../api/endpoints';
import { useAuthStore } from './authStore';
import { isNoConnection } from './offlineCopy';

/**
 * Ops v195: a supplier collection's answer, kept on the phone until the office has it.
 *
 * Suppliers' counters often have no signal. What the driver ticked, typed and photographed is kept the moment they
 * press Send, with one id, and sent again by itself when there is signal; Puriflow Ops records it once however often
 * the phone repeats it. One waiting answer per collection.
 */
interface Waiting { collectionId: string; ref: string; report: CollectionReport; at: string; refused?: string }

const who = () => useAuthStore.getState().driver?.id ?? 'nobody';
const key = () => `pf-collections-waiting:${who()}`;

interface State {
  waiting: Waiting[];
  sending: boolean;
  said: Record<string, string>;
  load: () => Promise<void>;
  send: (collectionId: string, ref: string, report: Omit<CollectionReport, 'eventId'>) => Promise<'sent' | 'kept' | 'refused'>;
  flush: () => Promise<void>;
  drop: (collectionId: string) => Promise<void>;
}

async function keep(list: Waiting[]) {
  try { await set(key(), list); } catch { /* kept in memory */ }
}

export const useSupplyCollections = create<State>((setState, getState) => ({
  waiting: [],
  sending: false,
  said: {},
  load: async () => {
    try { setState({ waiting: ((await get(key())) as Waiting[] | undefined) ?? [] }); } catch { /* none */ }
  },
  send: async (collectionId, ref, report) => {
    const w: Waiting = { collectionId, ref, report: { ...report, eventId: crypto.randomUUID() }, at: new Date().toISOString() };
    const list = [...getState().waiting.filter((x) => x.collectionId !== collectionId), w];
    await keep(list);
    setState({ waiting: list });
    await getState().flush();
    const after = getState().waiting.find((x) => x.collectionId === collectionId);
    return !after ? 'sent' : after.refused ? 'refused' : 'kept';
  },
  flush: async () => {
    if (getState().sending) return;
    const todo = getState().waiting.filter((w) => !w.refused);
    if (!todo.length) return;
    setState({ sending: true });
    try {
      for (const w of todo) {
        try {
          const r = await sendCollectionReport(w.collectionId, w.report);
          const list = getState().waiting.filter((x) => x.collectionId !== w.collectionId);
          await keep(list);
          setState({ waiting: list, said: { ...getState().said, [w.collectionId]: r.repeat ? 'The office already had this.' : `Sent to the office: ${r.statusWords ?? r.status}.` } });
        } catch (err) {
          if (isNoConnection(err)) break;
          const list = getState().waiting.map((x) => (x.collectionId === w.collectionId
            ? { ...x, refused: err instanceof ApiError ? err.message : 'The office did not take it.' } : x));
          await keep(list);
          setState({ waiting: list });
        }
      }
    } finally {
      setState({ sending: false });
    }
  },
  drop: async (collectionId) => {
    const list = getState().waiting.filter((x) => x.collectionId !== collectionId);
    await keep(list);
    setState({ waiting: list });
  }
}));

/* An answer kept with no signal goes when the signal is back, when the app comes to the front, and every
   half-minute meanwhile. */
if (typeof window !== 'undefined') {
  const again = () => { if (useSupplyCollections.getState().waiting.some((w) => !w.refused)) void useSupplyCollections.getState().flush(); };
  window.addEventListener('online', again);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') again(); });
  setInterval(again, 30_000);
}
