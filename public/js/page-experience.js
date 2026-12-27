/* 全站体验增强层：图片降级与懒加载、目录空态、后台标签降耗 */
(function () {
  'use strict';
  if (window.__NG_PAGE_EXPERIENCE__) return;
  window.__NG_PAGE_EXPERIENCE__ = true;

  var doc = document;
  var root = doc.documentElement;

  function boot() {
    if (!doc.body) return false;

    /* 清理旧版缓存脚本可能残留的回顶按钮 */
    var legacyTops = doc.querySelectorAll('.ng-exp-top, .ng-scroll-top');
    for (var i = 0; i < legacyTops.length; i++) legacyTops[i].remove();

    /* 1. 图片加载失败降级 + 非首屏懒加载 */
    (function images() {
      var handled = new WeakSet();
      function handle(img) {
        if (handled.has(img)) return;
        handled.add(img);
        img.addEventListener('error', function () {
          img.classList.add('ng-exp-broken');
          img.setAttribute('data-ng-broken', '1');
        }, { once: true });
        if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
          img.classList.add('ng-exp-broken');
          img.setAttribute('data-ng-broken', '1');
        }
      }
      function scan() {
        var list = doc.querySelectorAll('img[src]');
        for (var i = 0; i < list.length; i++) {
          var img = list[i];
          handle(img);
          if (i > 2 && img.getBoundingClientRect().top > window.innerHeight * 1.2) {
            img.setAttribute('decoding', 'async');
          }
        }
      }
      if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan, { once: true });
      else scan();
      window.addEventListener('load', scan, { once: true });
    })();

    /* 2. 目录空态：资源为空时给出可操作提示，避免整页空白 */
    (function catalogEmpty() {
      var rootNode = doc.querySelector('[data-catalog-root]');
      if (!rootNode) return;
      setTimeout(function () {
        if (rootNode.querySelector('img, a, article, .uk-card, .ng-exp-empty, [data-catalog-item]')) return;
        if (rootNode.querySelector('.uk-spinner, [aria-busy="true"], [data-loading="1"]')) return;
        var box = doc.createElement('div');
        box.className = 'ng-exp-empty';
        box.innerHTML = '<strong>暂时没有内容</strong>'
          + '<p>该分类尚未添加资源，或数据同步中。可稍后刷新，或返回首页浏览其他频道。</p>'
          + '<div class="ng-exp-empty-actions">'
          + '<button type="button" class="ng-exp-empty-primary" data-ng-exp-reload>刷新重试</button>'
          + '<a href="/">返回首页</a>'
          + '</div>';
        box.querySelector('[data-ng-exp-reload]').addEventListener('click', function () {
          location.reload();
        });
        rootNode.appendChild(box);
      }, 3200);
    })();

    /* 4. 后台标签页降耗：隐藏时暂停 CSS 动画 */
    doc.addEventListener('visibilitychange', function () {
      root.classList.toggle('ng-exp-hidden', doc.hidden);
    });

    return true;
  }

  if (boot()) return;
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    var tries = 0;
    var timer = setInterval(function () {
      if (boot() || ++tries > 100) clearInterval(timer);
    }, 20);
  }
})();
