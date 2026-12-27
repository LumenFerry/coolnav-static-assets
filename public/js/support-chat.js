'use strict';
(() => {
  const THEMES = new Set(['original', 'cosmic', 'aurora', 'particles', 'esports', 'arcade', 'gold', 'botanical', 'porcelain', 'ink', 'pearl', 'ocean']);
  const esc = (value) => String(value || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const artPath = (key) => {
    const selected = THEMES.has(document.documentElement.dataset.uiTheme) ? document.documentElement.dataset.uiTheme : 'original';
    return `/theme-detail/${selected}/icon-${key === 'attach' ? 'upload' : key}.webp?v=ai-b2454ee075f2`;
  };
  const art = (key) => { const src = artPath(key), d = window.NGThemeImages?.describe(src); return `<img data-support-art="${key}" ${d ? `srcset="${d.srcset}" sizes="64px" ` : ""}src="${src}" width="64" height="64" alt="" decoding="async">`; };
  function contactLink(item) {
    for (const raw of [item.url, item.link, item.telegramUrl, item.customerServiceUrl, item.value, item.contact]) {
      try {
        const url = new URL(String(raw || '').trim());
        if (url.username || url.password) continue;
        if (['https:', 'http:', 'tg:', 'mailto:', 'tel:'].includes(url.protocol) || /^wangwang:\/\/opt\?ua=\d+,\d+$/.test(url.href)) return url.href;
      } catch (_) {}
    }
    return '';
  }
  const ENGAGED_KEY = 'ng-support-chat-engaged';

  function unmount() {
    const root = document.querySelector('.ng-support-chat');
    if (!root) return;
    if (typeof root.__ngSupportDestroy === 'function') root.__ngSupportDestroy();
    root.remove();
  }

  function mount(site) {
    if (!site || document.body.classList.contains('ng-fullscreen-experience')) {
      unmount();
      return;
    }
    const existing = document.querySelector('.ng-support-chat');
    if (existing) { existing.__ngSupportUpdate?.(site); return; }
    let currentSite = site;
    // The directory is fleet-wide; only the server-authorized chat capability
    // can create a visitor session or open a live conversation.
    let onlineEnabled = site.supportChatEnabled === true;

    const root = document.createElement('div');
    root.className = 'ng-support-chat';
    root.innerHTML = `
      <button class="ng-support-launcher" type="button" aria-label="联系客服" aria-expanded="false" aria-controls="ng-support-panel">
        <span class="ng-support-launcher__icon" aria-hidden="true">${art('service')}</span>
        <span class="ng-support-launcher__label">联系客服</span>
      </button>
      <section class="ng-support-panel" id="ng-support-panel" role="dialog" aria-modal="false" aria-labelledby="ng-support-title" hidden>
        <header class="ng-support-panel__header">
          <span class="ng-support-panel__avatar" aria-hidden="true">${art('service')}</span>
          <span class="ng-support-panel__heading"><strong id="ng-support-title">联系客服</strong><small>选择适合您的联系方式</small></span>
          <button class="ng-support-panel__close ng-ai-close" type="button" aria-label="关闭客服面板">×</button>
        </header>
        <div class="ng-support-directory"><p class="ng-support-directory__intro">很高兴为您服务</p><div class="ng-support-channels"></div><p class="ng-support-directory__note" role="status">请勿向任何人提供密码或验证码</p></div>
        <div class="ng-support-conversation" hidden>
        <button class="ng-support-back" type="button">全部客服</button>
        <div class="ng-support-messages" role="log" aria-live="polite" aria-relevant="additions text"></div>
        <p class="ng-support-status" role="status">打开后即可发送消息</p>
        <div class="ng-support-file" hidden><span></span><button class="ng-ai-close" type="button" aria-label="移除附件">×</button></div>
        <form class="ng-support-composer">
          <button class="ng-support-attach" type="button" title="发送图片或视频" aria-label="选择图片或视频">
            <span aria-hidden="true">${art('attach')}</span>
          </button>
          <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" hidden>
          <textarea rows="1" maxlength="1000" placeholder="请输入消息…" aria-label="客服消息"></textarea>
          <button class="ng-support-send" type="submit" aria-label="发送消息">${art('telegram')}</button>
        </form>
        <p class="ng-support-hint">可发送文字、图片和视频</p>
        </div>
      </section>`;
    document.body.appendChild(root);

    const launcher = root.querySelector('.ng-support-launcher');
    const panel = root.querySelector('.ng-support-panel');
    const closeButton = root.querySelector('.ng-support-panel__close');
    const messages = root.querySelector('.ng-support-messages');
    const status = root.querySelector('.ng-support-status');
    const composer = root.querySelector('.ng-support-composer');
    const textarea = root.querySelector('textarea');
    const fileInput = root.querySelector('input[type="file"]');
    root.querySelector('.ng-support-attach').addEventListener('click', () => { if (!fileInput.disabled) fileInput.click(); });
    const fileRow = root.querySelector('.ng-support-file');
    const fileName = fileRow.querySelector('span');
    const removeFile = fileRow.querySelector('button');
    const sendButton = root.querySelector('.ng-support-send');
    const directory = root.querySelector('.ng-support-directory');
    const conversation = root.querySelector('.ng-support-conversation');
    const title = root.querySelector('#ng-support-title');
    const subtitle = root.querySelector('.ng-support-panel__heading small');
    const channels = root.querySelector('.ng-support-channels');
    let directoryMarkup = null;
    const renderDirectory = (config) => {
      const items = window.NGAppShell?.orderServices?.(config) || [];
      const count = items.length + Number(onlineEnabled);
      directory.querySelector('.ng-support-directory__intro').textContent = count ? `全部 ${count} 个客服渠道` : '暂无客服配置，请留意官方通知';
      const online = onlineEnabled ? `<button class="ng-support-channel ng-support-channel--chat" type="button" data-support-online><span class="ng-support-channel__art">${art('service')}</span><span class="ng-support-channel__text"><strong>在线客服</strong><small>无需跳转，直接在这里聊天</small></span><span class="ng-support-channel__action">开始聊天</span></button>` : '';
      const markup = online + items.map((item, i) => {
        const name = String(item.name || item.title || item.label || `客服 ${i + 1}`);
        const link = contactLink(item);
        const account = String(item.copyText || item.account || item.username || item.contact || item.value || link || '');
        const displayContact = String(item.contact || item.account || item.username || item.value || item.copyText || link || '').trim();
        const presence = ['online', 'away', 'offline'].includes(item.onlineStatus) ? item.onlineStatus : 'unknown';
        const label = ({ online: '在线', away: '暂离', offline: '离线' })[presence] || '状态以回复为准';
        const description = String(item.description || item.subtitle || item.remark || '').trim();
        const showDescription = description && description !== displayContact && !/^(?:在线|暂离|离线|联系方式)$/.test(description);
        const key = /^(?:tg:|https?:\/\/(?:www\.)?t\.me\/)/i.test(link) ? 'telegram' : 'service';
        const logo = String(item.logo || '');
        let image = art(key);
        if (logo) try { const url = new URL(logo, location.origin); if (/^https?:$/.test(url.protocol) && !url.username && !url.password && !url.pathname.endsWith('/ng50-service.webp')) image = `<img data-support-logo src="${esc(url.href)}" alt="" width="48" height="48" decoding="async">`; } catch (_) {}
        const content = `<span class="ng-support-channel__art">${image}</span><span class="ng-support-channel__text"><strong>${esc(name)}<span class="ng-support-channel__presence is-${presence}" role="img" aria-label="${esc(label)}" title="${esc(label)}"></span></strong>${displayContact ? `<small class="ng-support-channel__contact">${esc(displayContact)}</small>` : !showDescription ? '<small>未配置联系方式</small>' : ''}${showDescription ? `<small class="ng-support-channel__description">${esc(description)}</small>` : ''}</span><span class="ng-support-channel__action">${link ? '咨询' : account ? '复制' : '未配置'}</span>`;
        return link ? `<a class="ng-support-channel" href="${esc(link)}"${/^https?:/.test(link) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${content}</a>` : `<button class="ng-support-channel" type="button" data-support-copy="${esc(account)}"${account ? '' : ' disabled'}>${content}</button>`;
      }).join('');
      if (markup !== directoryMarkup) { directoryMarkup = markup; channels.innerHTML = markup; }
    };
    renderDirectory(site);
    const refreshArt = () => root.querySelectorAll('[data-support-art]').forEach(img => { const src = artPath(img.dataset.supportArt); if (window.NGResponsiveImages) window.NGResponsiveImages.apply(img, src, '64px'); else if (img.getAttribute('src') !== src) img.src = src; });
    const themeObserver = new MutationObserver(refreshArt);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui-theme', 'data-theme'] });
    root.addEventListener('error', (event) => {
      if (event.target.matches?.('[data-support-art]') && event.target.hasAttribute('srcset')) { const img = event.target; img.removeAttribute('srcset'); img.removeAttribute('sizes'); img.src = img.getAttribute('src'); return; }
      if (event.target.matches?.('[data-support-logo]')) event.target.parentElement.innerHTML = art('service');
    }, true);
    const seen = new Set();
    let csrf = '';
    let source = null;
    let loading = null;
    let sessionAbort = null;
    let sessionEpoch = 0;
    let reconnectTimer = 0;
    let audioContext = null;
    let preparedFile = null;
    let preparingFile = null;
    let fileSelection = 0;
    let destroyed = false;
    let pageDetached = false;
    let pendingClientMessageId = '';

    const memberToken = () => String(window.NGMember?.getToken?.() || '');
    const authHeaders = () => {
      const token = memberToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    };
    const newClientMessageId = () => {
      if (window.crypto?.randomUUID) return window.crypto.randomUUID().replace(/-/g, '');
      const bytes = new Uint8Array(18);
      window.crypto?.getRandomValues?.(bytes);
      const random = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
      return `${Date.now().toString(36)}${random || Math.random().toString(36).slice(2)}`.slice(0, 64);
    };

    const wasEngaged = () => {
      try { return sessionStorage.getItem(ENGAGED_KEY) === '1'; } catch (_) { return false; }
    };
    const markEngaged = () => {
      try { sessionStorage.setItem(ENGAGED_KEY, '1'); } catch (_) {}
    };

    const setStatus = (message, tone = '') => {
      status.textContent = message || '';
      status.dataset.tone = tone;
    };
    const setBusy = (busy) => {
      composer.setAttribute('aria-busy', String(Boolean(busy)));
      textarea.disabled = Boolean(busy) || !onlineEnabled;
      fileInput.disabled = Boolean(busy) || !onlineEnabled;
      root.querySelector('.ng-support-attach').disabled = Boolean(busy) || !onlineEnabled;
      sendButton.disabled = Boolean(busy) || !onlineEnabled;
    };
    const formatTime = (value) => {
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
    };
    const formatBytes = (bytes) => `${Math.max(0.1, Number(bytes || 0) / 1024 / 1024).toFixed(1)}MB`;
    const unlockReplySound = () => {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      try {
        if (!audioContext) audioContext = new AudioContext();
        if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
      } catch (_) {}
    };
    const playReplySound = () => {
      if (!audioContext) return;
      const chime = () => {
        if (!audioContext || audioContext.state !== 'running') return;
        const startedAt = audioContext.currentTime;
        const gain = audioContext.createGain();
        gain.gain.setValueAtTime(0.0001, startedAt);
        gain.gain.exponentialRampToValueAtTime(0.16, startedAt + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, startedAt + 0.48);
        gain.connect(audioContext.destination);
        [740, 988].forEach((frequency, index) => {
          const oscillator = audioContext.createOscillator();
          oscillator.type = 'sine'; oscillator.frequency.value = frequency;
          oscillator.connect(gain);
          oscillator.start(startedAt + index * 0.1);
          oscillator.stop(startedAt + 0.5);
        });
      };
      if (audioContext.state === 'suspended') audioContext.resume().then(chime).catch(() => {});
      else chime();
    };
    const renderMessage = (message, notifyAgent = false) => {
      if (!message?.id || seen.has(message.id)) return false;
      seen.add(message.id);
      const item = document.createElement('article');
      item.className = `ng-support-message ng-support-message--${message.direction === 'agent' ? 'agent' : 'visitor'}`;
      const bubble = document.createElement('div');
      bubble.className = 'ng-support-message__bubble';
      if (message.origin === 'ai') {
        const label = document.createElement('span');
        label.className = 'ng-support-message__origin';
        label.textContent = '智能客服';
        item.appendChild(label);
      }
      if (message.mediaUrl && message.kind === 'photo') {
        const image = document.createElement('img');
        image.src = message.mediaUrl;
        image.alt = message.direction === 'agent' ? '客服发送的图片' : '您发送的图片';
        image.loading = 'eager'; image.decoding = 'async';
        bubble.appendChild(image);
      } else if (message.mediaUrl && ['video', 'animation'].includes(message.kind)) {
        const video = document.createElement('video');
        video.src = message.mediaUrl; video.controls = true; video.preload = 'metadata'; video.playsInline = true;
        video.setAttribute('aria-label', message.direction === 'agent' ? '客服发送的视频' : '您发送的视频');
        bubble.appendChild(video);
      } else if (message.mediaUrl && ['audio', 'voice'].includes(message.kind)) {
        const audio = document.createElement('audio');
        audio.src = message.mediaUrl; audio.controls = true; audio.preload = 'metadata';
        audio.setAttribute('aria-label', message.direction === 'agent' ? '客服发送的音频' : '您发送的音频');
        bubble.appendChild(audio);
      } else if (message.mediaUrl && message.kind === 'document') {
        const download = document.createElement('a');
        download.href = message.mediaUrl; download.textContent = '下载客服文件'; download.rel = 'noopener';
        bubble.appendChild(download);
      }
      if (message.text) {
        const text = document.createElement('p'); text.textContent = message.text; bubble.appendChild(text);
      }
      const meta = document.createElement('time'); meta.dateTime = String(message.createdAt || ''); meta.textContent = formatTime(message.createdAt);
      item.append(bubble, meta); messages.appendChild(item);
      messages.scrollTop = messages.scrollHeight;
      if (notifyAgent && message.direction === 'agent') playReplySound();
      return true;
    };
    const closeStream = () => {
      if (source) source.close();
      source = null;
      window.clearTimeout(reconnectTimer);
      reconnectTimer = 0;
    };
    const connectStream = () => {
      if (destroyed || pageDetached || !onlineEnabled || source || !csrf) return;
      source = new EventSource('/api/public/support/stream');
      source.addEventListener('message', (event) => {
        try { renderMessage(JSON.parse(event.data), true); setStatus('客服在线', 'success'); } catch (_) {}
      });
      source.addEventListener('disabled', () => {
        try { sessionStorage.removeItem(ENGAGED_KEY); } catch (_) {}
        unavailable();
      });
      source.onerror = () => {
        closeStream();
        if (!destroyed && !pageDetached && onlineEnabled && csrf) {
          setStatus('正在重新连接…');
          reconnectTimer = window.setTimeout(() => ensureSession(true, true).catch(() => {}), 3000);
        }
      };
    };
    const unavailable = () => {
      onlineEnabled = false;
      sessionEpoch += 1; sessionAbort?.abort(); sessionAbort = null;
      closeStream(); csrf = ''; loading = null; pendingClientMessageId = '';
      fileSelection += 1; preparedFile = null; preparingFile = null;
      fileInput.value = ''; fileName.textContent = ''; fileRow.hidden = true;
      textarea.value = ''; seen.clear(); messages.replaceChildren(); setBusy(false);
      try { sessionStorage.removeItem(ENGAGED_KEY); } catch (_) {}
      renderDirectory(currentSite);
      if (!conversation.hidden) showDirectory();
      directory.querySelector('[role="status"]').textContent = '在线客服当前不可用，请选择其他联系方式';
    };
    const responseMessage = async (response, fallback) => {
      const body = await response.json().catch(() => ({}));
      return String(body?.message || fallback);
    };
    const ensureSession = (refresh = false, notifyNew = false) => {
      if (destroyed || pageDetached || !onlineEnabled) return Promise.reject(new Error('unavailable'));
      if (csrf && !refresh) { connectStream(); return Promise.resolve(); }
      if (loading) return loading;
      const epoch = sessionEpoch;
      const controller = new AbortController();
      sessionAbort = controller;
      setStatus('正在连接客服…');
      loading = fetch('/api/public/support/session', { credentials: 'same-origin', headers: { Accept: 'application/json', ...authHeaders() }, cache: 'no-store', signal: controller.signal })
        .then(async (response) => {
          if (epoch !== sessionEpoch) throw new DOMException('客服身份已变化', 'AbortError');
          if (!response.ok) {
            if (response.status === 404) unavailable();
            throw new Error(await responseMessage(response, '在线客服暂不可用'));
          }
          const payload = await response.json();
          csrf = String(payload.csrfToken || '');
          if (!/^[a-f0-9]{64}$/.test(csrf)) throw new Error('客服会话初始化失败');
          (Array.isArray(payload.messages) ? payload.messages : []).forEach((message) => renderMessage(message, refresh && notifyNew));
          setStatus('客服在线', 'success');
          connectStream();
        })
        .catch((error) => {
          if (error?.name === 'AbortError' || epoch !== sessionEpoch) return;
          if (!destroyed) setStatus(error.message || '在线客服暂不可用', 'error');
          throw error;
        })
        .finally(() => {
          if (epoch === sessionEpoch) loading = null;
          if (sessionAbort === controller) sessionAbort = null;
        });
      return loading;
    };
    const setOpen = (open) => {
      panel.hidden = !open;
      launcher.setAttribute('aria-expanded', String(open));
      root.classList.toggle('is-open', open);
      if (open) showDirectory();
      else launcher.focus({ preventScroll: true });
    };
    const showDirectory = () => {
      directory.hidden = false; conversation.hidden = true; panel.dataset.view = 'directory';
      title.textContent = '联系客服'; subtitle.textContent = '选择适合您的联系方式';
      (channels.querySelector('[data-support-online], a, button:not(:disabled)') || closeButton).focus({ preventScroll: true });
    };
    launcher.addEventListener('click', () => { if (onlineEnabled) unlockReplySound(); setOpen(panel.hidden); });
    root.querySelector('.ng-support-back').addEventListener('click', showDirectory);
    channels.addEventListener('click', async (event) => {
      if (event.target.closest('[data-support-online]')) {
        if (!onlineEnabled || destroyed) return;
        directory.hidden = true; conversation.hidden = false; panel.dataset.view = 'conversation';
        title.textContent = '在线客服'; subtitle.textContent = '文字 · 图片 · 视频';
        markEngaged(); unlockReplySound(); ensureSession().catch(() => {});
        textarea.focus({ preventScroll: true });
      }
      const copy = event.target.closest('[data-support-copy]');
      if (copy?.dataset.supportCopy) {
        try { await navigator.clipboard.writeText(copy.dataset.supportCopy); directory.querySelector('[role="status"]').textContent = '联系方式已复制'; }
        catch (_) { directory.querySelector('[role="status"]').textContent = `请手动复制：${copy.dataset.supportCopy}`; }
      }
    });
    closeButton.addEventListener('click', () => setOpen(false));
    removeFile.addEventListener('click', () => {
      fileSelection += 1; preparedFile = null; preparingFile = null;
      fileInput.value = ''; fileName.textContent = ''; fileRow.hidden = true;
    });
    const imageBitmap = async (file) => {
      if (typeof createImageBitmap === 'function') {
        let bitmap;
        try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
        catch (_) { bitmap = await createImageBitmap(file); }
        return { source: bitmap, width: bitmap.width, height: bitmap.height, dispose: () => bitmap.close() };
      }
      const url = URL.createObjectURL(file);
      try {
        const image = new Image();
        image.decoding = 'async'; image.src = url;
        await image.decode();
        return { source: image, width: image.naturalWidth, height: image.naturalHeight, dispose: () => URL.revokeObjectURL(url) };
      } catch (error) {
        URL.revokeObjectURL(url); throw error;
      }
    };
    const hasAsciiChunk = (bytes, text) => {
      const code = Array.from(text, (character) => character.charCodeAt(0));
      for (let index = 0; index <= bytes.length - code.length; index += 1) {
        if (code.every((value, offset) => bytes[index + offset] === value)) return true;
      }
      return false;
    };
    const isAnimatedImage = async (file) => {
      if (!['image/png', 'image/webp'].includes(file.type)) return false;
      const bytes = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
      return file.type === 'image/png' ? hasAsciiChunk(bytes, 'acTL') : hasAsciiChunk(bytes, 'ANIM');
    };
    const optimizeImage = async (file) => {
      if (!/^image\/(?:jpeg|png|webp)$/.test(file.type) || file.size < 640 * 1024) return file;
      if (await isAnimatedImage(file)) return file;
      const decoded = await imageBitmap(file);
      try {
        const maxEdge = 1600;
        const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
        const width = Math.max(1, Math.round(decoded.width * scale));
        const height = Math.max(1, Math.round(decoded.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d', { alpha: true });
        if (!context) return file;
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
        context.drawImage(decoded.source, 0, 0, width, height);
        const outputType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, outputType, outputType === 'image/jpeg' ? 0.8 : 0.82));
        canvas.width = 1; canvas.height = 1;
        if (!blob || blob.type !== outputType || blob.size >= file.size * 0.9) return file;
        const extension = outputType === 'image/jpeg' ? '.jpg' : '.webp';
        const name = String(file.name || 'support-image').replace(/\.[^.]+$/, '') + extension;
        return new File([blob], name, { type: outputType, lastModified: Date.now() });
      } finally { decoded.dispose(); }
    };
    fileInput.addEventListener('change', () => {
      if (!onlineEnabled || destroyed) return;
      pendingClientMessageId = '';
      const file = fileInput.files?.[0];
      const selection = ++fileSelection;
      preparedFile = null; preparingFile = null;
      if (!file) { fileRow.hidden = true; return; }
      const max = file.type.startsWith('image/') ? 8 * 1024 * 1024 : 25 * 1024 * 1024;
      if (file.size > max) {
        setStatus(file.type.startsWith('image/') ? '图片不能超过 8MB' : '视频不能超过 25MB', 'error');
        fileInput.value = ''; fileRow.hidden = true; return;
      }
      fileName.textContent = file.name; fileRow.hidden = false; setStatus('附件已选择');
      if (file.type.startsWith('image/') && file.size >= 640 * 1024) {
        fileName.textContent = `${file.name} · 正在优化`;
        setStatus('正在优化图片以加快发送…');
        preparingFile = optimizeImage(file).catch(() => file).then((result) => {
          if (selection !== fileSelection) return file;
          preparedFile = result;
          fileName.textContent = result === file ? file.name : `${result.name} · ${formatBytes(result.size)}`;
          setStatus(result === file ? '附件已选择' : `图片已优化：${formatBytes(file.size)} → ${formatBytes(result.size)}`, 'success');
          return result;
        });
      } else preparedFile = file;
    });
    composer.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!onlineEnabled || destroyed) return;
      const epoch = sessionEpoch;
      const text = textarea.value.trim();
      let file = fileInput.files?.[0];
      if (!text && !file) { setStatus('请输入消息或选择附件', 'error'); return; }
      try {
        await ensureSession();
        if (!onlineEnabled || destroyed || epoch !== sessionEpoch) return;
        setBusy(true); unlockReplySound();
        if (file && preparingFile) { setStatus('正在完成图片优化…'); file = await preparingFile; }
        else if (file && preparedFile) file = preparedFile;
        if (!onlineEnabled || destroyed || epoch !== sessionEpoch) return;
        setStatus('正在发送…');
        pendingClientMessageId ||= newClientMessageId();
        let response;
        if (file) {
          const form = new FormData(); form.set('file', file); form.set('clientMessageId', pendingClientMessageId); if (text) form.set('caption', text.slice(0, 500));
          response = await fetch('/api/public/support/media', { method: 'POST', credentials: 'same-origin', headers: { 'X-Support-CSRF': csrf, ...authHeaders() }, body: form });
        } else {
          response = await fetch('/api/public/support/messages', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Support-CSRF': csrf, ...authHeaders() }, body: JSON.stringify({ text, clientMessageId: pendingClientMessageId }) });
        }
        if (!response.ok) { pendingClientMessageId = ''; throw new Error(await responseMessage(response, '消息发送失败')); }
        const payload = await response.json();
        if (!onlineEnabled || destroyed || epoch !== sessionEpoch) return;
        renderMessage(payload.message);
        pendingClientMessageId = '';
        fileSelection += 1; preparedFile = null; preparingFile = null;
        textarea.value = ''; fileInput.value = ''; fileName.textContent = ''; fileRow.hidden = true;
        setStatus('已发送', 'success');
      } catch (error) { if (onlineEnabled && !destroyed && epoch === sessionEpoch) setStatus(error.message || '消息发送失败，请稍后再试', 'error'); }
      finally { if (epoch === sessionEpoch) setBusy(false); if (onlineEnabled && !destroyed && !conversation.hidden) textarea.focus({ preventScroll: true }); }
    });
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); composer.requestSubmit(); }
    });
    textarea.addEventListener('input', () => { pendingClientMessageId = ''; });
    const onUserGesture = () => { if (onlineEnabled && wasEngaged()) unlockReplySound(); };
    const onKeyDown = (event) => { onUserGesture(); if (event.key === 'Escape' && !panel.hidden) setOpen(false); };
    const onVisibility = () => { if (onlineEnabled && !document.hidden && csrf && !source) ensureSession(true, true).catch(() => {}); };
    const onPageHide = () => {
      pageDetached = true;
      sessionEpoch += 1; sessionAbort?.abort(); sessionAbort = null; loading = null;
      closeStream();
    };
    const onPageShow = event => { if (event.persisted && !destroyed) { pageDetached = false; onVisibility(); } };
    const onMemberChange = () => {
      if (destroyed) return;
      sessionEpoch += 1; sessionAbort?.abort(); sessionAbort = null;
      closeStream(); csrf = ''; loading = null; pendingClientMessageId = '';
      seen.clear(); messages.replaceChildren();
      if (onlineEnabled && wasEngaged()) ensureSession(true, true).catch(() => {});
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onUserGesture, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('ng-member-change', onMemberChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    root.__ngSupportUpdate = (config) => {
      currentSite = config;
      const enabled = config?.supportChatEnabled === true;
      if (onlineEnabled && !enabled) unavailable();
      else if (enabled !== onlineEnabled) { onlineEnabled = enabled; setBusy(false); }
      renderDirectory(config);
      directory.querySelector('[role="status"]').textContent = '请勿向任何人提供密码或验证码';
    };
    setBusy(false);
    if (onlineEnabled && wasEngaged()) { unlockReplySound(); ensureSession().catch(() => {}); }
    root.__ngSupportDestroy = () => {
      destroyed = true; sessionEpoch += 1; sessionAbort?.abort(); sessionAbort = null; closeStream();
      themeObserver.disconnect();
      if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(() => {});
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onUserGesture);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('ng-member-change', onMemberChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }

  window.NGSupportChat = Object.freeze({ mount, unmount });
})();
