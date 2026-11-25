/* Push notifications, inside the app's service worker.
   The server sends {title, body, url, tag}; the phone shows it and a
   tap opens the app at that screen (or brings it to the front). */
self.addEventListener('push', (event) => {
  let data = { title: 'Puriflow', body: '', url: '/dashboard', tag: undefined };
  try {
    data = { ...data, ...(event.data ? event.data.json() : {}) };
  } catch {
    data.body = event.data ? event.data.text() : '';
  }
  /* v113 (DRV-03, DRV-05): an open app counts again at once (its menu and
     its chime); the notification below is for when it is closed, with the
     phone's own sound — Do Not Disturb stays the phone's to decide. */
  const tellOpenApp = self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((list) => list.forEach((c) => c.postMessage({ type: 'pf-push', tag: data.tag || null })))
    .catch(() => undefined);
  event.waitUntil(Promise.all([tellOpenApp,
    self.registration.showNotification(data.title || 'Puriflow', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      /* v99 (the office, 4 October): Android draws the small icon from its
         transparency alone, so the full-colour square showed as a white
         block. The badge is the truck in white on clear. */
      badge: '/icons/badge-96.png',
      tag: data.tag,
      renotify: !!data.tag,
      silent: false,
      vibrate: [80, 50, 80],
      data: { url: data.url || '/dashboard' }
    })
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/dashboard';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if ('navigate' in client) client.navigate(url).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
