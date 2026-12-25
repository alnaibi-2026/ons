// Shows the notifications Firebase sends to this browser and opens the site when one is clicked.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = {}; }
  const notification = message.notification || {};
  const data = message.data || {};
  const link = data.link || message.fcmOptions?.link || notification.click_action || '/';
  event.waitUntil(self.registration.showNotification(notification.title || 'أنس', {
    body: notification.body || '',
    icon: '/ons-logo.jpg',
    badge: '/ons-logo.jpg',
    dir: 'auto',
    data: { link },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = new URL('/', self.location.origin);
  try {
    const wanted = new URL(event.notification.data?.link || '/', self.location.origin);
    if (wanted.origin === self.location.origin) target = wanted;
  } catch { /* keep the home page */ }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (open) return open.focus();
    return self.clients.openWindow(target.href);
  })());
});
