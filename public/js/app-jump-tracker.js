/* 应用跳转记录：全站捕获「进入应用」点击并逐条上报，不影响原有跳转行为 */
(function () {
  'use strict';
  if (window.__APP_JUMP_TRACKER__) return;
  window.__APP_JUMP_TRACKER__ = true;

  var ENDPOINT = '/api/public/app-jump/log';
  var STATIC_EXT = /\.(js|css|map|png|jpe?g|gif|webp|avif|svg|ico|bmp|woff2?|ttf|eot|mp3|wav|ogg|mp4|webm|m3u8|zip|rar|7z|pdf|txt|json|xml|php)(\?|$)/i;
  var IGNORE_PREFIX = /^\/(api|static|admin\d*|control-center|site-admin|install|cron|cc\/|runtime|themes|theme-detail|game-audio|favicon|robots)/i;
  var APP_PATH = /^\/(game-hall|movies|adult|short-videos|canada-trial|lottery|go|home|service-center|activity-hall|trial|games|video|film|hall)(\/|$|\?)/i;
  var VISITOR_KEY = 'kk_app_jump_visitor';

  function visitorKey() {
    try {
      var k = localStorage.getItem(VISITOR_KEY);
      if (k && /^[A-Za-z0-9_-]{8,80}$/.test(k)) return k;
      var rnd = (window.crypto && typeof window.crypto.getRandomValues === 'function')
        ? Array.from(window.crypto.getRandomValues(new Uint8Array(12))).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('')
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
      k = 'v_' + rnd.slice(0, 24);
      localStorage.setItem(VISITOR_KEY, k);
      return k;
    } catch (e) {
      return 'v_' + Math.random().toString(36).slice(2, 18);
    }
  }

  function memberHandle() {
    try {
      var sources = [window.__NAV_MEMBER__, window.NGMember, window.__MEMBER_PROFILE__];
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i];
        var h = s && (s.handle || s.member_handle || (s.profile && s.profile.handle));
        if (typeof h === 'string' && /^p1_[A-Za-z0-9_-]{40,100}$/.test(h)) return h;
      }
      for (var j = 0; j < localStorage.length && j < 30; j++) {
        var key = localStorage.key(j);
        var raw = localStorage.getItem(key);
        if (raw && raw.length < 400) {
          var m = raw.match(/^p1_[A-Za-z0-9_-]{40,100}$/);
          if (m) return m[0];
        }
      }
    } catch (e) { }
    return '';
  }

  function resolveUrl(raw) {
    if (!raw || typeof raw !== 'string') return null;
    raw = raw.trim();
    if (!raw || raw === '#' || /^(javascript|data|mailto|tel):/i.test(raw) || raw.startsWith('//')) return null;
    try {
      var u = new URL(raw, location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u;
    } catch (e) {
      return null;
    }
  }

  function classify(u, typeHint) {
    if (typeHint) return typeHint;
    var path = u.pathname.toLowerCase();
    if (u.origin !== location.origin) return 'link';
    if (path.indexOf('/game-hall') === 0 || path.indexOf('/canada-trial') === 0 || path.indexOf('/trial') === 0) return 'game';
    if (path.indexOf('/movies') === 0 || path.indexOf('/film') === 0) return 'movie';
    if (path.indexOf('/adult') === 0) return 'adult';
    if (path.indexOf('/short-videos') === 0 || path.indexOf('/video') === 0) return 'video';
    return 'site';
  }

  function shouldTrack(u, typeHint) {
    if (!u) return false;
    // 外部应用链接一律计入跳转：注册链接常以 .php 结尾，不能被本站静态资源规则误杀
    if (u.origin !== location.origin) return true;
    if (STATIC_EXT.test(u.pathname)) return false;
    if (IGNORE_PREFIX.test(u.pathname)) return false;
    if (/^\/(api\/public\/app-jump|login|register|logout|member\/auth)/i.test(u.pathname)) return false;
    if (u.pathname === location.pathname && u.search === location.search) return false;
    return APP_PATH.test(u.pathname) || !!typeHint;
  }

  function cleanName(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function pickName(el, u) {
    var res = el.closest('[data-ng-resource-name]');
    if (res && res.getAttribute('data-ng-resource-name')) return cleanName(res.getAttribute('data-ng-resource-name'));
    var aria = el.getAttribute('aria-label') || (el.closest('a') && el.closest('a').getAttribute('aria-label'));
    if (aria) return cleanName(aria.replace(/[，,]?\s*(进入平台|点击进入|进入|立即进入|立即咨询|查看.*)$/i, ''));
    var title = el.getAttribute('title') || (el.closest('a') && el.closest('a').getAttribute('title'));
    if (title) return cleanName(title);
    var img = el.querySelector ? el.querySelector('img[alt]') : null;
    if (img && img.getAttribute('alt')) return cleanName(img.getAttribute('alt'));
    var text = (el.innerText || el.textContent || '').trim();
    if (text && text.length <= 80) return cleanName(text);
    return u.origin === location.origin ? cleanName(u.pathname) : u.host;
  }

  var lastSig = '';
  var lastAt = 0;

  function report(appName, rawUrl, appType, resourceId, el) {
    var u = resolveUrl(rawUrl);
    if (!shouldTrack(u, appType)) return;
    var name = cleanName(appName) || pickName(el || document.body, u);
    var type = classify(u, appType);
    var target = u.href;
    var sig = name + '|' + target;
    var now = Date.now();
    if (sig === lastSig && now - lastAt < 800) return;
    lastSig = sig;
    lastAt = now;

    var payload = {
      app_name: name,
      app_url: target,
      app_type: type,
      resource_id: String(resourceId || '').slice(0, 80),
      page: location.href,
      referer: document.referrer || '',
      entry_host: location.host,
      visitor_key: visitorKey(),
      member_id: memberHandle(),
      screen: (screen.width || 0) + 'x' + (screen.height || 0)
    };
    try {
      var body = JSON.stringify(payload);
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: 'application/json' });
        if (navigator.sendBeacon(ENDPOINT, blob)) return;
      }
      fetch(ENDPOINT, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: body
      }).catch(function () { });
    } catch (e) { }
  }

  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var el = event.target && event.target.closest ? event.target : (event.target && event.target.parentElement);
    if (!el) return;
    if (el.closest('[data-no-jump-log],[data-service-id],.service-item,.ng-support-channel,.ng-age-gate')) return;

    var resource = el.closest('[data-ng-resource-type],[data-ng-resource-id]');
    var link = el.closest('a[href]');
    if (resource) {
      var rUrl = resource.getAttribute('data-ng-resource-url') || (link && link.href) || '';
      var rName = resource.getAttribute('data-ng-resource-name') || (link && pickName(link, resolveUrl(rUrl))) || '';
      var rType = (resource.getAttribute('data-ng-resource-type') || '').slice(0, 40);
      var rId = resource.getAttribute('data-ng-resource-id') || '';
      report(rName, rUrl, rType, rId, resource);
      return;
    }
    if (link) {
      report(pickName(link, resolveUrl(link.href)), link.href, '', '', link);
    }
  }, true);

  var nativeOpen = window.open;
  if (typeof nativeOpen === 'function') {
    window.open = function (url, target, features) {
      try {
        var u = resolveUrl(typeof url === 'string' ? url : '');
        if (u && shouldTrack(u, '') && !/^(about:blank|javascript:)/i.test(String(url))) {
          report(cleanName(u.host), u.href, '', '', document.body);
        }
      } catch (e) { }
      return nativeOpen.apply(window, arguments);
    };
  }
})();
