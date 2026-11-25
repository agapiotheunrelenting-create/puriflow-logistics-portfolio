import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { getNavCounts, type NavCounts } from '../api/endpoints';
import { useSummaryStore } from '../state/summaryStore';
import { useAppStore } from '../state/appStore';
import { useRates } from '../state/dataSaver';
import { playNewWork } from '../state/newWorkSound';

/**
 * v113 (DRV-03, WT-15, DRV-05, §17): the bottom navigation's counts, kept
 * current without opening each list.
 *
 * Asked when the app opens, every minute while it is on screen (every three
 * with Data saver), when it comes back to the front or the signal returns,
 * after every screen change, and the moment a push arrives (push-sw.js tells
 * the open app). A job the office sends, completes, cancels or moves shows
 * on the menu on its own. When the count of work to do goes UP while the app
 * is open, a short chime plays (if the driver has it on) — the phone's own
 * notification sound is for when the app is closed, and Do Not Disturb is
 * the phone's to decide. The counts point at the lists; the lists, read from
 * the server, are the truth (DI-18).
 */
export function workTotal(c: NavCounts): number {
  return c.role === 'technician' ? c.filterService + c.installations + (c.callouts ?? 0) + (c.dispensers ?? 0) : (c.run.total - c.run.done) + c.refill + c.branded + c.products;
}

export function useNavCounts(role: string | undefined) {
  const location = useLocation();
  const every = useRates().lists;
  const sound = useAppStore((s) => s.newWorkSound);
  const last = useRef<number | null>(null);
  const busy = useRef(false);
  const store = useSummaryStore;

  const refresh = useCallback(async () => {
    if (role !== 'driver' && role !== 'technician') return;
    if (busy.current) return;
    busy.current = true;
    try {
      const c = await getNavCounts();
      const s = store.getState();
      if (c.role === 'technician') s.setTechCounts(c.filterService, c.installations, c.callouts ?? 0, c.dispensers ?? 0);
      else {
        s.setRentals(c.run.total, c.run.done);
        s.setPendingRefills(c.refill);
        s.setPendingBranded(c.branded);
        s.setPendingProducts(c.products);
      }
      s.setCountsAt(c.at);
      const total = workTotal(c);
      if (last.current !== null && total > last.current && sound && document.visibilityState === 'visible') playNewWork();
      last.current = total;
    } catch {
      /* No signal: the counts stay as they were, and the next try is soon. */
    } finally {
      busy.current = false;
    }
  }, [role, sound, store]);

  useEffect(() => { void refresh(); }, [refresh, location.pathname]);
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, every);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const onMessage = (e: MessageEvent) => { if (e.data && e.data.type === 'pf-push') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    navigator.serviceWorker?.addEventListener?.('message', onMessage);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
      navigator.serviceWorker?.removeEventListener?.('message', onMessage);
    };
  }, [refresh, every]);
  return refresh;
}
