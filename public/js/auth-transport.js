/* Bearer/session transport. Device signatures are disabled in this release. */
(() => {
  'use strict';
  if (window.NGAuthTransport) return;
  const originalFetch = window.fetch.bind(window);
  const encoder = new TextEncoder();
  const streams = new Map();
  const DEVICE_PROOF_ENABLED = false;
  let keyPromise;
  let clock, clockPromise, nextClockAttempt = -Infinity;
  const monotonic = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  function clockFresh() {
    if (!clock) return false;
    const elapsed = monotonic() - clock.at;
    // Wall-clock jumps and sleep (including browsers whose monotonic clock
    // pauses in sleep) require fresh server time, never a wider proof window.
    return elapsed >= 0 && elapsed < 300000 && Math.abs(Date.now() - clock.wall - elapsed) < 5000;
  }
  async function syncClock(force = false) {
    if (clockPromise) return clockPromise;
    if (!force && (clockFresh() || monotonic() < nextClockAttempt)) return;
    clockPromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const started = monotonic();
      try {
        const response = await originalFetch(new URL('/api/public/auth-clock', location.origin), {
          headers: { Accept: 'application/json' }, credentials: 'omit',
          cache: 'no-store', redirect: 'error', signal: controller.signal,
        });
        const data = response.ok ? await response.json() : null;
        const ended = monotonic(), elapsed = ended - started;
        if (!Number.isSafeInteger(data?.serverTime) || data.serverTime < 1577836800000
          || data.serverTime > 4102444800000 || elapsed < 0 || elapsed > 5000) return;
        clock = { server: data.serverTime + elapsed / 2, at: ended, wall: Date.now() };
      } catch { /* No authority is granted on failure; the signed request must still verify. */ }
      finally { clearTimeout(timer); nextClockAttempt = clockFresh() ? -Infinity : monotonic() + 10000; }
    })().finally(() => { clockPromise = null; });
    return clockPromise;
  }
  const proofTime = () => clockFresh() ? Math.round(clock.server + monotonic() - clock.at) : Date.now();
  const messages = Object.freeze({
    AUTH_REQUIRED:'请先登录', TOKEN_INVALID:'登录凭证无效，请重新登录。',
    SESSION_EXPIRED:'登录已过期，请重新登录。',
    SESSION_REPLACED:'您的账户已在其他设备登录，当前登录已失效，请重新登录。',
    SESSION_REVOKED:'当前登录已退出或被撤销，请重新登录。',
    ACCOUNT_DISABLED:'账户已停用，请联系管理员。',
    CREDENTIALS_CHANGED:'账户安全设置已更新，请重新登录。',
    DEVICE_CONTEXT_CHANGED:'浏览器安全信息发生变化，请在当前浏览器重新登录。',
    DEVICE_KEY_MISMATCH:'设备凭证不属于当前浏览器，请在当前浏览器重新登录。',
    DEVICE_NOT_REGISTERED:'此管理浏览器尚未授权，请重新登录并完成审批。',
    DEVICE_REVOKED:'此管理浏览器授权已撤销，请联系管理员。',
    DEVICE_EXPIRED:'此管理浏览器已超过 90 天未使用，请联系管理员。',
    DEVICE_MISMATCH:'设备凭证与当前管理账号不符。',
  });
  const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
    : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
      : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  function b64(bytes) {
    return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  }
  const hash = async value => b64(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  const encode = value => b64(encoder.encode(JSON.stringify(value)));

  async function multipartHash(form) {
    const fieldNames = new Map(), files = [];
    const chunkBytes = 1024 * 1024;
    let bytes = 0;
    for (const [name, value] of form.entries()) {
      if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(name) || ['constructor', 'prototype', '__proto__'].includes(name)) throw new Error('上传字段无效');
      if (typeof value === 'string') {
        // FormData serialization normalizes text-field line endings to CRLF.
        const text = value.replace(/\r\n|\r|\n/g, '\r\n');
        const values = fieldNames.get(name) || [];
        if (encoder.encode(text).length > 4096 || values.length >= 10) throw new Error('上传字段过长');
        values.push(text); fieldNames.set(name, values);
      } else {
        bytes += value.size;
        if (bytes > 150 * chunkBytes || files.length >= 11) throw new Error('上传文件过大或数量过多');
        const digests = [];
        for (let offset = 0; offset < value.size; offset += chunkBytes) {
          const chunk = await value.slice(offset, offset + chunkBytes).arrayBuffer();
          digests.push(b64(await crypto.subtle.digest('SHA-256', chunk)));
        }
        files.push([name, value.type.toLowerCase() || 'application/octet-stream', value.size, digests]);
      }
    }
    if (fieldNames.size > 10) throw new Error('上传字段过多');
    const fields = [...fieldNames.keys()].sort().map(name => [name, fieldNames.get(name)]);
    files.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    return 'multipart-v1:' + await hash(JSON.stringify([fields, files]));
  }

  function openKeys() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('ng-device-proof-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('keys');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('浏览器安全存储不可用，请允许本站存储后登录'));
      request.onblocked = () => reject(new Error('安全存储正在升级，请关闭其他本站页面后重试'));
    });
  }
  async function loadKey() {
    if (!window.isSecureContext || !crypto?.subtle || !window.indexedDB) throw new Error('请使用支持安全存储的浏览器，通过 HTTPS 登录');
    const db = await openKeys();
    try {
      const existing = await new Promise((resolve, reject) => {
        const tx = db.transaction('keys', 'readonly'), request = tx.objectStore('keys').get('active');
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      let pair = existing;
      if (!pair) {
        const candidate = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        // The read/write transaction serializes simultaneous first logins in
        // different tabs. Never overwrite a key created by another tab.
        pair = await new Promise((resolve, reject) => {
          const tx = db.transaction('keys', 'readwrite'), store = tx.objectStore('keys');
          let selected;
          const request = store.get('active');
          request.onsuccess = () => { selected = request.result || candidate; if (!request.result) store.put(selected, 'active'); };
          tx.oncomplete = () => resolve(selected); tx.onerror = tx.onabort = () => reject(tx.error || new Error('安全密钥保存失败'));
        });
      }
      if (!pair?.privateKey || pair.privateKey.extractable || pair.privateKey.algorithm.name !== 'ECDSA') throw new Error('设备安全密钥不可用，请清理本站数据后重新登录');
      const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const jwk = { crv: exported.crv, kty: exported.kty, x: exported.x, y: exported.y };
      return { pair, jwk, jkt: await hash(canonical(jwk)) };
    } finally { db.close(); }
  }
  function key() {
    if (!keyPromise) keyPromise = loadKey().catch(error => { keyPromise = null; throw error; });
    return keyPromise;
  }
  function revoke(token, code = 'SESSION_REVOKED') {
    if (token && Object.hasOwn(messages,code)) window.dispatchEvent(new CustomEvent('ng-session-revoked', { detail: { token, code, message:messages[code] } }));
  }
  function edgeVerificationError() {
    const error = new Error('CDN 安全验证暂未完成，请刷新页面后重试；登录状态未清除，提交操作未自动重发。');
    error.code = 'CDN_VERIFICATION_REQUIRED';
    error.status = 503;
    error.noAutomaticRetry = true;
    return error;
  }
  function checkedEdgeUrl(original, resolved) {
    const next = new URL(resolved);
    if (next.origin !== original.origin || next.pathname !== original.pathname || next.username || next.password || next.hash) throw edgeVerificationError();
    const before = new URLSearchParams(original.search), after = new URLSearchParams(next.search);
    const checks = after.getAll('__ge_cc');
    if (checks.length > 1 || checks.some(value => !/^\d{10,13}@\d{1,10}@[a-f0-9]{32,64}$/i.test(value))) throw edgeVerificationError();
    before.delete('__ge_cc'); after.delete('__ge_cc');
    if (before.toString() !== after.toString()) throw edgeVerificationError();
    return next;
  }
  async function bearerFetch(request, headers) {
    // Same-origin cookies carry the CDN's own verification, never API identity.
    // API authentication remains the explicit Bearer header; no foreign hop
    // may receive it, and writes are never redirected or replayed.
    const options = { headers, credentials: 'same-origin', mode: 'same-origin', redirect: 'manual' };
    const retry = ['GET', 'HEAD'].includes(request.method) ? request.clone() : null;
    const response = await originalFetch(new Request(request, options));
    if (response.type !== 'opaqueredirect' && ![301,302,303,307,308].includes(response.status)) return response;
    const url = new URL(request.url);
    if (!retry || [...url.searchParams.keys()].some(name => /token|password|secret|authorization|signature|api.?key/i.test(name))) throw edgeVerificationError();
    let probe;
    try {
      // No caller headers, token, proof or body. mode=same-origin prevents
      // even the anonymous probe from following a cross-origin redirect.
      probe = await originalFetch(url.href, { method: 'GET', headers: { Accept:'application/json' },
        credentials:'same-origin', mode:'same-origin', redirect:'follow', cache:'no-store', signal:request.signal });
      const resolved = checkedEdgeUrl(url, probe.url);
      if (probe.status !== 401 || !/application\/json/i.test(probe.headers.get('Content-Type') || '')) throw edgeVerificationError();
      const reader = probe.body?.getReader();
      if (!reader) throw edgeVerificationError();
      const chunks = []; let size = 0;
      try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 4096) throw edgeVerificationError(); chunks.push(part.value); } }
      finally { await reader.cancel().catch(() => undefined); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const part of chunks) { bytes.set(part, offset); offset += part.byteLength; }
      const failure = JSON.parse(new TextDecoder().decode(bytes));
      if (!['AUTH_REQUIRED','TOKEN_INVALID'].includes(failure?.code)) throw edgeVerificationError();
      // A single authenticated read is permitted only at this exact API path,
      // with unchanged business query values and an optional CDN-only nonce.
      return await originalFetch(new Request(resolved.href, { method:retry.method, headers,
        credentials:'same-origin', mode:'same-origin', redirect:'error', cache:'no-store', signal:retry.signal }));
    } catch (error) {
      if (error?.name === 'AbortError' || request.signal.aborted) throw error;
      throw edgeVerificationError();
    } finally { if (probe?.body && !probe.bodyUsed) await probe.body.cancel().catch(() => undefined); }
  }
  async function signedFetch(input, init) {
    const request = new Request(input instanceof Request ? input : new URL(input, location.href), init);
    const url = new URL(request.url);
    const authorization = request.headers.get('Authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    // Only this origin's application API belongs to this authentication system.
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return originalFetch(input, init);
    const isLogin = request.method === 'POST' && /^\/api\/(?:member\/(?:login|register)|auth\/login|site-admin\/auth\/login)\/?$/i.test(url.pathname);
    if (!token && !isLogin) return originalFetch(input, init);
    if (!DEVICE_PROOF_ENABLED) {
      if (request.signal.aborted) { const error = new Error('Request aborted'); error.name = 'AbortError'; throw error; }
      const headers = new Headers(request.headers);
      headers.delete('X-NG-Proof');
      if ((headers.get('Content-Type') || '').toLowerCase().startsWith('multipart/form-data')) {
        const form = init?.body instanceof FormData ? init.body : await request.clone().formData();
        headers.set('X-NG-Upload-Digest', await multipartHash(form));
      }
      const response = await bearerFetch(request, headers);
      if (response.status === 401 && token) {
        const failure = await response.clone().json().catch(() => null);
        if (failure?.code) revoke(token, failure.code);
      }
      return response;
    }
    const device = await key();
    if (token) {
      let claims;
      try { claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { /* reject below */ }
      if (claims?.cnf?.jkt !== device.jkt) {
        revoke(token, 'DEVICE_KEY_MISMATCH');
        return new Response(JSON.stringify({ statusCode: 401, code: 'DEVICE_PROOF_INVALID', message: '设备凭证无效，请在当前浏览器重新登录' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      }
    }
    const contentType = request.headers.get('Content-Type') || '';
    let bodyHash;
    if (contentType.toLowerCase().startsWith('multipart/form-data')) {
      // Normal uploads hash the original Blob in small slices, not a second
      // whole-video buffer. Existing Request callers retain a compatible path.
      const form = init?.body instanceof FormData ? init.body : await request.clone().formData();
      bodyHash = await multipartHash(form);
    }
    else {
      const raw = await request.clone().text();
      const parsed = raw ? JSON.parse(raw) : null;
      bodyHash = await hash(!raw || (parsed && typeof parsed === 'object' && !Object.keys(parsed).length) ? '' : canonical(parsed));
    }
    await syncClock();
    url.hash = '';
    const send = async source => {
      if (source.signal.aborted) { const error = new Error('Request aborted'); error.name = 'AbortError'; throw error; }
      const header = encode({ alg: 'ES256', typ: 'ng-proof+jwt', jwk: device.jwk });
      const payload = encode({ iat: proofTime(), jti: b64(crypto.getRandomValues(new Uint8Array(24))), htm: request.method, htu: url.href, ath: token ? await hash(token) : '', bh: bodyHash });
      const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, device.pair.privateKey, encoder.encode(header + '.' + payload));
      const headers = new Headers(request.headers);
      headers.set('X-NG-Proof', header + '.' + payload + '.' + b64(signature));
      return originalFetch(new Request(source, { headers, redirect: 'error' }));
    };
    // Only login and read-only requests may be retried, and only for the explicit
    // pre-execution clock error. Never retry generic 401, replay or network errors.
    const retry = isLogin || ['GET', 'HEAD'].includes(request.method) ? request.clone() : null;
    let response = await send(request);
    if (response.status === 401 && retry && !retry.signal.aborted) {
      const failure = await response.clone().json().catch(() => null);
      if (failure?.code === 'DEVICE_CLOCK_SKEW') {
        clock = null;
        await syncClock(true);
        if (clockFresh()) response = await send(retry);
      }
    }
    if (response.status === 401 && token) {
      const failure = await response.clone().json().catch(() => null);
      // A rejected request is not proof that the session was replaced. Proof
      // replay/clock/URL failures and secondary password checks must not log out.
      if (failure?.code) revoke(token, failure.code);
    }
    return response;
  }
  function unwatch(kind) {
    const previous = streams.get(kind);
    if (previous) { previous.closed = true; previous.controller?.abort(); clearTimeout(previous.timer); streams.delete(kind); }
  }
  function watch(kind, token, endpoint) {
    if (streams.get(kind)?.token === token) return;
    unwatch(kind);
    if (!token) return;
    const stream = { token, closed: false, retry: 1000 };
    streams.set(kind, stream);
    async function connect() {
      if (stream.closed) return;
      stream.controller = new AbortController();
      try {
        const response = await signedFetch(endpoint, { headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' }, cache: 'no-store', signal: stream.controller.signal });
        if (stream.closed || streams.get(kind) !== stream) return;
        if (response.status === 401) {
          const failure = await response.clone().json().catch(() => null);
          if (failure?.code && Object.hasOwn(messages, failure.code)) { unwatch(kind); return; }
          throw new Error('session stream request rejected');
        }
        if (!response.ok || !response.body) throw new Error('session stream unavailable');
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let buffer = '';
        stream.retry = 1000;
        while (!stream.closed) {
          const { done, value } = await reader.read();
          if (stream.closed || streams.get(kind) !== stream) return;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let end;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
            if (/^event: revoked$/m.test(frame)) {
              let data;
              try { data=JSON.parse(frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')); } catch {}
              revoke(token, data?.code || 'SESSION_REVOKED'); unwatch(kind); return;
            }
          }
          if (buffer.length > 16384) throw new Error('invalid session stream');
        }
      } catch { /* Transient disconnect: reauthenticate on a bounded backoff. */ }
      if (!stream.closed) {
        stream.timer = setTimeout(connect, stream.retry + Math.random() * 500);
        stream.retry = Math.min(30000, stream.retry * 2);
      }
    }
    void connect();
  }
  window.fetch = signedFetch;
  window.NGAuthTransport = Object.freeze({ watch, unwatch });
})();
