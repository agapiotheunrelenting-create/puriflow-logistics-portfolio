import { useCallback, useEffect, useRef, useState } from 'react';
import { isNoConnection, loadWithCopy } from '../state/offlineCopy';
import { usePendingCompletions } from '../state/offlineQueue';
import { usePendingJobCards } from '../state/jobCardOfflineQueue';
import { useRates } from '../state/dataSaver';

export interface LiveData<T> {
  data: T | null;
  /** Set when what is shown is the phone's last copy, not the server's answer. */
  asOf: string | null;
  /** No signal and no copy, or the server said no. */
  error: string | null;
  loaded: boolean;
  reload: () => Promise<void>;
}

/**
 * A screen's data from the server, kept current without the driver doing
 * anything: loaded when the screen opens, again the moment the phone has
 * signal back, again when the app comes back to the front, and every
 * minute while it is on screen (every 3 minutes with Data saver on,
 * state/dataSaver.ts). An order the office sends while the
 * driver is looking at the list appears on its own; one sent while the
 * phone was out of signal appears when the signal returns.
 *
 * With no signal it shows the phone's last copy, marked with its time
 * (state/offlineCopy.ts). And the moment a delivery or a job card saved
 * on the phone reaches the server, it asks again: the signal returning
 * starts both at once, and a list read a moment before the delivery
 * landed would show the stop as still to do — with nothing waiting on
 * the phone to say otherwise — until the next minute's refresh.
 */
export function useLiveData<T>(key: string, load: () => Promise<T>, every?: number): LiveData<T> {
  const listRate = useRates().lists;
  const everyMs = every ?? listRate;
  const [state, setState] = useState<Omit<LiveData<T>, 'reload'>>({ data: null, asOf: null, error: null, loaded: false });
  const loadRef = useRef(load);
  loadRef.current = load;
  /* The key a load is for is read when that load starts: a screen whose key changes while one is on its way never has
     the new answer kept, or shown, under the old key. */
  const keyRef = useRef(key);
  keyRef.current = key;
  const running = useRef(false);
  /* Asked again while a load was on its way: once more when it lands, so
     the answer is never older than the question. */
  const again = useRef(false);

  const reload = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        const k = keyRef.current, fn = loadRef.current;
        try {
          const r = await loadWithCopy(k, () => fn());
          if (keyRef.current !== k) { again.current = true; continue; }
          setState({ data: r.data, asOf: r.asOf, error: null, loaded: true });
        } catch (err) {
          if (keyRef.current !== k) { again.current = true; continue; }
          setState((s) => ({
            ...s,
            loaded: true,
            error: isNoConnection(err)
              ? 'No signal, and nothing saved on this phone for this list yet. It fills in by itself when the signal is back.'
              : err instanceof Error ? err.message : 'Could not load.'
          }));
        }
      } while (again.current);
    } finally {
      running.current = false;
    }
  }, [key]);

  /* Something saved on the phone has just been sent: ask again. */
  const waiting = usePendingCompletions((s) => s.pendingOrderIds.length) + usePendingJobCards((s) => s.pendingOrderIds.length);
  const waitingBefore = useRef(waiting);
  useEffect(() => {
    if (waiting < waitingBefore.current) void reload();
    waitingBefore.current = waiting;
  }, [waiting, reload]);

  useEffect(() => {
    void reload();
    const onOnline = () => void reload();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, everyMs);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [reload, everyMs]);

  return { ...state, reload };
}
