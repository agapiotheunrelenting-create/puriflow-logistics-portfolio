/* A new version, inside the app's service worker (v88).

   From v88 a new version waits until the driver presses Reload
   (src/state/appUpdate.ts shows "A new version of Puriflow Logistics is
   ready"). The page asks with SKIP_WAITING; Workbox's own worker answers
   it too, and a second skipWaiting is harmless.

   The one-time step. The builds before v88 have no Reload to show, and
   used to take over unseen, so a phone kept the old screens until the app
   had been opened twice. The first v88 worker on such a phone therefore
   takes over at once and opens the old windows afresh at their home
   screen, once — a few seconds after the app is opened, which is when the
   phone looks for a new version. The move keeps the sign-in (it is not a
   refresh, even on a desktop), and what is waiting to send stays on the
   phone. Every version after it waits for Reload, as in Puriflow Ops.

   Which is which: a v88 or later worker leaves the cache named below.
   None found while an older worker is running means that worker is from
   before v88. */
const PF_GEN = 'pf-sw-reload-v88';
const PF_BRIDGE = 'pf-sw-bridge';

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (!self.registration.active) return;         // first install on this device: nothing older to replace
    if (await caches.has(PF_GEN)) return;           // the version running already shows Reload
    await caches.open(PF_BRIDGE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  const bridged = (async () => {
    await caches.open(PF_GEN);
    if (!(await caches.has(PF_BRIDGE))) return [];
    await caches.delete(PF_BRIDGE);
    await self.clients.claim();
    return self.clients.matchAll({ type: 'window' });
  })();
  event.waitUntil(bridged.then(() => undefined));
  /* The reload is started, not waited for. Its request is answered by this
     worker, which answers nothing until it has finished starting — waiting
     for it here would hold both up for good (found by the test, v88). */
  bridged.then((windows) => {
    for (const w of windows) {
      if (typeof w.navigate !== 'function') continue;
      /* Opened afresh at its home, not reloaded. Home, because the worker
         knows only the address the window was first opened at (often the
         sign-in, long since left), and home sends a signed-in worker to
         their own screen and anyone else to the sign-in. Not a reload,
         because Chrome counts a move to the very same address as a refresh,
         and on a desktop a refresh signs out. The mark comes off the
         address as the page opens (src/state/appUpdate.ts). */
      w.navigate(new URL('/?pf-updated=1', self.location.origin).href).catch(() => undefined);
    }
  }).catch(() => undefined);
});
