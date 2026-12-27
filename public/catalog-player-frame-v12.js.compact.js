(() => {
    'use strict';
    function installPlayerTheme() {
        const root = document.documentElement;
        let sourceWindow = window;
        try {
            if (parent !== window && parent.document.documentElement)
                sourceWindow = parent;
        }
        catch (_) { }
        const sourceRoot = sourceWindow.document.documentElement;
        const sync = () => {
            const mode = sourceRoot.dataset.theme === 'dark' ? 'dark' : 'light';
            const palette = sourceWindow.getComputedStyle(sourceRoot);
            root.dataset.theme = mode;
            root.style.colorScheme = mode;
            for (const [name, keys, fallback] of [
                ['panel', ['--ng-panel-solid', '--card'], mode === 'dark' ? '#111e32' : '#fff'],
                ['muted', ['--ng-muted', '--muted'], mode === 'dark' ? '#97a8c0' : '#667085'],
                ['accent', ['--ng-accent', '--primary'], '#2f6bff'],
            ]) {
                const value = keys.map(key => palette.getPropertyValue(key).trim()).find(Boolean) || fallback;
                root.style.setProperty('--player-' + name, value);
            }
        };
        const onStylesheetLoad = event => { if (event.target?.tagName === 'LINK')
            sync(); };
        const observer = new MutationObserver(sync);
        const connect = () => {
            sync();
            if (sourceWindow === window)
                return;
            observer.observe(sourceRoot, { attributes: true, attributeFilter: ['data-theme', 'data-ui-theme', 'class', 'style'] });
            sourceWindow.addEventListener('ng-theme-change', sync);
            sourceWindow.addEventListener('ng-ui-skin-change', sync);
            sourceWindow.document.addEventListener('load', onStylesheetLoad, true);
        };
        const disconnect = () => {
            observer.disconnect();
            sourceWindow.removeEventListener('ng-theme-change', sync);
            sourceWindow.removeEventListener('ng-ui-skin-change', sync);
            sourceWindow.document.removeEventListener('load', onStylesheetLoad, true);
        };
        connect();
        addEventListener('pagehide', disconnect);
        addEventListener('pageshow', connect);
    }
    installPlayerTheme();
    const shortFeedMode = parent !== window && new URLSearchParams(location.search || '').get('short_feed') === '1';
    if (shortFeedMode)
        document.documentElement.dataset.ngShortFeed = '1';
    if (new URLSearchParams(location.search || '').get('format') === 'hls') {
        const preload = document.createElement('link');
        preload.rel = 'preload';
        preload.as = 'script';
        preload.href = '/vendor/hls-1.5.18.min.js';
        document.head.appendChild(preload);
    }
    function createStartupLoader(BaseLoader, _getDetails, isCurrent, progress) {
        let stopped = false;
        return class DirectLoader extends BaseLoader {
            static cancelStartup() { stopped = true; }
            load(context, config, callbacks) {
                let url;
                try {
                    url = new URL(context.url, location.origin);
                }
                catch (_) { }
                if (!url || url.protocol !== 'https:' || url.username || url.password || url.origin === location.origin ||
                    /^\/(?:api\/public\/collector-media(?:-segment)?|__ng_media_relay)(?:\/|$)/i.test(url.pathname) ||
                    /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/i.test(url.hostname)) {
                    callbacks.onError({ code: 410, text: 'Direct media URL required' }, context, null, this.stats);
                    return;
                }
                let loaded = 0;
                const current = () => !stopped && isCurrent();
                super.load(context, config, {
                    ...callbacks,
                    onProgress: (stats, ...args) => {
                        if (!current())
                            return;
                        if (stats.loaded > loaded) {
                            loaded = stats.loaded;
                            progress();
                        }
                        callbacks.onProgress?.(stats, ...args);
                    },
                    onSuccess: (...args) => { if (current()) {
                        progress();
                        callbacks.onSuccess(...args);
                    } },
                    onError: (...args) => { if (current())
                        callbacks.onError(...args); },
                    onTimeout: (...args) => { if (current())
                        callbacks.onTimeout(...args); },
                });
            }
        };
    }
    function createBkDirectLoader(BaseLoader) {
        return class BkDirectLoader extends BaseLoader {
            load(context, config, callbacks) {
                super.load(context, config, {
                    ...callbacks,
                    onSuccess: (response, stats, ctx, details) => {
                        try {
                            const target = new URL(context.url);
                            if (target.origin === 'https://parse.tmzyz.com' && /^\/api\/mpd\/[A-Za-z0-9_-]{8,512}$/.test(target.pathname)) {
                                if (typeof response.data !== 'string' || response.data.length > 2 * 1024 * 1024)
                                    throw Error('manifest');
                                const payload = JSON.parse(response.data);
                                const playlist = payload?.data?.mpd;
                                if (typeof playlist !== 'string' || !playlist.startsWith('#EXTM3U'))
                                    throw Error('manifest');
                                response = { ...response, data: playlist };
                            }
                            else if (context.frag) {
                                if (!(response.data instanceof ArrayBuffer) || response.data.byteLength > 20 * 1024 * 1024)
                                    throw Error('fragment');
                                const bytes = new Uint8Array(response.data);
                                for (let i = 0; i < bytes.length; i++)
                                    bytes[i] = (bytes[i] - 1) & 255;
                            }
                            callbacks.onSuccess(response, stats, ctx, details);
                        }
                        catch (_) {
                            callbacks.onError({ code: 422, text: 'Supplier media format unavailable' }, context, details, stats);
                        }
                    },
                });
            }
        };
    }
    function mountPlayer() {
        const shell = document.getElementById('player');
        const status = document.getElementById('status');
        const retryButton = document.getElementById('player-retry');
        const actionButton = document.getElementById('player-action');
        let art = null;
        let hls = null;
        let startupLoader = null;
        let video = null;
        let embeddedPlayer = null;
        let embeddedState = null;
        let playRequest = null;
        let token = 0;
        let candidates = [];
        let candidateIndex = 0;
        let sourceIsHls = false;
        let authorizedBk = false;
        let authorizationController = null;
        let handshakeTimer = 0;
        let startupTimer = 0;
        let recoveryTimer = 0;
        let resumeAt = 0;
        let pausedByUser = false;
        let shortMuted = true;
        let shortStateAt = 0;
        let hlsLibrary = null;
        let startedAt = 0;
        let firstFrameSent = false;
        let bufferingSent = false;
        let lastEpisode = null;
        let lastProgressAt = 0;
        let retryTimer = 0;
        let retryAt = 0;
        const HEADER_TIMEOUT_MS = 65000;
        const STARTUP_IDLE_MS = 70000;
        const STARTUP_TOTAL_MS = 180000;
        const DEFAULT_VOLUME = 0.7;
        const chromiumBrowser = /(?:Chrome|Chromium|CriOS|Edg|OPR)\//i.test(navigator.userAgent || '');
        const BK_ORIGIN = 'https://player.tmzyz.com';
        const showAction = (label = '') => {
            if (!actionButton)
                return;
            actionButton.hidden = !label;
            actionButton.textContent = label;
            actionButton.dataset && (actionButton.dataset.action = label ? 'play' : '');
        };
        const parentMessage = (action, detail = {}) => {
            try {
                parent.postMessage({ source: 'ng-player-v12-frame', action, ...detail }, location.origin);
            }
            catch (_) { }
        };
        const shortState = (force = false) => {
            if (!shortFeedMode || !video || !force && performance.now() - shortStateAt < 200)
                return;
            shortStateAt = performance.now();
            parentMessage('short-state', { time: Number.isFinite(video.currentTime) ? video.currentTime : 0, duration: Number.isFinite(video.duration) ? Math.min(14400, video.duration) : 0, paused: video.paused, muted: video.muted });
        };
        const shortControl = (command, value) => {
            if (!shortFeedMode)
                return false;
            if (command === 'pause') {
                pausedByUser = true;
                video?.pause();
                if (embeddedState) {
                    embeddedState.paused = true;
                    stopEmbeddedAttempts();
                    embeddedCommand(embeddedState, 'pause');
                }
            }
            else if (command === 'play') {
                pausedByUser = false;
                if (embeddedState) {
                    embeddedState.paused = false;
                    requestEmbeddedPlay(embeddedState);
                }
                else
                    requestPlay(token);
            }
            else if (command === 'mute' && typeof value === 'boolean') {
                shortMuted = value;
                if (video)
                    video.muted = value;
                if (embeddedState)
                    embeddedCommand(embeddedState, value ? 'mute' : 'unmute');
            }
            else if (command === 'seek' && typeof value === 'number' && Number.isFinite(value) && video && Number.isFinite(video.duration))
                video.currentTime = Math.max(0, Math.min(video.duration, value));
            else if (command === 'fullscreen' && video?.webkitEnterFullscreen)
                video.webkitEnterFullscreen();
            else
                return false;
            shortState(true);
            return true;
        };
        if (shortFeedMode)
            window.NGShortPlayback = Object.freeze({ control: shortControl });
        const setStatus = (message, visible = true) => {
            status.querySelector('span').lastChild.textContent = message;
            status.hidden = !visible;
            if (retryButton)
                retryButton.hidden = true;
        };
        const fail = (message, code = 'PLAYBACK_UNAVAILABLE', retryAfterSeconds = 0) => {
            token += 1;
            teardown();
            setStatus(message);
            clearTimeout(retryTimer);
            retryAt = performance.now() + Math.max(0, Math.min(60, Number(retryAfterSeconds) || 0)) * 1000;
            const failedToken = token;
            const updateRetry = () => {
                if (failedToken !== token || !retryButton)
                    return;
                const seconds = Math.max(0, Math.ceil((retryAt - performance.now()) / 1000));
                retryButton.hidden = !lastEpisode;
                retryButton.disabled = seconds > 0;
                retryButton.textContent = seconds ? `${seconds} 秒后可重新检查` : '重新连接';
                if (seconds)
                    retryTimer = setTimeout(updateRetry, 1000);
            };
            updateRetry();
            parentMessage('error', { message, code });
        };
        const markProgress = (activeToken) => {
            if (activeToken === token)
                lastProgressAt = performance.now();
        };
        const safeUrl = (value) => {
            if (typeof value !== 'string' || !value.trim())
                return '';
            try {
                const url = new URL(String(value || ''), location.origin);
                return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
            }
            catch (_) {
                return '';
            }
        };
        const isHls = (value) => /\.m3u8(?:$|[?#])/i.test(value || '');
        const directSource = (value) => {
            const normalized = safeUrl(value);
            if (!normalized)
                return '';
            const url = new URL(normalized);
            return url.protocol === 'https:' && url.origin !== location.origin &&
                !/^\/(?:api\/public\/collector-media(?:-segment)?|__ng_media_relay)(?:\/|$)/i.test(url.pathname) &&
                !/^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/i.test(url.hostname)
                ? normalized : '';
        };
        function networkPolicy() {
            const connection = navigator.connection || {};
            const slow = connection.saveData || /^(slow-2g|2g|3g)$/.test(connection.effectiveType || '');
            const compact = slow || matchMedia('(max-width: 768px)').matches;
            return {
                capLevelToPlayerSize: true, capLevelOnFPSDrop: true, startLevel: -1,
                maxBufferLength: slow ? 18 : compact ? 24 : 36,
                maxMaxBufferLength: slow ? 32 : compact ? 48 : 72,
                backBufferLength: compact ? 8 : 15,
                maxBufferSize: (slow ? 24 : compact ? 36 : 60) * 1024 * 1024,
                abrEwmaDefaultEstimate: slow ? 450000 : compact ? 1400000 : 2500000,
                abrBandWidthFactor: slow ? 0.65 : 0.78, abrBandWidthUpFactor: slow ? 0.5 : 0.65,
                manifestLoadPolicy: { default: loadPolicy(75000) },
                playlistLoadPolicy: { default: loadPolicy(75000) },
                fragLoadPolicy: { default: loadPolicy(120000) },
                keyLoadPolicy: { default: loadPolicy(75000) },
            };
        }
        function loadPolicy(maxLoadTimeMs) {
            return {
                maxTimeToFirstByteMs: HEADER_TIMEOUT_MS, maxLoadTimeMs,
                timeoutRetry: { maxNumRetry: 1, retryDelayMs: 1000, maxRetryDelayMs: 2000 },
                errorRetry: { maxNumRetry: 1, retryDelayMs: 1000, maxRetryDelayMs: 2000,
                    shouldRetry: (_config, _count, timeout, response, defaultRetry) => {
                        try {
                            const url = new URL(response?.url, location.origin);
                            if (!timeout && response?.code === 503 && url.origin === location.origin &&
                                url.pathname.startsWith('/api/public/collector-media/'))
                                return false;
                        }
                        catch (_) { }
                        return defaultRetry;
                    },
                },
            };
        }
        function watchStartup(activeToken) {
            let began = performance.now();
            markProgress(activeToken);
            const check = () => {
                if (activeToken !== token || firstFrameSent)
                    return;
                const now = performance.now();
                if (pausedByUser) {
                    began = now;
                    markProgress(activeToken);
                }
                else if (now - began >= STARTUP_TOTAL_MS || now - lastProgressAt >= STARTUP_IDLE_MS) {
                    nextCandidate(activeToken, '播放线路长时间未就绪，请重新连接');
                    return;
                }
                else if (now - began >= 10000) {
                    setStatus('线路响应较慢，正在加载，请稍候…');
                }
                startupTimer = setTimeout(check, 1000);
            };
            startupTimer = setTimeout(check, 1000);
        }
        const playbackMessages = {
            PLAYER_PACKAGE_UNAVAILABLE: '播放供应商未识别到有效套餐，请联系管理员核查',
            PLAYER_CREDIT_EXHAUSTED: '播放服务额度不足，请联系管理员',
            PLAYER_AUTH_REJECTED: '播放供应商授权校验未通过，请联系管理员核查',
            PLAYER_CONFIG_UNAVAILABLE: '播放服务配置暂不可用，请联系管理员',
            PLAYER_PROVIDER_BUSY: '播放供应商暂时繁忙，请稍后重试',
            PLAYER_PROVIDER_TIMEOUT: '播放供应商响应超时，请稍后重试',
            PLAYER_PROVIDER_UNAVAILABLE: '播放供应商暂时不可用，请稍后重试',
        };
        function playbackPayload(data) {
            let payload = null;
            try {
                const raw = data.networkDetails?.responseText || data.response?.data || '';
                if (typeof raw === 'string' && raw.length <= 8192)
                    payload = JSON.parse(raw);
            }
            catch (_) { }
            return payload;
        }
        function hlsFailure(data) {
            const statusCode = Number(data.response?.code || data.networkDetails?.status || 0);
            const payload = playbackPayload(data);
            if (Object.prototype.hasOwnProperty.call(playbackMessages, payload?.errorCode))
                return playbackMessages[payload.errorCode];
            if (payload?.message === '媒体链接已失效')
                return '播放地址已过期，请重新连接';
            if (payload?.message === '媒体签名无效')
                return '播放凭证校验失败，请重新连接';
            if (statusCode === 429)
                return '播放请求较多，请稍后重新连接';
            if (statusCode === 403)
                return '播放线路拒绝访问，请重新连接';
            if (statusCode === 404)
                return '当前播放资源不可用，请选择其他影片';
            if (statusCode === 413)
                return '播放分段格式异常，请联系管理员';
            if (data.type === window.Hls?.ErrorTypes.MEDIA_ERROR)
                return '媒体解码异常，请重新连接';
            if (/timeout/i.test(data.details || ''))
                return '播放线路响应超时，请重新连接';
            return '播放源暂时无法直连，请稍后重试或切换其他影片';
        }
        function loadHlsLibrary() {
            if (window.Hls)
                return Promise.resolve();
            if (hlsLibrary)
                return hlsLibrary;
            hlsLibrary = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                const timer = setTimeout(() => { script.remove(); reject(Error('播放器组件加载超时')); }, 15000);
                script.src = '/vendor/hls-1.5.18.min.js';
                script.onload = () => { clearTimeout(timer); window.Hls ? resolve() : reject(Error('播放器组件加载失败')); };
                script.onerror = () => { clearTimeout(timer); script.remove(); reject(Error('播放器组件加载失败')); };
                document.head.appendChild(script);
            }).catch(error => { hlsLibrary = null; throw error; });
            return hlsLibrary;
        }
        function teardown() {
            clearTimeout(startupTimer);
            clearTimeout(recoveryTimer);
            recoveryTimer = 0;
            startupLoader?.cancelStartup();
            startupLoader = null;
            const activeHls = hls;
            const activeArt = art;
            const activeVideo = video;
            hls = null;
            art = null;
            video = null;
            playRequest = null;
            showAction();
            stopEmbeddedAttempts();
            embeddedState = null;
            if (embeddedPlayer) {
                embeddedPlayer.onload = null;
                embeddedPlayer.onerror = null;
                embeddedPlayer.src = 'about:blank';
                embeddedPlayer.remove();
                embeddedPlayer = null;
            }
            if (activeHls) {
                try {
                    activeHls.stopLoad();
                }
                catch (_) { }
                try {
                    activeHls.detachMedia();
                }
                catch (_) { }
                try {
                    activeHls.destroy();
                }
                catch (_) { }
            }
            if (activeVideo) {
                try {
                    activeVideo.pause();
                }
                catch (_) { }
            }
            if (activeArt) {
                try {
                    activeArt.destroy(true);
                }
                catch (_) { }
            }
            if (activeVideo) {
                try {
                    activeVideo.removeAttribute('src');
                    activeVideo.load();
                }
                catch (_) { }
            }
            shell.replaceChildren();
        }
        function destroy() {
            authorizationController?.abort();
            authorizationController = null;
            authorizedBk = false;
            clearTimeout(handshakeTimer);
            clearTimeout(retryTimer);
            retryAt = 0;
            if (retryButton) {
                retryButton.disabled = false;
                retryButton.textContent = '重新连接';
            }
            token += 1;
            teardown();
            candidates = [];
            candidateIndex = 0;
            resumeAt = 0;
            pausedByUser = false;
            lastEpisode = null;
        }
        function loadBkPlayer(episode) {
            const resource = /^tmplayer:([A-Za-z0-9_-]{16,128})$/.exec(String(episode?.url || ''))?.[1];
            if (!resource) {
                fail('播放资源标识无效', 'PLAYER_SOURCE_MISSING');
                return;
            }
            const activeToken = token;
            const frame = document.createElement('iframe');
            const url = new URL(BK_ORIGIN + '/');
            url.searchParams.set('url', resource);
            frame.title = 'BKPlayer 在线播放';
            frame.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
            frame.referrerPolicy = 'strict-origin';
            frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
            frame.setAttribute('allowfullscreen', '');
            const state = { frame, token: activeToken, loaded: false, started: false, paused: false,
                attempt: 0, timer: 0, probeTimer: 0, probeTimeout: 0, controller: null };
            embeddedState = state;
            frame.onload = () => {
                if (!currentEmbedded(state) || state.loaded)
                    return;
                state.loaded = true;
                if (state.started || state.paused)
                    return;
                clearTimeout(startupTimer);
                setStatus('', false);
                parentMessage('embedded');
                requestEmbeddedPlay(state);
                state.probeTimer = setTimeout(() => { void probeEmbeddedFailure(state, url.href); }, 4000);
                startupTimer = setTimeout(() => {
                    if (currentEmbedded(state) && !state.started && !state.paused) {
                        fail('第三方播放器未能开始播放，请重新连接；持续失败请联系管理员核查播放服务', 'PLAYER_PROVIDER_TIMEOUT');
                    }
                }, 25000);
            };
            frame.onerror = () => {
                if (activeToken === token && embeddedPlayer === frame)
                    fail('第三方播放器暂时无法连接，请稍后重试', 'PLAYER_PROVIDER_UNAVAILABLE');
            };
            embeddedPlayer = frame;
            setStatus('正在连接 BKPlayer…');
            startupTimer = setTimeout(() => {
                if (activeToken === token && embeddedPlayer === frame)
                    fail('第三方播放器连接超时，请稍后重试', 'PLAYER_PROVIDER_TIMEOUT');
            }, 25000);
            frame.src = url.href;
            shell.replaceChildren(frame);
        }
        function currentEmbedded(state) {
            return embeddedState === state && state.token === token && embeddedPlayer === state.frame;
        }
        function stopEmbeddedAttempts() {
            if (!embeddedState)
                return;
            clearTimeout(embeddedState.timer);
            clearTimeout(embeddedState.probeTimer);
            clearTimeout(embeddedState.probeTimeout);
            embeddedState.controller?.abort();
            embeddedState.controller = null;
        }
        function embeddedCommand(state, action) {
            if (!currentEmbedded(state))
                return;
            try {
                state.frame.contentWindow?.postMessage?.({ source: 'qdcms-short', action }, BK_ORIGIN);
            }
            catch (_) { }
        }
        function requestEmbeddedPlay(state) {
            if (!currentEmbedded(state) || state.started || state.paused)
                return;
            embeddedCommand(state, 'unmute');
            embeddedCommand(state, 'play');
            if (state.attempt === 1)
                showAction('点击播放');
            const delays = [1500, 2000, 4000, 4000, 6000];
            const delay = delays[state.attempt++];
            if (delay)
                state.timer = setTimeout(() => requestEmbeddedPlay(state), delay);
        }
        async function probeEmbeddedFailure(state, url) {
            if (!currentEmbedded(state) || state.started || state.paused || typeof fetch !== 'function')
                return;
            const controller = new AbortController();
            state.controller = controller;
            state.probeTimeout = setTimeout(() => controller.abort(), 12000);
            try {
                const response = await fetch(url, { mode: 'cors', credentials: 'omit', redirect: 'error',
                    cache: 'no-store', referrerPolicy: 'strict-origin', signal: controller.signal });
                if (!currentEmbedded(state) || state.started || state.paused)
                    return;
                if (response.status >= 400) {
                    fail('第三方播放器暂时拒绝访问，请联系管理员核查播放服务', 'PLAYER_PROVIDER_UNAVAILABLE');
                    return;
                }
                if (!/text\/html/i.test(response.headers.get('content-type') || '') ||
                    Number(response.headers.get('content-length') || 0) > 262144 || !response.body?.getReader)
                    return;
                const reader = response.body.getReader(), decoder = new TextDecoder();
                let text = '', bytes = 0;
                try {
                    while (true) {
                        const chunk = await reader.read();
                        if (chunk.done)
                            break;
                        bytes += chunk.value.byteLength;
                        if (bytes > 262144) {
                            controller.abort();
                            return;
                        }
                        text += decoder.decode(chunk.value, { stream: true });
                    }
                    text += decoder.decode();
                }
                finally {
                    reader.releaseLock();
                }
                if (!currentEmbedded(state) || state.started || state.paused || /new\s+Artplayer\s*\(/.test(text))
                    return;
                if (text.includes('没有有效的套餐包信息')) {
                    fail(playbackMessages.PLAYER_PACKAGE_UNAVAILABLE, 'PLAYER_PACKAGE_UNAVAILABLE', 60);
                }
                else if (text.includes('获取视频播放源失败')) {
                    fail('第三方播放器未取得有效播放源，请联系管理员核查', 'PLAYER_PROVIDER_UNAVAILABLE', 30);
                }
            }
            catch (_) {
            }
            finally {
                clearTimeout(state.probeTimeout);
                if (state.controller === controller)
                    state.controller = null;
                controller.abort();
            }
        }
        function configureVideo(activeVideo, activeToken) {
            let bufferingAt = NaN;
            const clearRecoveredBuffer = () => {
                bufferingAt = NaN;
                clearTimeout(recoveryTimer);
                recoveryTimer = 0;
                setStatus('', false);
                if (art?.loading)
                    art.loading.show = false;
                bufferingSent = false;
            };
            activeVideo.playsInline = true;
            activeVideo.preload = 'metadata';
            activeVideo.disableRemotePlayback = true;
            activeVideo.setAttribute('playsinline', '');
            activeVideo.setAttribute('webkit-playsinline', '');
            activeVideo.setAttribute('controlsList', 'nodownload noplaybackrate');
            activeVideo.preservesPitch = true;
            activeVideo.webkitPreservesPitch = true;
            activeVideo.addEventListener('loadedmetadata', () => {
                if (activeToken !== token)
                    return;
                markProgress(activeToken);
                if (resumeAt > 0 && Number.isFinite(activeVideo.duration)) {
                    activeVideo.currentTime = Math.min(resumeAt, Math.max(0, activeVideo.duration - 0.1));
                }
                parentMessage('ratio', { ratio: activeVideo.videoWidth && activeVideo.videoHeight ? activeVideo.videoWidth / activeVideo.videoHeight : 16 / 9 });
                shortState(true);
            });
            let bufferedUntil = 0;
            activeVideo.addEventListener('progress', () => {
                if (activeToken !== token || !activeVideo.buffered.length)
                    return;
                const end = activeVideo.buffered.end(activeVideo.buffered.length - 1);
                if (end > bufferedUntil) {
                    bufferedUntil = end;
                    markProgress(activeToken);
                }
            });
            activeVideo.addEventListener('playing', () => {
                if (activeToken !== token)
                    return;
                clearTimeout(startupTimer);
                pausedByUser = false;
                clearRecoveredBuffer();
                showAction();
                parentMessage('playing');
                shortState(true);
                if (!firstFrameSent) {
                    const presented = () => {
                        if (activeToken !== token || firstFrameSent)
                            return;
                        firstFrameSent = true;
                        parentMessage('first-frame', { elapsedMs: Math.round(performance.now() - startedAt) });
                    };
                    if (activeVideo.requestVideoFrameCallback)
                        activeVideo.requestVideoFrameCallback(presented);
                    else
                        presented();
                }
            });
            activeVideo.addEventListener('timeupdate', () => {
                if (activeToken === token)
                    shortState();
                if (activeToken !== token || !Number.isFinite(bufferingAt) || activeVideo.paused || activeVideo.seeking)
                    return;
                if (activeVideo.readyState >= 2 && activeVideo.currentTime >= bufferingAt + 0.5)
                    clearRecoveredBuffer();
            });
            activeVideo.addEventListener('pause', () => { if (activeToken === token) {
                pausedByUser = true;
                bufferingAt = NaN;
                clearTimeout(recoveryTimer);
                recoveryTimer = 0;
                shortState(true);
            } });
            activeVideo.addEventListener('play', () => { if (activeToken === token)
                pausedByUser = false; });
            const stalled = () => {
                if (activeToken !== token || activeVideo.paused || recoveryTimer)
                    return;
                bufferingAt = activeVideo.currentTime;
                setStatus('网络波动，正在继续加载…');
                if (firstFrameSent && !activeVideo.seeking && !bufferingSent) {
                    bufferingSent = true;
                    parentMessage('buffering');
                }
                const position = activeVideo.currentTime;
                const stalledAt = performance.now();
                if (!firstFrameSent)
                    return;
                const check = () => {
                    recoveryTimer = 0;
                    if (activeToken !== token || activeVideo.paused)
                        return;
                    if (activeVideo.currentTime > position + 0.1) {
                        clearRecoveredBuffer();
                        return;
                    }
                    const now = performance.now();
                    if (now - stalledAt >= 150000 || now - Math.max(lastProgressAt, stalledAt) >= STARTUP_IDLE_MS) {
                        nextCandidate(activeToken, '播放线路长时间无响应，请重新连接');
                    }
                    else
                        recoveryTimer = setTimeout(check, 1000);
                };
                recoveryTimer = setTimeout(check, 1000);
            };
            activeVideo.addEventListener('waiting', stalled);
            activeVideo.addEventListener('stalled', stalled);
            activeVideo.addEventListener('error', () => {
                if (activeToken !== token || hls)
                    return;
                nextCandidate(activeToken, '当前线路无法播放');
            });
        }
        function requestPlay(activeToken) {
            if (activeToken !== token || !video || pausedByUser || playRequest)
                return;
            const activeVideo = video;
            const current = () => activeToken === token && video === activeVideo;
            const blocked = () => {
                if (!current())
                    return;
                clearTimeout(startupTimer);
                pausedByUser = true;
                setStatus('浏览器限制了自动播放，请点击播放器中的播放按钮');
                showAction('点击播放');
                parentMessage('autoplay-blocked');
            };
            let attempt;
            try {
                attempt = activeVideo.play();
            }
            catch (error) {
                attempt = Promise.reject(error);
            }
            const pending = Promise.resolve(attempt).catch(error => {
                if (!current() || error?.name !== 'NotAllowedError')
                    return;
                blocked();
            }).finally(() => { if (playRequest === pending)
                playRequest = null; });
            playRequest = pending;
        }
        function nextCandidate(activeToken, reason) {
            if (activeToken !== token)
                return;
            resumeAt = video?.currentTime || resumeAt;
            candidateIndex += 1;
            if (candidateIndex >= candidates.length) {
                fail(reason || '播放源暂时无法直连，请稍后重试或切换其他影片');
                return;
            }
            setStatus('正在切换备用播放线路…');
            parentMessage('source-switch', { candidate: candidateIndex + 1 });
            loadCandidate();
        }
        async function loadCandidate() {
            const url = candidates[candidateIndex];
            if (!url) {
                const activeToken = token;
                nextCandidate(activeToken, '未找到有效播放地址');
                return;
            }
            token += 1;
            const activeToken = token;
            teardown();
            setStatus(candidateIndex ? '正在连接备用播放线路…' : '正在连接播放线路…');
            if (sourceIsHls) {
                try {
                    await loadHlsLibrary();
                }
                catch (error) {
                    if (activeToken === token)
                        nextCandidate(activeToken, error.message);
                    return;
                }
                if (activeToken !== token)
                    return;
            }
            if (!window.Artplayer) {
                fail('播放器组件加载失败，请刷新后重试', 'PLAYER_COMPONENT_ERROR');
                return;
            }
            const customType = {};
            if (sourceIsHls) {
                customType.m3u8 = (activeVideo, sourceUrl) => {
                    configureVideo(activeVideo, activeToken);
                    const nativeHls = activeVideo.canPlayType('application/vnd.apple.mpegurl');
                    if (!authorizedBk && (!window.Hls || !window.Hls.isSupported()) && nativeHls) {
                        activeVideo.src = sourceUrl;
                        requestPlay(activeToken);
                        return;
                    }
                    if (!window.Hls || !window.Hls.isSupported()) {
                        queueMicrotask(() => nextCandidate(activeToken, '当前浏览器不支持该播放格式'));
                        return;
                    }
                    const BaseLoader = window.Hls.DefaultConfig.loader;
                    const ProgressLoader = createStartupLoader(BaseLoader, context => !resumeAt && !firstFrameSent ? activeHls.levels?.[context.frag.level]?.details : null, () => activeToken === token && hls === activeHls, () => markProgress(activeToken));
                    startupLoader = ProgressLoader;
                    const activeHls = new window.Hls({
                        enableWorker: !chromiumBrowser,
                        lowLatencyMode: false,
                        autoStartLoad: false,
                        startFragPrefetch: false,
                        progressive: false,
                        ...networkPolicy(),
                        loader: authorizedBk ? createBkDirectLoader(ProgressLoader) : ProgressLoader,
                        maxBufferHole: 0.35,
                        nudgeOffset: 0.1,
                        nudgeMaxRetry: 3,
                        maxAudioFramesDrift: 1,
                        stretchShortVideoTrack: false,
                        forceKeyFrameOnDiscontinuity: true,
                    });
                    hls = activeHls;
                    activeHls.on(window.Hls.Events.MEDIA_ATTACHED, () => {
                        if (activeToken !== token || hls !== activeHls)
                            return;
                        activeHls.loadSource(sourceUrl);
                        activeHls.startLoad(resumeAt || -1);
                    });
                    activeHls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                        if (activeToken !== token || hls !== activeHls)
                            return;
                        parentMessage('manifest');
                        requestPlay(activeToken);
                    });
                    activeHls.on(window.Hls.Events.ERROR, (_, data) => {
                        if (activeToken !== token || hls !== activeHls || !data)
                            return;
                        const payload = playbackPayload(data);
                        if (Object.prototype.hasOwnProperty.call(playbackMessages, payload?.errorCode)) {
                            fail(hlsFailure(data), payload.errorCode, payload.retryAfterSeconds);
                            return;
                        }
                        if (!data.fatal)
                            return;
                        nextCandidate(activeToken, hlsFailure(data));
                    });
                    activeHls.attachMedia(activeVideo);
                };
            }
            try {
                const activeArt = new window.Artplayer({
                    container: shell,
                    url,
                    type: sourceIsHls ? 'm3u8' : '',
                    customType,
                    autoplay: false,
                    loop: shortFeedMode,
                    muted: false,
                    volume: DEFAULT_VOLUME,
                    autoSize: false,
                    autoMini: false,
                    fullscreen: true,
                    fullscreenWeb: true,
                    pip: true,
                    playbackRate: false,
                    setting: false,
                    hotkey: true,
                    mutex: true,
                    playsInline: true,
                    lang: 'zh-cn',
                    theme: 'var(--player-accent)',
                    moreVideoAttr: {
                        preload: 'metadata',
                        playsinline: '',
                        'webkit-playsinline': '',
                        controlsList: 'nodownload noplaybackrate',
                        disableRemotePlayback: true,
                    },
                });
                if (activeToken !== token) {
                    try {
                        activeArt.destroy(true);
                    }
                    catch (_) { }
                    return;
                }
                art = activeArt;
                video = activeArt.video;
                if (shortFeedMode) {
                    video.defaultMuted = true;
                    video.muted = shortMuted;
                    video.volume = DEFAULT_VOLUME;
                    video.setAttribute('muted', '');
                }
                else {
                    video.defaultMuted = false;
                    video.muted = false;
                    video.volume = DEFAULT_VOLUME;
                    video.removeAttribute('muted');
                }
                watchStartup(activeToken);
                if (!sourceIsHls) {
                    configureVideo(video, activeToken);
                }
                if (!sourceIsHls || (!hls && video.src))
                    requestPlay(activeToken);
                activeArt.on('ready', () => {
                    if (activeToken !== token)
                        return;
                    parentMessage('player-ready');
                    requestPlay(activeToken);
                });
            }
            catch (_) {
                nextCandidate(activeToken, '播放器初始化失败');
            }
        }
        async function startAuthorizedBk(episode) {
            const catalog = episode?.catalog;
            if (!catalog || !['adult', 'movies'].includes(catalog.type) || typeof catalog.id !== 'string' || !catalog.id || catalog.id.length > 240 || !Number.isInteger(catalog.episode) || catalog.episode < 0) {
                fail('请重新打开影片详情后播放', 'PLAYER_SOURCE_MISSING');
                return;
            }
            const activeToken = token;
            const controller = new AbortController();
            authorizationController = controller;
            const timeout = setTimeout(() => controller.abort(), 15000);
            setStatus('正在验证 BKPlayer 播放授权…');
            parentMessage('connecting');
            try {
                const response = await fetch(`/api/public/collectors/${catalog.type}/${encodeURIComponent(catalog.id)}/playback`, {
                    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ episode: catalog.episode, age: catalog.age === '1' ? '1' : '' }),
                });
                const data = await response.json();
                if (activeToken !== token || controller.signal.aborted)
                    return;
                if (!response.ok) {
                    const code = Object.hasOwn(playbackMessages, data?.errorCode) ? data.errorCode : 'PLAYER_PROVIDER_UNAVAILABLE';
                    fail(response.status === 429 ? '播放请求较多，请稍后再试' : playbackMessages[code], code, data?.retryAfterSeconds || 10);
                    return;
                }
                const url = new URL(data?.manifestUrl);
                if (url.origin !== 'https://parse.tmzyz.com' || !/^\/api\/mpd\/[A-Za-z0-9_-]{8,512}$/.test(url.pathname) || url.search || url.hash || url.username || url.password)
                    throw Error('invalid_authorization');
                authorizedBk = true;
                sourceIsHls = true;
                candidates = [url.href];
                candidateIndex = 0;
                void loadCandidate();
            }
            catch (_) {
                if (activeToken === token)
                    fail('播放授权暂时不可用，请稍后重新连接', 'PLAYER_PROVIDER_UNAVAILABLE', 10);
            }
            finally {
                clearTimeout(timeout);
                if (authorizationController === controller)
                    authorizationController = null;
            }
        }
        function start(episode) {
            destroy();
            if (shortFeedMode) {
                shortMuted = episode?.muted !== false;
                pausedByUser = episode?.paused === true;
                resumeAt = Math.max(0, Math.min(14400, Number(episode?.resumeAt) || 0));
            }
            lastEpisode = episode;
            startedAt = performance.now();
            firstFrameSent = false;
            bufferingSent = false;
            if (episode?.provider === 'bkplayer' || /^tmplayer:/i.test(String(episode?.url || ''))) {
                if (episode?.catalog) {
                    void startAuthorizedBk(episode);
                    return;
                }
                loadBkPlayer(episode);
                return;
            }
            sourceIsHls = isHls(episode?.url);
            candidates = [directSource(episode?.url)].filter(Boolean);
            candidateIndex = 0;
            setStatus('正在准备播放线路…');
            if (!candidates.length) {
                fail('未找到有效播放地址', 'PLAYER_SOURCE_MISSING');
                return;
            }
            loadCandidate();
        }
        retryButton?.addEventListener('click', () => {
            if (!lastEpisode || performance.now() < retryAt)
                return;
            const episode = lastEpisode;
            parentMessage('retrying');
            start(episode);
        });
        actionButton?.addEventListener?.('click', () => {
            if (embeddedState && !embeddedState.started) {
                stopEmbeddedAttempts();
                embeddedState.paused = false;
                embeddedState.attempt = 0;
                showAction();
                requestEmbeddedPlay(embeddedState);
            }
            else if (video) {
                pausedByUser = false;
                video.muted = shortFeedMode ? shortMuted : false;
                if (!video.volume)
                    video.volume = DEFAULT_VOLUME;
                showAction();
                setStatus('', false);
                requestPlay(token);
            }
        });
        addEventListener('message', (event) => {
            if (embeddedPlayer && event.source === embeddedPlayer.contentWindow && event.origin === BK_ORIGIN) {
                const state = embeddedState;
                if (!state || !currentEmbedded(state) || event.data?.source !== 'player-tmzyz')
                    return;
                if (event.data.action === 'playing') {
                    state.started = true;
                    state.paused = false;
                    stopEmbeddedAttempts();
                    clearTimeout(startupTimer);
                    setStatus('', false);
                    showAction();
                    parentMessage('playing');
                }
                else if (event.data.action === 'paused') {
                    state.paused = true;
                    stopEmbeddedAttempts();
                    clearTimeout(startupTimer);
                    if (!state.started) {
                        showAction('点击播放');
                        parentMessage('autoplay-blocked');
                    }
                }
                return;
            }
            if (event.source !== parent || event.origin !== location.origin || !event.data || event.data.source !== 'ng-player-v12')
                return;
            if (event.data.action === 'destroy') {
                destroy();
                return;
            }
            if (shortFeedMode && event.data.action === 'control') {
                shortControl(event.data.command, event.data.value);
                return;
            }
            if (event.data.action === 'play')
                start(event.data.episode || {});
        });
        addEventListener('pagehide', destroy);
        if (parent === window)
            setStatus('请从影片详情打开播放器');
        else {
            handshakeTimer = setTimeout(() => {
                setStatus('尚未收到播放地址，请关闭后重新打开');
                parentMessage('error', { message: '播放地址准备超时，请重新打开' });
            }, 15000);
            parentMessage('ready');
        }
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', mountPlayer, { once: true });
    else
        mountPlayer();
})();
