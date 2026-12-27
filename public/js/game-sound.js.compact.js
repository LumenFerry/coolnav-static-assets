(() => {
    'use strict';
    let activated = false;
    const activate = event => { if (event.isTrusted)
        activated = true; };
    document.addEventListener('click', activate, { capture: true });
    document.addEventListener('keydown', activate, { capture: true });
    function create(game) {
        if (!['canada28', 'speed28', 'flight'].includes(game))
            throw new Error('Unknown game sound preference');
        const key = `ng-game-sound:v1:${game}`;
        let enabled = true;
        try {
            enabled = JSON.parse(localStorage.getItem(key) || 'null') !== false;
        }
        catch { }
        return Object.freeze({
            get enabled() { return enabled; },
            get activated() { return activated; },
            setEnabled(value) {
                enabled = Boolean(value);
                try {
                    localStorage.setItem(key, JSON.stringify(enabled));
                }
                catch { }
                return enabled;
            },
        });
    }
    window.NGGameSound = Object.freeze({ create });
})();
