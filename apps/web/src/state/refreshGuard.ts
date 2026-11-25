import { useAuthStore } from './authStore';
import { UPDATE_RELOAD_KEY } from './appUpdate';
import { isDesktop } from './device';

/**
 * Sign out on a manual refresh — on a desktop, and only there.
 *
 * The office asked for two things that pull against each other:
 *
 *   · refreshing the page on a desktop must end the session, so a
 *     browser left open on a shared office machine cannot be picked up
 *     by whoever sits down next;
 *   · a driver's tablet going to sleep, locking, or blanking must NOT
 *     sign them out mid-round.
 *
 * Those are hard to tell apart, because a tablet browser that discards
 * the page under memory pressure and restores it reports the same
 * navigation type as somebody pressing F5. There is no flag that says
 * "a human did this".
 *
 * So the rule is scoped by DEVICE rather than by intent, which is what
 * the request actually describes. A desktop — a fine pointer, no touch
 * — clears the session on a reload. A tablet or phone never does; there,
 * a reload is far more likely to be the browser reclaiming memory than a
 * driver deliberately refreshing, and signing a driver out at a customer's
 * gate is the worse failure by a distance.
 *
 * Sleep and lock are unaffected either way: neither is a navigation, so
 * nothing here runs. On a phone or tablet the session is also kept where it
 * outlives the app being closed by the phone while locked (authStore, v159).
 */

function wasReloaded(): boolean {
  try {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return nav?.type === 'reload';
  } catch {
    return false;
  }
}

/**
 * The Reload of "A new version of Puriflow Logistics is ready" (v88) is not
 * a refresh to guard against: it was pressed from inside the session, a
 * moment ago, in this window (sessionStorage is this window's own). Read
 * once, then gone — a later F5 in the same window signs out as before.
 */
function reloadedForUpdate(): boolean {
  try {
    const at = Number(sessionStorage.getItem(UPDATE_RELOAD_KEY) || 0);
    sessionStorage.removeItem(UPDATE_RELOAD_KEY);
    return at > 0 && Date.now() - at < 60_000;
  } catch {
    return false;
  }
}

/** Run once, before the first render reads the store. */
export function applyRefreshPolicy(): void {
  const forUpdate = reloadedForUpdate();
  if (!wasReloaded() || !isDesktop() || forUpdate) return;
  if (!useAuthStore.getState().driver) return;
  useAuthStore.getState().endSession('refreshed');
}
