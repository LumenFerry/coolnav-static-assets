(() => {
  'use strict';
  if (window.__NG_MEMBER_UI__) return;
  window.__NG_MEMBER_UI__ = true;
  let lastToast = { message:'', kind:'', until:0 };

  function toast(message, kind = 'info') {
    if (lastToast.message === message && lastToast.kind === kind && Date.now() < lastToast.until && document.querySelector('.ng-toast')) return;
    lastToast = { message, kind, until:Date.now() + 2400 };
    document.querySelectorAll('.ng-toast').forEach((node) => node.remove());
    const node = document.createElement('div');
    node.className = 'ng-toast ng-toast--' + kind;
    node.setAttribute('role', 'status');
    node.textContent = message;
    document.body.appendChild(node);
    window.setTimeout(() => node.classList.add('show'), 10);
    window.setTimeout(() => { node.classList.remove('show'); window.setTimeout(() => node.remove(), 300); }, 2400);
  }

  function confirmDialog(message, options = {}) {
    if (document.querySelector('.ng-confirm-overlay')) return Promise.resolve(false);
    return new Promise((resolve) => {
      const trigger = document.activeElement;
      const overflow = document.body.style.overflow;
      const overlay = document.createElement('div');
      overlay.className = 'ng-confirm-overlay';
      overlay.innerHTML = `
        <div class="ng-confirm-card" role="dialog" aria-modal="true" aria-labelledby="ng-confirm-title" aria-describedby="ng-confirm-message">
          <strong id="ng-confirm-title">${String(options.title || '确认操作').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]))}</strong>
          <p id="ng-confirm-message">${String(message).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]))}</p>
          <div class="ng-confirm-actions">
            <button type="button" class="ng-confirm-cancel">取消</button>
            <button type="button" class="ng-confirm-ok">确定</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      document.body.style.overflow = 'hidden';
      const finish = (value) => { overlay.remove(); document.body.style.overflow = overflow; if (trigger?.isConnected) trigger.focus({ preventScroll: true }); resolve(value); };
      overlay.querySelector('.ng-confirm-cancel').addEventListener('click', () => finish(false));
      overlay.querySelector('.ng-confirm-ok').addEventListener('click', () => finish(true));
      overlay.addEventListener('click', (event) => { if (event.target === overlay) finish(false); });
      const cancel = overlay.querySelector('.ng-confirm-cancel');
      const confirm = overlay.querySelector('.ng-confirm-ok');
      overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); finish(false); }
        if (event.key === 'Tab' && event.shiftKey && document.activeElement === cancel) { event.preventDefault(); confirm.focus(); }
        else if (event.key === 'Tab' && !event.shiftKey && document.activeElement === confirm) { event.preventDefault(); cancel.focus(); }
      });
      cancel.focus({ preventScroll: true });
    });
  }

  const styles = document.createElement('style');
  styles.textContent = `
    .ng-toast { position:fixed; left:50%; bottom:calc(90px + env(safe-area-inset-bottom)); z-index:9999; padding:10px 18px; color:#fff; font-size:13px; font-weight:800; border-radius:999px; background:rgba(15,30,58,.88); box-shadow:0 10px 26px rgba(15,40,90,.3); opacity:0; transform:translate(-50%,10px); transition:all .25s ease; pointer-events:none; max-width:86vw; }
    .ng-toast.show { opacity:1; transform:translate(-50%,0); }
    .ng-toast--success { background:linear-gradient(110deg,#12a06a,#38c98a); }
    .ng-toast--error { background:linear-gradient(110deg,#e54861,#ff7a90); }
    .ng-confirm-overlay { position:fixed; inset:0; z-index:9985; display:flex; align-items:center; justify-content:center; padding:18px; background:rgba(15,30,58,.5); -webkit-backdrop-filter:blur(6px); backdrop-filter:blur(6px); }
    .ng-confirm-card { width:min(100%,360px); padding:22px 20px; border:1px solid rgba(255,255,255,.72); border-radius:18px; background:var(--card,#fff); box-shadow:0 24px 60px rgba(15,40,90,.35); }
    .ng-confirm-card strong { display:block; color:var(--text,#101828); font-size:16px; font-weight:900; }
    .ng-confirm-card p { margin:8px 0 16px; color:var(--muted,#667085); font-size:13px; line-height:1.6; word-break:break-all; }
    .ng-confirm-actions { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
    .ng-confirm-actions button { min-height:40px; color:#fff; font-size:14px; font-weight:900; border:1px solid rgba(255,255,255,.48); border-radius:12px; cursor:pointer; }
    .ng-confirm-cancel { background:rgba(102,112,133,.85); }
    .ng-confirm-ok { background:linear-gradient(110deg,var(--primary,#2f6bff),var(--accent,#68a4ff)); box-shadow:0 8px 18px rgba(47,123,255,.35); }
  `;
  document.head.appendChild(styles);
  window.NGToast = toast;
  window.NGConfirm = confirmDialog;
})();
