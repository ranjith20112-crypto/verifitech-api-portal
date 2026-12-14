// Tech eVerify portal service worker: makes the portal installable and shows push notifications.
// It does not cache API data: everything is always loaded fresh from the server.
const OFFLINE = '/offline.html';
const CACHE = 'vt-shell-v7';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Page loads go to the network; if there is no connection, show a small offline page
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Tech eVerify', {
      body: d.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: d.tag,
      renotify: !!d.tag,
      silent: false, // the system's notification sound; the open portal also plays a coin sound
      vibrate: [80, 40, 80],
      data: { url: d.url || '/' },
    }),
    // Open portal windows play the coin sound and refresh their badge
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((wins) => wins.forEach((w) => w.postMessage({ type: 'vt-push', payload: d }))),
  ]));
});

// Clicking a notification opens (or focuses) the portal on the right page
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach((c) => c.postMessage({ type: 'vt-notification-click' })); // open portals hide their notifications panel
    const w = wins.find((c) => c.url.startsWith(self.location.origin));
    if (w) { await w.focus(); return w.navigate ? w.navigate(url) : undefined; }
    return self.clients.openWindow(url);
  })());
});
