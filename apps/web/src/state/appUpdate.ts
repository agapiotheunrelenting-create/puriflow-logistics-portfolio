import { create } from 'zustand';

/* ── A new version: offered as a Reload, as in Puriflow Ops (v88) ──
   The office, 30 September: "It must have the same reload when code base
   has been updated, same as how in the Puriflow Ops."

   Before this the service worker took a new version over unseen, and the
   page already open kept the old screens until the app was opened a
   second time — the reason the office could not see the Driver App's new
   screens after a deploy.

   Now, as in Puriflow Ops:
     · the page registers the service worker itself and hears when a new
       version has been fetched and is waiting;
     · it then shows "A new version of Puriflow Logistics is ready." with
       Reload (components/UpdateBanner.tsx), on every screen, the sign-in
       included — never forced, because a driver may be halfway through a
       delivery;
     · it looks for a new version whenever the app comes back to the
       front, when the signal comes back, and every 15 minutes while open.
       A driver keeps the app open all day, and a phone only looks by
       itself when the app is opened afresh;
     · Reload hands over to the new version and reloads this window only.
       On a desktop a reload ends the session (state/refreshGuard.ts);
       this one was asked for from inside the session, so it does not. */

const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Set just before the Reload, read once by refreshGuard on the next page load. */
export const UPDATE_RELOAD_KEY = 'pf-update-reload';

export const BUILT_AT: string = __APP_BUILT__;
export const COMMIT: string = __APP_COMMIT__;

/** "30 Sep 2026, 13:05" in the phone's own time, and the commit when Render built it. */
export function versionLabel(): string {
  const d = new Date(BUILT_AT);
  const when = Number.isNaN(d.getTime())
    ? BUILT_AT
    : `${d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  return COMMIT ? `${when} · ${COMMIT}` : when;
}

type CheckResult = 'ready' | 'latest' | 'offline' | 'unavailable';

interface UpdateState {
  /** A new version has been fetched and is waiting for Reload. */
  ready: boolean;
  /** The worker that holds it. */
  waiting: ServiceWorker | null;
  reload: () => void;
  /** "Check for a new version" (Account and the install page). */
  check: () => Promise<CheckResult>;
}

let registration: ServiceWorkerRegistration | null = null;
let reloadRequested = false;

export const useUpdateStore = create<UpdateState>((set, get) => ({
  ready: false,
  waiting: null,
  reload: () => {
    try { sessionStorage.setItem(UPDATE_RELOAD_KEY, String(Date.now())); } catch { /* private mode */ }
    reloadRequested = true;
    const w = get().waiting ?? registration?.waiting ?? null;
    if (w) w.postMessage({ type: 'SKIP_WAITING' });
    /* The new version taking over reloads the page (below); if none does
       within a moment — it took over already, from another window — reload anyway. */
    window.setTimeout(() => window.location.reload(), 1500);
  },
  check: async () => {
    if (!registration) return 'unavailable';
    if (get().ready) return 'ready';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    try {
      await registration.update();
    } catch {
      return 'offline';
    }
    /* A new version found is fetched and installed first; give it a moment. */
    for (let i = 0; i < 20 && !get().ready && (registration.installing || registration.waiting); i++) {
      await new Promise((r) => window.setTimeout(r, 250));
    }
    return get().ready ? 'ready' : 'latest';
  }
}));

function announce(worker: ServiceWorker) {
  useUpdateStore.setState({ ready: true, waiting: worker });
}

function watch(reg: ServiceWorkerRegistration) {
  registration = reg;
  /* A version fetched earlier, still waiting (the app was reopened without Reload). */
  if (reg.waiting && navigator.serviceWorker.controller) announce(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (!w) return;
    w.addEventListener('statechange', () => {
      /* No controller means this is the first install on the device: nothing older to replace. */
      if (w.state === 'installed' && navigator.serviceWorker.controller) announce(w);
    });
  });
  const look = () => { reg.update().catch(() => undefined); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
  window.addEventListener('online', look);
  window.setInterval(() => { if (!document.hidden) look(); }, CHECK_EVERY_MS);
}

/* The one-time move from a build before v88 (public/update-sw.js) opens the
   app's home with ?pf-updated=1 on it; the mark comes off before the first
   render, so it is never seen, bookmarked or shared. */
if (typeof window !== 'undefined') {
  const here = new URL(window.location.href);
  if (here.searchParams.has('pf-updated')) {
    here.searchParams.delete('pf-updated');
    window.history.replaceState(window.history.state, '', here.pathname + here.search + here.hash);
  }
}

/* Registered from the first moment (imported by main.tsx), on a secure
   address — the live site, or this computer while testing. Not while
   developing (vite dev has no service worker). */
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (secure) {
    const start = () => {
      /* updateViaCache 'none': the worker's own files (push-sw.js, update-sw.js)
         are looked at afresh too, never taken from the browser's cache. */
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(watch).catch(() => { /* no worker: the app still runs as a page */ });
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start);
    /* Reload only when this window pressed Reload. The first visit's worker
       taking over, or Reload pressed in another window, fires this too. */
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !reloadRequested) return;
      reloading = true;
      window.location.reload();
    });
  }
}
