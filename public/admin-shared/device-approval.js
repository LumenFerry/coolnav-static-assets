/* 管理员专用审批：短期凭证只留在本次调用闭包，不写入浏览器存储。 */
(function () {
  'use strict';
  var busy = false;
  function run(options) {
    if (busy) return Promise.reject(new Error('设备审批正在进行'));
    busy = true;
    return new Promise(function (resolve, reject) {
      var previous = document.activeElement;
      var dialog = document.createElement('dialog');
      dialog.className = 'ng-device-dialog';
      dialog.setAttribute('aria-labelledby', 'ng-device-title');
      var form = document.createElement('form');
      var title = document.createElement('h2'); title.id = 'ng-device-title'; title.textContent = '授权当前管理浏览器';
      var intro = document.createElement('p'); intro.textContent = '账号验证已通过。请向创建人申请本次设备审批码，未经批准不会进入后台。';
      var labelText = document.createElement('label'); labelText.textContent = '浏览器备注';
      var label = document.createElement('input'); label.type = 'text'; label.maxLength = 64; label.required = true; label.value = '管理浏览器'; label.autocomplete = 'off'; labelText.appendChild(label);
      var codeText = document.createElement('label'); codeText.textContent = '6 位审批码'; codeText.hidden = true;
      var code = document.createElement('input'); code.type = 'text'; code.inputMode = 'numeric'; code.autocomplete = 'one-time-code'; code.maxLength = 6; code.pattern = '[0-9]{6}'; codeText.appendChild(code);
      var status = document.createElement('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
      var actions = document.createElement('div'); actions.className = 'ng-device-actions';
      var cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消';
      var submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = '发送审批申请';
      actions.append(cancel, submit); form.append(title, intro, labelText, codeText, status, actions); dialog.appendChild(form); document.body.appendChild(dialog);
      var pending = null, working = false, settled = false, expiresAt = Date.now() + Math.min(300, options.expiresIn) * 1000;
      function finish(error, value) {
        if (settled) return; settled = true; clearInterval(timer); dialog.close(); dialog.remove(); busy = false;
        if (previous && previous.isConnected) previous.focus();
        if (error) reject(error); else resolve(value);
      }
      function abort() { finish(new Error('已取消设备审批，尚未登录后台')); }
      cancel.addEventListener('click', abort);
      dialog.addEventListener('cancel', function (event) { event.preventDefault(); abort(); });
      var timer = setInterval(function () {
        if (Date.now() >= expiresAt) finish(new Error('设备审批已过期，请重新登录申请'));
      }, 1000);
      form.addEventListener('submit', async function (event) {
        event.preventDefault(); if (working || settled || !form.reportValidity()) return;
        working = true; submit.disabled = true; label.disabled = true; code.disabled = true;
        try {
          if (!pending) {
            pending = await options.request('bind-request', { label: label.value.trim() });
            if (settled) return;
            if (pending.status !== 'ALREADY_BOUND') {
              if (typeof pending.requestId !== 'string' || !Number.isFinite(pending.expiresIn)) throw new Error('审批响应异常');
              expiresAt = Math.min(expiresAt, Date.now() + pending.expiresIn * 1000);
              codeText.hidden = false; code.required = true; code.disabled = false;
              status.textContent = '审批码已发送至创建人私聊。输错一次即作废，请确认后填写。';
              submit.textContent = '确认授权并登录'; code.focus(); return;
            }
          } else {
            await options.request('bind-confirm', { requestId: pending.requestId, code: code.value });
            if (settled) return;
          }
          var result = await options.request('complete', {});
          if (!settled) finish(null, result);
        } catch (error) { if (!settled) finish(error); }
        finally { working = false; if (!settled) { submit.disabled = false; code.disabled = false; } }
      });
      // 原生模态框提供焦点圈定与背景隔离；不改变原登录页布局和主题。
      if (typeof dialog.showModal !== 'function') { finish(new Error('当前浏览器不支持安全审批窗口，请更新浏览器')); return; }
      dialog.showModal(); label.focus(); label.select();
    });
  }
  window.NGDeviceApproval = { run: run };
})();
