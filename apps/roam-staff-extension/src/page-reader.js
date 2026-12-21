/*
 * The Advance Fleet Card (JAA) page reader. Runs in the JAA tab only.
 *
 * It never reads cookies, never reads or fills the password, never clicks
 * Log In or any other control. When asked, it posts the report page's own
 * Company Transactions form with a same-origin fetch (reading only), then reads
 * that report's CSV export as text in memory. Nothing is saved to a file.
 */
(function () {
  'use strict';

  const J = globalThis.RoamStaffJaa;
  const BAR_ID = 'roam-staff-bar-root';
  const dev = J.isDevManifest(chrome.runtime.getManifest());
  if (!J.isAllowedJaaOrigin(location.origin, dev)) return;

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function isSignInPage() {
    return J.isSignInPath(location.pathname) || Boolean(document.querySelector('input[type="password"]'));
  }

  function isReportPage(doc) {
    return Boolean(doc.getElementById(J.SEL.company));
  }

  function pageKind() {
    if (isSignInPage()) return 'sign_in';
    if (/\/reports\/myreports\.aspx$/i.test(location.pathname) && isReportPage(document)) return 'report';
    return 'other';
  }

  /** Describe the report form's fields (names and values only; never a password field). */
  function describeForm(form) {
    const out = [];
    Array.from(form.elements || []).forEach(function (el) {
      const tag = String(el.tagName || '').toLowerCase();
      if (!['input', 'select', 'textarea', 'button'].includes(tag)) return;
      const type = String(el.type || '').toLowerCase();
      if (type === 'password') return;
      const field = {
        tag: tag,
        type: tag === 'select' ? (el.multiple ? 'select-multiple' : 'select-one') : type,
        name: el.name || '',
        id: el.id || '',
        disabled: Boolean(el.disabled),
        checked: Boolean(el.checked),
        multiple: Boolean(el.multiple),
        value: tag === 'select' ? '' : String(el.value == null ? '' : el.value),
        text: tag === 'button' ? (el.textContent || '').trim() : '',
      };
      if (tag === 'select') {
        field.options = Array.from(el.options || []).map(function (o) {
          return { value: o.value, text: (o.textContent || '').replace(/\s+/g, ' ').trim(), selected: Boolean(o.selected) };
        });
      }
      out.push(field);
    });
    return out;
  }

  /** The form that holds the company select, from the live page or a fetched answer. */
  function reportFormFrom(doc) {
    const select = doc.getElementById(J.SEL.company);
    const form = select && select.closest('form');
    if (!form) return null;
    let action;
    try { action = new URL(form.getAttribute('action') || location.href, location.href); } catch (_) { return null; }
    if (action.origin !== location.origin) return null;
    return { fields: describeForm(form), action: action.href };
  }

  // The latest form (its hidden page state changes after every report run).
  let lastForm = null;

  function inspect() {
    const kind = pageKind();
    if (kind !== 'report') return { ok: true, page: kind, path: location.pathname };
    const form = reportFormFrom(document);
    if (!form) return { ok: false, page: 'report', reason: 'site_changed' };
    lastForm = lastForm || form;
    const company = form.fields.find(function (f) { return f.id === J.SEL.company; });
    return {
      ok: true,
      page: 'report',
      path: location.pathname,
      companies: (company && company.options || []).map(function (o) { return { value: o.value, text: o.text }; }),
    };
  }

  async function runReportAndExport(request) {
    if (!lastForm) lastForm = reportFormFrom(document);
    if (!lastForm) return { ok: false, reason: 'site_changed' };
    const built = J.buildReportEntries(lastForm.fields, {
      companyValue: request.companyValue,
      fromDate: request.fromDate,
      toDate: request.toDate,
    });
    if (!built.ok) return { ok: false, reason: built.reason };

    const body = new URLSearchParams();
    built.entries.forEach(function (pair) { body.append(pair[0], pair[1]); });
    let res;
    let html;
    try {
      res = await fetch(lastForm.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'follow',
      });
      html = await res.text();
    } catch (_) {
      return { ok: false, reason: 'site_down' };
    }
    let landed = null;
    try { landed = new URL(res.url); } catch (_) { landed = null; }
    if ((landed && J.isSignInPath(landed.pathname)) || J.hasPasswordField(html)) return { ok: false, reason: 'signed_out' };
    if (res.status >= 500) return { ok: false, reason: 'site_down' };
    if (res.status !== 200) return { ok: false, reason: 'site_changed' };

    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const nextForm = reportFormFrom(parsed);
    if (nextForm) lastForm = nextForm;
    const base = J.extractExportUrlBase(html);
    const csvUrl = J.exportCsvUrl(base, location.origin);
    if (!csvUrl) return { ok: false, reason: 'site_changed' };

    await sleep(Math.max(J.REQUEST_GAP_MS, Number(request.gapMs) || 0));

    let answer;
    try {
      const exp = await fetch(csvUrl, { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'follow' });
      const text = await exp.text();
      answer = { status: exp.status, url: exp.url, contentType: exp.headers.get('content-type') || '', text: text };
    } catch (_) {
      answer = { networkError: true };
    }
    const verdict = J.classifyExport(answer);
    if (!verdict.ok) return { ok: false, reason: verdict.reason };
    return { ok: true, csv: answer.text };
  }

  // ---- the slim Roam bar ----
  let barHost = null;
  let barMessage = null;
  let barButton = null;

  function ensureBar() {
    if (barHost && barHost.isConnected) return;
    barHost = document.createElement('div');
    barHost.id = BAR_ID;
    barHost.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; right: 0; height: 44px; z-index: 2147483647;';
    const shadow = barHost.attachShadow({ mode: 'closed' });
    const wrap = document.createElement('div');
    wrap.style.cssText = 'height:44px;box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:0 16px;background:#312e81;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    barMessage = document.createElement('span');
    barMessage.style.cssText = 'flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    barButton = document.createElement('button');
    barButton.type = 'button';
    barButton.textContent = 'Stop';
    barButton.style.cssText = 'min-height:36px;border:0;border-radius:8px;background:#fff;color:#312e81;font:600 14px system-ui,sans-serif;padding:7px 16px;cursor:pointer';
    barButton.addEventListener('click', function () {
      chrome.runtime.sendMessage({ type: 'JAA_STOP_FROM_BAR' }).catch(function () {});
    });
    wrap.appendChild(barMessage);
    wrap.appendChild(barButton);
    shadow.appendChild(wrap);
    (document.documentElement || document.body).appendChild(barHost);
  }

  function setBar(message, showStop) {
    ensureBar();
    if (barMessage) barMessage.textContent = message;
    if (barButton) barButton.style.display = showStop ? '' : 'none';
  }

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || typeof message !== 'object') return false;
    if (message.type === 'JAA_WHERE') {
      try { sendResponse(inspect()); } catch (_) { sendResponse({ ok: false, page: 'other', reason: 'site_changed' }); }
      return true;
    }
    if (message.type === 'JAA_EXPORT') {
      runReportAndExport(message.request || {})
        .then(sendResponse)
        .catch(function () { sendResponse({ ok: false, reason: 'site_down' }); });
      return true;
    }
    if (message.type === 'JAA_BAR') {
      setBar(String(message.text || ''), Boolean(message.showStop));
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  chrome.runtime.sendMessage({ type: 'JAA_HELLO' }).then(function (reply) {
    if (reply && reply.active) setBar(reply.text || 'Roam is waiting for you to sign in.', reply.showStop !== false);
  }).catch(function () {});

  chrome.runtime.sendMessage({ type: 'JAA_PAGE_READY', pageKind: pageKind(), path: location.pathname }).catch(function () {});

  // An open port keeps the MV3 worker alive while a pull is in progress. No data is sent on it.
  try {
    const keepAlive = chrome.runtime.connect({ name: 'roam-staff-keepalive' });
    keepAlive.onDisconnect.addListener(function () {
      try { void chrome.runtime.lastError; } catch (_) { /* extension reloaded */ }
    });
  } catch (_) { /* extension reloaded */ }
})();
