/* Remove only this migration's former root worker; leave user storage intact. */
(function () {
  'use strict';
  var hosts = ['xiaokong.love', 'daxiong.love', 'duola.love', 'chumu.love', 'xiaokui.love', 'fengjian.love', 'hualun.love', 'shuangying.love', 'xiaojufu.love'];
  if (hosts.indexOf(location.hostname) === -1) return;
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.getRegistrations().then(function (registrations) {
    return Promise.all(registrations.filter(function (registration) {
      var scope = new URL(registration.scope);
      if (scope.origin !== location.origin || scope.pathname !== '/') return false;
      return [registration.active, registration.waiting, registration.installing].some(function (worker) {
        if (!worker) return false;
        var script = new URL(worker.scriptURL);
        return script.origin === location.origin && script.pathname === '/js/sw.js';
      });
    }).map(async function (registration) {
      try {
        var original = navigator.serviceWorker.controller;
        var changed = new Promise(function (resolve) {
          var timer;
          var done = function () { clearTimeout(timer); navigator.serviceWorker.removeEventListener('controllerchange', done); resolve(); };
          navigator.serviceWorker.addEventListener('controllerchange', done);
          timer = setTimeout(done, 5000);
        });
        await registration.update();
        if (original) await changed;
      } catch (_) { /* An already-unregistered worker is safe to leave alone. */ }
      await registration.unregister().catch(function () {});
    }));
  }).catch(function () {});
}());
