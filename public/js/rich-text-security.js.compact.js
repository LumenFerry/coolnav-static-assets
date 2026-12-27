(function () {
    'use strict';
    var options = {
        ALLOWED_TAGS: ['b', 'strong', 'i', 'em', 'u', 'a', 'br', 'p', 'span'],
        ALLOWED_ATTR: ['href', 'target', 'rel', 'class'],
        ADD_URI_SAFE_ATTR: ['target', 'rel'],
        ALLOWED_URI_REGEXP: /^https?:\/\//i,
        ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_TRUSTED_TYPE: false,
    };
    if (window.DOMPurify && window.DOMPurify.isSupported)
        window.DOMPurify.addHook('afterSanitizeAttributes', function (node) {
            if (node.tagName === 'A' && node.getAttribute('target') === '_blank')
                node.setAttribute('rel', 'noopener noreferrer');
        });
    window.NGRichTextSecurity = Object.freeze({ sanitize: function (html) {
            var value = String(html == null ? '' : html);
            if (window.DOMPurify && window.DOMPurify.isSupported)
                return window.DOMPurify.sanitize(value, options);
            var node = document.createElement('span');
            node.textContent = value;
            return node.innerHTML;
        } });
})();
