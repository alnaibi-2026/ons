// The site no longer uses OneSignal: this worker removes itself from browsers that still have it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()));
