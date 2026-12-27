/* 局域网 HTTP（非安全上下文）下 crypto.randomUUID 不可用，统一补齐 RFC4122 v4 实现 */
(function () {
  var c = window.crypto;
  if (c && typeof c.randomUUID === 'function') return;
  var buf = new Uint8Array(16);
  function uuid() {
    if (c && typeof c.getRandomValues === 'function') {
      c.getRandomValues(buf);
    } else {
      for (var i = 0; i < 16; i++) buf[i] = Math.floor(Math.random() * 256);
    }
    buf[6] = (buf[6] & 0x0f) | 0x40;
    buf[8] = (buf[8] & 0x3f) | 0x80;
    var h = [];
    for (var j = 0; j < 16; j++) h.push((buf[j] < 16 ? '0' : '') + buf[j].toString(16));
    return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
  }
  try {
    Object.defineProperty(c || window, 'randomUUID', { configurable: true, writable: true, value: uuid });
  } catch (e) {
    try {
      Object.defineProperty(window, 'crypto', {
        configurable: true,
        value: Object.assign(Object.create(c || {}), { randomUUID: uuid, getRandomValues: c && c.getRandomValues ? c.getRandomValues.bind(c) : undefined }),
      });
    } catch (e2) { }
  }
})();

window.__NAV_CONFIG__ = Object.freeze({
  API_BASE_URL: '/api',
  LINE_SITE_ID: "ng-official",
  LINE_ROUTES: [{"name":"线路 01","url":"https://n1.75huhu.cc/home/"},{"name":"线路 02","url":"https://n2.75huhu.cc/home/"},{"name":"线路 03","url":"https://n3.75huhu.cc/home/"},{"name":"线路 04","url":"https://n4.75huhu.cc/home/"},{"name":"线路 05","url":"https://n5.75huhu.cc/home/"},{"name":"线路 06","url":"https://n6.75huhu.cc/home/"},{"name":"线路 07","url":"https://n7.75huhu.cc/home/"},{"name":"线路 08","url":"https://n8.75huhu.cc/home/"},{"name":"线路 09","url":"https://n9.75huhu.cc/home/"},{"name":"线路 10","url":"https://n10.75huhu.cc/home/"},{"name":"线路 11","url":"https://n11.75huhu.cc/home/"},{"name":"线路 12","url":"https://n12.75huhu.cc/home/"},{"name":"线路 13","url":"https://n13.75huhu.cc/home/"},{"name":"线路 14","url":"https://n14.75huhu.cc/home/"},{"name":"线路 15","url":"https://n15.75huhu.cc/home/"},{"name":"线路 16","url":"https://n16.75huhu.cc/home/"},{"name":"线路 17","url":"https://n17.75huhu.cc/home/"},{"name":"线路 18","url":"https://n18.75huhu.cc/home/"},{"name":"线路 19","url":"https://n19.75huhu.cc/home/"},{"name":"线路 20","url":"https://n20.75huhu.cc/home/"}],
});

/* 应用跳转记录插件：覆盖全部前台页面，自动采集「进入应用」点击 */
(function () {
  var s = document.createElement('script');
  s.src = '/js/app-jump-tracker.js?v=20261223-app-jump-fix';
  s.async = true;
  (document.head || document.documentElement).appendChild(s);
})();

/* 全站页面体验增强：移动防溢出、图片降级、目录空态 */
(function () {
  var head = document.head || document.documentElement;
  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/css/page-experience.css?v=20261223-notop';
  head.insertBefore(link, head.firstChild);
  var s = document.createElement('script');
  s.src = '/js/page-experience.js?v=vtlazy-20261223-notop';
  s.async = true;
  head.appendChild(s);
})();
