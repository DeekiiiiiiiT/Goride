/*
 * Roam Fleet page bridge. The extension talks to the fleet page through a
 * same-window, same-origin message channel and uses that page's origin for
 * ticket-only save calls. It never reads the page's sign-in token.
 */
(function () {
  'use strict';
  /** The store build turns this off (scripts/build-extension.mjs). */
  const DEV_BUILD = true;
  const CHANNEL = 'roam-ttag';
  const version = chrome.runtime.getManifest().version;
  document.documentElement.dataset.roamTtagExtension = version;

  function post(type, payload, requestId) {
    window.postMessage({ channel: CHANNEL, type: type, requestId: requestId || null, ...(payload || {}) }, location.origin);
  }

  function allowedApiBase(value) {
    if (value === 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/fleet-toll') return true;
    if (!DEV_BUILD) return false;
    try {
      const u = new URL(value);
      return u.protocol === 'http:' &&
        (u.hostname === 'localhost' || u.hostname === '127.0.0.1') &&
        ['3002', '3003', '3004', '5181', '5191', '5201', '54321', '54421', '54521'].includes(u.port) &&
        u.pathname.replace(/\/+$/, '').endsWith('/functions/v1/fleet-toll');
    } catch (_) {
      return false;
    }
  }

  async function apiRequest(request) {
    const apiBase = String(request && request.apiBase || '').replace(/\/+$/, '');
    const path = String(request && request.path || '');
    const method = String(request && request.method || 'GET').toUpperCase();
    if (!allowedApiBase(apiBase) || !path.startsWith('/toll/ttag/pull/')) {
      return { ok: false, status: 0, body: { code: 'NOT_ALLOWED', message: 'That API request is not allowed.' } };
    }
    if (!['GET', 'POST'].includes(method)) {
      return { ok: false, status: 0, body: { code: 'NOT_ALLOWED', message: 'That API method is not allowed.' } };
    }
    const headers = {
      'Content-Type': 'application/json',
      apikey: String(request.publicKey || ''),
      Authorization: 'Bearer ' + String(request.publicKey || ''),
    };
    if (request.ticket) headers['X-TTag-Pull-Ticket'] = String(request.ticket);
    try {
      const res = await fetch(apiBase + path, {
        method: method,
        headers: headers,
        body: method === 'GET' ? undefined : JSON.stringify(request.body ?? {}),
        credentials: 'omit',
        cache: 'no-store',
      });
      let body = null;
      try { body = await res.json(); } catch (_) { body = null; }
      return { ok: res.ok, status: res.status, body: body };
    } catch (_) {
      return { ok: false, status: 0, body: { code: 'NETWORK', message: 'The Roam server did not answer.' } };
    }
  }

  /**
   * After the extension is reloaded or updated, this old copy of the bridge is cut off:
   * chrome.runtime throws "Extension context invalidated". Tell the page to reload instead.
   */
  function isStale() {
    try { return !chrome.runtime || !chrome.runtime.id; } catch (_) { return true; }
  }

  function send(message) {
    try {
      if (isStale()) return Promise.reject(new Error('stale'));
      return chrome.runtime.sendMessage(message);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.channel !== CHANNEL) return;

    if (data.type === 'ROAM_TTAG_PING') {
      if (isStale()) {
        post('ROAM_TTAG_PONG', { version: version, extensionVersion: version, busy: false, stale: true }, data.requestId);
        return;
      }
      send({ type: 'ROAM_TTAG_STATE' })
        .then(function (state) { post('ROAM_TTAG_PONG', { version: version, extensionVersion: version, busy: Boolean(state && state.busy) }, data.requestId); })
        .catch(function () { post('ROAM_TTAG_PONG', { version: version, extensionVersion: version, busy: false }, data.requestId); });
      return;
    }
    if (data.type === 'ROAM_TTAG_START') {
      send({ type: 'ROAM_TTAG_START', payload: data.payload || {} })
        .then(function (response) { post('ROAM_TTAG_RESPONSE', { response: response || null }, data.requestId); })
        .catch(function (error) {
          const stale = isStale();
          post('ROAM_TTAG_RESPONSE', { response: {
            ok: false,
            code: stale ? 'EXTENSION_RELOADED' : 'EXTENSION_ERROR',
            message: stale ? 'The Roam extension was updated. Reload this page.' : String(error && error.message || error),
          } }, data.requestId);
        });
      return;
    }
    if (data.type === 'ROAM_TTAG_CANCEL') {
      send({ type: 'ROAM_TTAG_CANCEL', payload: data.payload || {} }).catch(function () {});
      return;
    }
    if (data.type === 'ROAM_TTAG_OPEN') {
      send({ type: 'ROAM_TTAG_OPEN' }).catch(function () {});
    }
  });

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || typeof message !== 'object') return false;
    if (message.type === 'ROAM_TTAG_API') {
      apiRequest(message.request || {}).then(sendResponse);
      return true;
    }
    if (message.type === 'ROAM_TTAG_EVENT') {
      post('ROAM_TTAG_EVENT', { event: message.event || null });
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === 'ROAM_TTAG_RESULT') {
      post('ROAM_TTAG_RESULT', { result: message.result || null });
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  post('ROAM_TTAG_READY', { version: version, extensionVersion: version });
  window.dispatchEvent(new CustomEvent('roam-ttag-extension-ready', { detail: { version: version } }));
})();
