/* Anonymous usage analytics for every web app (/app pages). Same events and names as Usage.swift.
   Include with <script src="/usage.js" data-app="okayist" defer></script>.
   CSP: add https://us.i.posthog.com to connect-src. No cookies; install id in localStorage.
   Respects Do Not Track / Global Privacy Control and the in-page "Share anonymous usage" switch. */
(function () {
  var KEY = 'phc_wZtTHCP7BnUpqKTjt3sKaaasw7uDvL45wW3EckXEVRFh', URL = 'https://us.i.posthog.com/batch/';
  var s = document.currentScript, app = (s && s.dataset.app) || '';
  var off = navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true ||
            localStorage.getItem('usage.optout') === '1';
  var id = localStorage.getItem('usage.install');
  if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); localStorage.setItem('usage.install', id); }
  var session = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  var q = [], screen = '', openedAt = Date.now(), maxScroll = 0;
  var platform = /iPhone|Android.+Mobile/.test(navigator.userAgent) ? 'web_phone' : 'web';

  function log(name, props) {
    if (off || !KEY) return;
    var p = Object.assign({}, props || {}, { distinct_id: id, $process_person_profile: false, $session_id: session,
      app: app, platform: platform, $lib: 'developist-usage' });
    q.push({ event: name, timestamp: new Date().toISOString(), properties: p });
    if (q.length >= 20) flush();
  }
  function flush(beacon) {
    if (!q.length) return;
    var body = JSON.stringify({ api_key: KEY, batch: q.splice(0, 100) });
    // text/plain keeps the request "simple": browsers refuse a cross-site beacon or keepalive
    // fetch with an application/json body, and PostHog reads the JSON either way.
    if (beacon && navigator.sendBeacon && navigator.sendBeacon(URL, new Blob([body], { type: 'text/plain' }))) return;
    fetch(URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: body, keepalive: true }).catch(function () {});
  }
  function endScreen() {
    if (!screen) return;
    log('screen_time', { screen: screen, seconds: String(Math.round((Date.now() - openedAt) / 1000)) });
    log('scroll_depth', { area: 'page', percent: String(maxScroll), screen: screen });
  }
  window.usage = {
    screen: function (name, props) { endScreen(); screen = name; openedAt = Date.now(); maxScroll = 0;
      log('$screen', Object.assign({ $screen_name: name }, props || {})); },
    tap: function (control, props) { log('tap', Object.assign({ control: control, screen: screen }, props || {})); },
    step: function (flow, step, props) { log('flow_step', Object.assign({ flow: flow, step: step }, props || {})); },
    log: log,
    setSharing: function (on) { off = !on; localStorage.setItem('usage.optout', on ? '0' : '1'); if (!on) q = []; },
    get sharing() { return !off; }
  };
  // Any element with data-track="control_id" counts as a named tap. Nothing typed is ever read.
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-track]');
    if (el) window.usage.tap(el.getAttribute('data-track'));
  }, true);
  addEventListener('scroll', function () {
    var h = document.documentElement, max = h.scrollHeight - h.clientHeight;
    if (max > 0) maxScroll = Math.max(maxScroll, Math.round(100 * h.scrollTop / max));
  }, { passive: true });
  addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { endScreen(); openedAt = Date.now(); maxScroll = 0; flush(true); } });
  addEventListener('pagehide', function () { flush(true); });
  setInterval(flush, 10000); // short visits never reach 20 events, so send what we have every 10 s
  log('app_open');
  flush();
})();
