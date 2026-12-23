/* Passes messages between Dominion's page and the extension. Never reads the page or its sign-in. */
(function () {
  'use strict';
  const CHANNEL = 'roam-jaa';
  const post = (m) => window.postMessage({ ...m, channel: CHANNEL, to: 'page' }, location.origin);
  document.documentElement.dataset.roamJaa = chrome.runtime.getManifest().version;

  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (e.source !== window || e.origin !== location.origin || !m || m.channel !== CHANNEL || m.to !== 'extension') return;
    if (m.type !== 'START' && m.type !== 'STOP') return;
    try {
      const r = await chrome.runtime.sendMessage({ type: m.type, id: m.id });
      if (m.type === 'START') post(r && r.ok ? { type: 'STEP', id: m.id, step: 'opened' } : { type: 'DONE', id: m.id, reason: 'reload' });
    } catch (_) {
      // The extension was updated while this page was open: this copy is cut off from it.
      post({ type: 'DONE', id: m.id, reason: 'reload' });
    }
  });
  chrome.runtime.onMessage.addListener((m) => {
    if (m && (m.type === 'STEP' || m.type === 'DONE')) post(m);
  });
})();
