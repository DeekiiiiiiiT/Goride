/*
 * Fleet Admin page bridge (roamfleet.co /admin pages). The extension talks to
 * the page through a same-window, same-origin message channel, and makes the
 * ticket-only save calls from this page's origin with the public key only.
 * It never reads the page's sign-in token.
 */
(function () {
  'use strict';
  const J = globalThis.RoamStaffJaa;
  const CHANNEL = 'roam-staff';
  const MAX_BODY_BYTES = 1024 * 1024;
  const version = chrome.runtime.getManifest().version;
  const dev = J.isDevManifest(chrome.runtime.getManifest());
  if (!J.isAllowedRoamSenderUrl(location.href, dev)) return;
  document.documentElement.dataset.roamStaffExtension = version;

  function post(type, payload, requestId) {
    window.postMessage({ channel: CHANNEL, type: type, requestId: requestId || null, ...(payload || {}) }, location.origin);
  }

  async function apiRequest(request) {
    const apiBase = String(request && request.apiBase || '').replace(/\/+$/, '');
    const path = String(request && request.path || '');
    if (!J.isAllowedApiBase(apiBase, dev) || !J.isAllowedApiPath(path) || !J.isPublicKey(request.publicKey)) {
      return { ok: false, status: 0, body: { code: 'NOT_ALLOWED', message: 'That request is not allowed.' } };
    }
    const body = JSON.stringify(request.body ?? {});
    if (body.length > MAX_BODY_BYTES) {
      return { ok: false, status: 0, body: { code: 'TOO_LARGE', message: 'That part is too large.' } };
    }
    const headers = {
      'Content-Type': 'application/json',
      apikey: String(request.publicKey),
      Authorization: 'Bearer ' + String(request.publicKey),
    };
    if (J.validTicket(request.ticket)) headers['X-JAA-Pull-Ticket'] = String(request.ticket);
    try {
      const res = await fetch(apiBase + path, {
        method: 'POST',
        headers: headers,
        body: body,
        credentials: 'omit',
        cache: 'no-store',
      });
      let resBody = null;
      try { resBody = await res.json(); } catch (_) { resBody = null; }
      return { ok: res.ok, status: res.status, body: resBody };
    } catch (_) {
      return { ok: false, status: 0, body: { code: 'NETWORK', message: 'The Roam server did not answer.' } };
    }
  }

  /** After the extension is reloaded, this old copy of the bridge is cut off. */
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

    if (data.type === 'ROAM_STAFF_PING') {
      if (isStale()) {
        post('ROAM_STAFF_PONG', { version: version, busy: false, stale: true }, data.requestId);
        return;
      }
      send({ type: 'ROAM_STAFF_STATE' })
        .then(function (state) { post('ROAM_STAFF_PONG', { version: version, busy: Boolean(state && state.busy), stale: false }, data.requestId); })
        .catch(function () { post('ROAM_STAFF_PONG', { version: version, busy: false, stale: isStale() }, data.requestId); });
      return;
    }
    if (data.type === 'ROAM_STAFF_JAA_START') {
      send({ type: 'ROAM_STAFF_JAA_START', payload: data.payload || {} })
        .then(function (response) { post('ROAM_STAFF_RESPONSE', { response: response || null }, data.requestId); })
        .catch(function () {
          const stale = isStale();
          post('ROAM_STAFF_RESPONSE', { response: {
            ok: false,
            code: stale ? 'EXTENSION_RELOADED' : 'EXTENSION_ERROR',
            message: stale ? 'The Roam staff reader was updated. Reload this page.' : 'Could not start the pull.',
          } }, data.requestId);
        });
      return;
    }
    if (data.type === 'ROAM_STAFF_JAA_CANCEL') {
      send({ type: 'ROAM_STAFF_JAA_CANCEL' }).catch(function () {});
      return;
    }
    if (data.type === 'ROAM_STAFF_JAA_OPEN') {
      send({ type: 'ROAM_STAFF_JAA_OPEN' }).catch(function () {});
    }
  });

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || typeof message !== 'object') return false;
    if (message.type === 'ROAM_STAFF_API') {
      apiRequest(message.request || {}).then(sendResponse);
      return true;
    }
    if (message.type === 'ROAM_STAFF_EVENT') {
      const e = message.event || {};
      post('ROAM_STAFF_EVENT', { phase: e.phase, label: e.label || '', runId: e.runId || null, step: e.step || null, steps: e.steps || null });
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === 'ROAM_STAFF_RESULT') {
      post('ROAM_STAFF_RESULT', {
        summary: message.summary || null,
        status: message.status || null,
        reason: message.reason || null,
        runId: message.runId || null,
      });
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  post('ROAM_STAFF_READY', { version: version });
})();
