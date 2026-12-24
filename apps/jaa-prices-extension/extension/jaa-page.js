/*
 * Runs on JAA's site, and does nothing unless Dominion opened this tab.
 * Never reads cookies or the password, never types, never presses Log In, never saves a file.
 */
(async function () {
  'use strict';
  const R = globalThis.RoamJaaRules;
  const send = (m) => chrome.runtime.sendMessage(m).catch(() => null);
  const hello = await send({ type: 'HELLO' });
  if (!hello || !hello.run) return;

  let line = null;
  function bar(text) {
    if (!line) {
      const host = document.createElement('div');
      host.id = 'roam-jaa-bar';
      host.style.cssText = 'position:sticky;top:0;z-index:2147483647';
      line = document.createElement('div');
      line.setAttribute('role', 'status');
      line.style.cssText = 'padding:14px 16px;background:#0b1f26;color:#fff;font:600 16px system-ui,sans-serif;text-align:center';
      host.attachShadow({ mode: 'open' }).append(line);
      document.body.prepend(host);
    }
    line.textContent = text;
  }
  const waitForSignIn = () => {
    bar('Sign in to JAA. Roam carries on by itself.');
    return send({ type: 'STEP', step: 'sign_in' });
  };

  async function get(url) {
    const res = await fetch(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(90000) });
    if (!res.ok) throw new Error('status ' + res.status);
    return { path: new URL(res.url).pathname, text: await res.text() };
  }

  if (R.isSignIn(location.pathname, document.documentElement.innerHTML)) return waitForSignIn();
  bar('Roam is getting the fuel prices. Keep this tab open.');
  await send({ type: 'STEP', step: 'reading' });
  try {
    const page = await get(R.REPORT);
    if (R.isSignIn(page.path, page.text)) return waitForSignIn();
    const link = R.csvLink(page.text, location.origin);
    const file = link ? await get(link) : null;
    if (file && R.isSignIn(file.path, file.text)) return waitForSignIn();
    if (!file || !R.isPriceFile(file.text)) {
      bar("Roam couldn't read JAA's page. Go back to Dominion.");
      return send({ type: 'DONE', reason: 'changed' });
    }
    return send({ type: 'DONE', csv: file.text });
  } catch (_) {
    bar("JAA didn't answer. Go back to Dominion and try again.");
    return send({ type: 'DONE', reason: 'site_down' });
  }
})();
