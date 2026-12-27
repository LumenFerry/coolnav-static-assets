(() => {
    'use strict';
    const SPRITES = Object.freeze({
        bet: [0, .5224489796],
        crash: [2, 2.5741269841],
        takeoff: [6, 1.5151020408],
        cashout: [9, 4.0228571429],
    });
    function eventCues(events) {
        const phases = new Set();
        return events.flatMap(event => {
            if (event.type === 'reserved' || event.type === 'cancelled')
                return ['bet'];
            if (event.type === 'cashout')
                return event.multiplier > 1 ? ['cashout'] : [];
            if (event.type === 'takeoff' || (event.type === 'crash' && event.index == null)) {
                if (phases.has(event.type))
                    return [];
                phases.add(event.type);
                return [event.type];
            }
            return [];
        });
    }
    function create({ canPlay = () => true } = {}) {
        const active = new Set();
        function play(name) {
            const clip = SPRITES[name];
            if (!clip || !canPlay())
                return false;
            const [start, duration] = clip;
            const end = start + duration;
            let player;
            try {
                player = new Audio('/flight-game/assets/audio-sprite.mp3?v=1');
            }
            catch {
                return false;
            }
            player.preload = 'auto';
            player.volume = 0;
            let stopped = false, positioned = false, stopTimer = 0, loadTimer = 0;
            const handlers = {};
            const stop = () => {
                if (stopped)
                    return;
                stopped = true;
                window.clearTimeout(stopTimer);
                window.clearTimeout(loadTimer);
                Object.entries(handlers).forEach(([event, handler]) => player.removeEventListener(event, handler));
                player.pause();
                player.removeAttribute('src');
                player.load();
                active.delete(stop);
            };
            const position = () => {
                if (stopped || !canPlay()) {
                    stop();
                    return false;
                }
                if (positioned)
                    return true;
                if (player.readyState < 1)
                    return false;
                try {
                    player.currentTime = start;
                    positioned = true;
                    player.volume = .3;
                    return true;
                }
                catch {
                    stop();
                    return false;
                }
            };
            const finishClip = () => {
                if (stopped)
                    return;
                if (!canPlay() || player.currentTime >= end - .001) {
                    stop();
                    return;
                }
                stopTimer = window.setTimeout(finishClip, Math.max(8, Math.min(50, (end - player.currentTime) * 1000)));
            };
            const scheduleEnd = () => {
                if (!position() || player.paused)
                    return;
                window.clearTimeout(loadTimer);
                window.clearTimeout(stopTimer);
                loadTimer = window.setTimeout(stop, 10000);
                const remaining = Math.max(0, end - player.currentTime);
                stopTimer = window.setTimeout(finishClip, Math.ceil(remaining * 1000));
            };
            Object.assign(handlers, {
                loadedmetadata: position,
                playing: scheduleEnd,
                seeked: scheduleEnd,
                waiting: () => { window.clearTimeout(stopTimer); window.clearTimeout(loadTimer); loadTimer = window.setTimeout(stop, 10000); },
                timeupdate: () => { if (!canPlay() || (positioned && player.currentTime >= end))
                    stop(); },
                ended: stop,
                error: stop,
            });
            Object.entries(handlers).forEach(([event, handler]) => player.addEventListener(event, handler));
            if (active.size >= 12)
                active.values().next().value();
            active.add(stop);
            loadTimer = window.setTimeout(stop, 10000);
            try {
                position();
                if (stopped)
                    return false;
                player.play()?.catch?.(stop);
                return true;
            }
            catch {
                stop();
                return false;
            }
        }
        return Object.freeze({ play, stop: () => [...active].forEach(stop => stop()) });
    }
    window.NGFlightAudio = Object.freeze({ create, eventCues });
})();
