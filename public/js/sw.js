/* Retire the former DomainArk worker on navigation hosts only. */
self.addEventListener('install', function (event) {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    await self.clients.claim();
    await self.registration.unregister();
  }()));
});
/* Intentionally no fetch handler: normal navigation is never intercepted. */
