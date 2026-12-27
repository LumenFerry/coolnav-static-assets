(function () {
    'use strict';
    var PAGE = window.location.href;
    var REF = document.referrer || '';
    function done() {}
    function send(nonce) {
        var body = new URLSearchParams();
        body.append('nonce', nonce);
        body.append('page', PAGE);
        body.append('referer', REF);
        fetch('/api/visit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
            body: body.toString(),
            keepalive: true
        }).then(function (r) { return r.json(); }).then(done).catch(done);
    }
    function boot() {
        fetch('/api/visit/nonce', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
            .then(function (r) { return r.json(); })
            .then(function (res) { if (res && res.ok && res.nonce) send(res.nonce); })
            .catch(done);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
