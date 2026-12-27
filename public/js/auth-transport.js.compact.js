(() => {
    'use strict';
    if (window.NGAuthTransport)
        return;
    const originalFetch = window.fetch.bind(window);
    const encoder = new TextEncoder();
    const streams = new Map();
    const messages = Object.freeze({
        AUTH_REQUIRED: '请先登录', TOKEN_INVALID: '登录凭证无效，请重新登录。',
        SESSION_EXPIRED: '登录已过期，请重新登录。',
        SESSION_REPLACED: '您的账户已在其他设备登录，当前登录已失效，请重新登录。',
        SESSION_REVOKED: '当前登录已退出或被撤销，请重新登录。',
        ACCOUNT_DISABLED: '账户已停用，请联系管理员。',
        CREDENTIALS_CHANGED: '账户安全设置已更新，请重新登录。',
        DEVICE_CONTEXT_CHANGED: '浏览器安全信息发生变化，请在当前浏览器重新登录。',
        DEVICE_KEY_MISMATCH: '设备凭证不属于当前浏览器，请在当前浏览器重新登录。',
        DEVICE_NOT_REGISTERED: '此管理浏览器尚未授权，请重新登录并完成审批。',
        DEVICE_REVOKED: '此管理浏览器授权已撤销，请联系管理员。',
        DEVICE_EXPIRED: '此管理浏览器已超过 90 天未使用，请联系管理员。',
        DEVICE_MISMATCH: '设备凭证与当前管理账号不符。',
    });
    function b64(bytes) {
        return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    }
    const hash = async (value) => b64(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
    async function multipartHash(form) {
        const fieldNames = new Map(), files = [];
        const chunkBytes = 1024 * 1024;
        let bytes = 0;
        for (const [name, value] of form.entries()) {
            if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(name) || ['constructor', 'prototype', '__proto__'].includes(name))
                throw new Error('上传字段无效');
            if (typeof value === 'string') {
                const text = value.replace(/\r\n|\r|\n/g, '\r\n');
                const values = fieldNames.get(name) || [];
                if (encoder.encode(text).length > 4096 || values.length >= 10)
                    throw new Error('上传字段过长');
                values.push(text);
                fieldNames.set(name, values);
            }
            else {
                bytes += value.size;
                if (bytes > 150 * chunkBytes || files.length >= 11)
                    throw new Error('上传文件过大或数量过多');
                const digests = [];
                for (let offset = 0; offset < value.size; offset += chunkBytes) {
                    const chunk = await value.slice(offset, offset + chunkBytes).arrayBuffer();
                    digests.push(b64(await crypto.subtle.digest('SHA-256', chunk)));
                }
                files.push([name, value.type.toLowerCase() || 'application/octet-stream', value.size, digests]);
            }
        }
        if (fieldNames.size > 10)
            throw new Error('上传字段过多');
        const fields = [...fieldNames.keys()].sort().map(name => [name, fieldNames.get(name)]);
        files.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
        return 'multipart-v1:' + await hash(JSON.stringify([fields, files]));
    }
    function revoke(token, code = 'SESSION_REVOKED') {
        if (token && Object.hasOwn(messages, code))
            window.dispatchEvent(new CustomEvent('ng-session-revoked', { detail: { token, code, message: messages[code] } }));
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
        if (next.origin !== original.origin || next.pathname !== original.pathname || next.username || next.password || next.hash)
            throw edgeVerificationError();
        const before = new URLSearchParams(original.search), after = new URLSearchParams(next.search);
        const checks = after.getAll('__ge_cc');
        if (checks.length > 1 || checks.some(value => !/^\d{10,13}@\d{1,10}@[a-f0-9]{32,64}$/i.test(value)))
            throw edgeVerificationError();
        before.delete('__ge_cc');
        after.delete('__ge_cc');
        if (before.toString() !== after.toString())
            throw edgeVerificationError();
        return next;
    }
    async function bearerFetch(request, headers) {
        const options = { headers, credentials: 'same-origin', mode: 'same-origin', redirect: 'manual' };
        const retry = ['GET', 'HEAD'].includes(request.method) ? request.clone() : null;
        const response = await originalFetch(new Request(request, options));
        if (response.type !== 'opaqueredirect' && ![301, 302, 303, 307, 308].includes(response.status))
            return response;
        const url = new URL(request.url);
        if (!retry || [...url.searchParams.keys()].some(name => /token|password|secret|authorization|signature|api.?key/i.test(name)))
            throw edgeVerificationError();
        let probe;
        try {
            probe = await originalFetch(url.href, { method: 'GET', headers: { Accept: 'application/json' },
                credentials: 'same-origin', mode: 'same-origin', redirect: 'follow', cache: 'no-store', signal: request.signal });
            const resolved = checkedEdgeUrl(url, probe.url);
            if (probe.status !== 401 || !/application\/json/i.test(probe.headers.get('Content-Type') || ''))
                throw edgeVerificationError();
            const reader = probe.body?.getReader();
            if (!reader)
                throw edgeVerificationError();
            const chunks = [];
            let size = 0;
            try {
                for (;;) {
                    const part = await reader.read();
                    if (part.done)
                        break;
                    size += part.value.byteLength;
                    if (size > 4096)
                        throw edgeVerificationError();
                    chunks.push(part.value);
                }
            }
            finally {
                await reader.cancel().catch(() => undefined);
            }
            const bytes = new Uint8Array(size);
            let offset = 0;
            for (const part of chunks) {
                bytes.set(part, offset);
                offset += part.byteLength;
            }
            const failure = JSON.parse(new TextDecoder().decode(bytes));
            if (!['AUTH_REQUIRED', 'TOKEN_INVALID'].includes(failure?.code))
                throw edgeVerificationError();
            return await originalFetch(new Request(resolved.href, { method: retry.method, headers,
                credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: retry.signal }));
        }
        catch (error) {
            if (error?.name === 'AbortError' || request.signal.aborted)
                throw error;
            throw edgeVerificationError();
        }
        finally {
            if (probe?.body && !probe.bodyUsed)
                await probe.body.cancel().catch(() => undefined);
        }
    }
    async function signedFetch(input, init) {
        const request = new Request(input instanceof Request ? input : new URL(input, location.href), init);
        const url = new URL(request.url);
        const authorization = request.headers.get('Authorization') || '';
        const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
        if (url.origin !== location.origin || !url.pathname.startsWith('/api/'))
            return originalFetch(input, init);
        const isLogin = request.method === 'POST' && /^\/api\/(?:member\/(?:login|register)|auth\/login|site-admin\/auth\/login)\/?$/i.test(url.pathname);
        if (!token && !isLogin)
            return originalFetch(input, init);
        if (request.signal.aborted) {
            const error = new Error('Request aborted');
            error.name = 'AbortError';
            throw error;
        }
        const headers = new Headers(request.headers);
        headers.delete('X-NG-Proof');
        if ((headers.get('Content-Type') || '').toLowerCase().startsWith('multipart/form-data')) {
            const form = init?.body instanceof FormData ? init.body : await request.clone().formData();
            headers.set('X-NG-Upload-Digest', await multipartHash(form));
        }
        const response = await bearerFetch(request, headers);
        if (response.status === 401 && token) {
            const failure = await response.clone().json().catch(() => null);
            if (failure?.code)
                revoke(token, failure.code);
        }
        return response;
    }
    function unwatch(kind) {
        const previous = streams.get(kind);
        if (previous) {
            previous.closed = true;
            previous.controller?.abort();
            clearTimeout(previous.timer);
            streams.delete(kind);
        }
    }
    function watch(kind, token, endpoint) {
        if (streams.get(kind)?.token === token)
            return;
        unwatch(kind);
        if (!token)
            return;
        const stream = { token, closed: false, retry: 1000 };
        streams.set(kind, stream);
        async function connect() {
            if (stream.closed)
                return;
            stream.controller = new AbortController();
            try {
                const response = await signedFetch(endpoint, { headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' }, cache: 'no-store', signal: stream.controller.signal });
                if (stream.closed || streams.get(kind) !== stream)
                    return;
                if (response.status === 401) {
                    const failure = await response.clone().json().catch(() => null);
                    if (failure?.code && Object.hasOwn(messages, failure.code)) {
                        unwatch(kind);
                        return;
                    }
                    throw new Error('session stream request rejected');
                }
                if (!response.ok || !response.body)
                    throw new Error('session stream unavailable');
                const reader = response.body.getReader(), decoder = new TextDecoder();
                let buffer = '';
                stream.retry = Math.max(3000, stream.retry);
                while (!stream.closed) {
                    const { done, value } = await reader.read();
                    if (stream.closed || streams.get(kind) !== stream)
                        return;
                    if (done)
                        break;
                    buffer += decoder.decode(value, { stream: true });
                    let end;
                    while ((end = buffer.indexOf('\n\n')) >= 0) {
                        const frame = buffer.slice(0, end);
                        buffer = buffer.slice(end + 2);
                        if (/^event: revoked$/m.test(frame)) {
                            let data;
                            try {
                                data = JSON.parse(frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'));
                            }
                            catch { }
                            revoke(token, data?.code || 'SESSION_REVOKED');
                            unwatch(kind);
                            return;
                        }
                    }
                    if (buffer.length > 16384)
                        throw new Error('invalid session stream');
                }
            }
            catch { }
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
