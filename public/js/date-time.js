(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NGDateTime = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_TIME_ZONE = 'Asia/Shanghai';

  function timeZone(value) {
    var candidate = String(value || DEFAULT_TIME_ZONE).trim();
    try {
      new Intl.DateTimeFormat('en', { timeZone: candidate }).format(new Date(0));
      return candidate;
    } catch (_) {
      return DEFAULT_TIME_ZONE;
    }
  }

  function sourceTime(value, fallback) {
    var match = String(value || '').trim().match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
    if (!match) return fallback || '--:--:--';
    var hour = Number(match[1]);
    var minute = Number(match[2]);
    var second = Number(match[3] || 0);
    if (hour > 23 || minute > 59 || second > 59) return fallback || '--:--:--';
    return [hour, minute, second].map(function (part) { return String(part).padStart(2, '0'); }).join(':');
  }

  function sourceDateTime(date, time, fallback) {
    var dateMatch = String(date || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    var normalizedTime = sourceTime(time, '');
    if (!dateMatch || !normalizedTime) return fallback || '--';
    var month = Number(dateMatch[2]);
    var day = Number(dateMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return fallback || '--';
    return dateMatch[1] + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0') + ' ' + normalizedTime;
  }

  function parts(value, zone) {
    var date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    var formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone(zone),
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    });
    return formatter.formatToParts(date).reduce(function (result, part) {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});
  }

  function formatDateTime(value, options) {
    var config = options || {};
    var valueParts = parts(value, config.timeZone);
    if (!valueParts) return config.fallback || '--';
    return valueParts.year + '-' + valueParts.month + '-' + valueParts.day + ' '
      + valueParts.hour + ':' + valueParts.minute + ':' + valueParts.second;
  }

  function formatTime(value, options) {
    var config = options || {};
    var valueParts = parts(value, config.timeZone);
    if (!valueParts) return config.fallback || '--:--:--';
    return valueParts.hour + ':' + valueParts.minute + ':' + valueParts.second;
  }

  return Object.freeze({ DEFAULT_TIME_ZONE: DEFAULT_TIME_ZONE, sourceTime: sourceTime, sourceDateTime: sourceDateTime, formatTime: formatTime, formatDateTime: formatDateTime });
});
