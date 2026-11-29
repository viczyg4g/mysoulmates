/* MySoulmates service worker.
 *
 * Keeps the app installable and makes repeat visits fast. Two rules matter for
 * updates:
 *   1. A new worker WAITS instead of taking over instantly. The app decides
 *      when to apply it (see src/lib/appUpdates.ts), so a member is never
 *      reloaded in the middle of writing an interest.
 *   2. index.html, the service worker itself and version.json are never
 *      cached: a navigation always asks the network, so a browser tab and the
 *      installed app load the same build.
 */

const VERSION = 'v4';
const SHELL_CACHE = `mysoulmates-shell-${VERSION}`;
const ASSET_CACHE = `mysoulmates-assets-${VERSION}`;

const SHELL = ['/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

/* The page asks the waiting worker to take over, then reloads once. */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ---- Web Push ---------------------------------------------------------- */

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = payload.title || 'MySoulmates';
  const options = {
    body: payload.body || 'Someone is interested in you 💌',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: payload.tag || 'mysoulmates-notification',
    renotify: true,
    vibrate: [80, 40, 80],
    data: { url: payload.url || '/interests' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/interests';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return clients.openWindow(target);
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache these: they decide which build runs.
  const isVersionFile =
    url.pathname === '/sw.js' ||
    url.pathname === '/version.json' ||
    url.pathname === '/index.html' ||
    url.pathname === '/';

  // Hashed build output never changes, so serve it from cache first.
  if (!isVersionFile && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Page loads: always the network, never cached. An offline phone keeps the
  // last shell the browser itself kept.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request));
  }
});
