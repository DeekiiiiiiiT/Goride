/*
 * The Advance Fleet Card (JAA) page reader. Runs in the JAA tab only.
 *
 * It never reads cookies, never reads or fills the password and never clicks
 * Log In. On the Company Transactions report page only, it does what a person
 * does: sets the company, department, approval and dates, presses Run Report,
 * then clicks "Switch to raw view" on the drawn report (JAA gives the Raw file
 * only from that view). It then reads the Raw CSV export as text in memory.
 * Nothing is saved to a file.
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

  function inspect() {
    const kind = pageKind();
    if (kind !== 'report') return { ok: true, page: kind, path: location.pathname };
    const form = reportFormFrom(document);
    if (!form) return { ok: false, page: 'report', reason: 'site_changed' };
    const company = form.fields.find(function (f) { return f.id === J.SEL.company; });
    return {
      ok: true,
      page: 'report',
      path: location.pathname,
      companies: (company && company.options || []).map(function (o) { return { value: o.value, text: o.text }; }),
    };
  }

  /** The live page's control for a described field (by id, else by name). */
  function liveControl(form, field) {
    if (!field) return null;
    if (field.id) {
      const el = document.getElementById(field.id);
      if (el && form.contains(el)) return el;
    }
    const named = field.name ? form.elements.namedItem(field.name) : null;
    return named && named.tagName ? named : null;
  }

  function selectValue(select, value) {
    let found = false;
    Array.from(select.options || []).forEach(function (o) {
      const pick = String(o.value) === String(value) && !found;
      o.selected = pick;
      if (pick) found = true;
    });
    return found && String(select.value) === String(value);
  }

  /** Step 1: fill in the report form and press Run Report (the page reloads with the drawn report). */
  function runReport(request) {
    if (isSignInPage()) return { ok: false, reason: 'signed_out' };
    const select = document.getElementById(J.SEL.company);
    const form = select && select.closest('form');
    const described = reportFormFrom(document);
    if (!form || !described) return { ok: false, reason: 'site_changed' };
    const built = J.buildReportEntries(described.fields, {
      companyValue: request.companyValue,
      fromDate: request.fromDate,
      toDate: request.toDate,
    });
    if (!built.ok) return { ok: false, reason: built.reason };
    const from = J.toJaaDate(request.fromDate);
    const to = J.toJaaDate(request.toDate);
    const dates = J.findDateFields(described.fields);
    const run = liveControl(form, J.findRunButton(described.fields));
    const fromEl = liveControl(form, dates && dates.from);
    const toEl = liveControl(form, dates && dates.to);
    const department = document.getElementById(J.SEL.department);
    const approved = document.getElementById(J.SEL.approved);
    if (!run || !fromEl || !toEl || !department || !approved) return { ok: false, reason: 'site_changed' };
    const report = document.getElementById(J.SEL.report);
    const picked = report && report.selectedOptions && report.selectedOptions[0];
    // Never change the report picker (it reloads the page by itself); only check it.
    if (!picked || !J.isCompanyTransactionsReport(report.value, picked.textContent)) return { ok: false, reason: 'site_changed' };
    if (!selectValue(select, request.companyValue)) return { ok: false, reason: 'wrong_account' };
    if (!selectValue(department, '0') || !selectValue(approved, '0')) return { ok: false, reason: 'site_changed' };
    fromEl.value = from;
    toEl.value = to;
    if (fromEl.value !== from || toEl.value !== to) return { ok: false, reason: 'site_changed' };
    // Press it after this answer has gone back (the page unloads), unless the pull was stopped meanwhile.
    setTimeout(function () {
      stillActive().then(function (active) { if (active) run.click(); });
    }, 50);
    return { ok: true };
  }

  function pageScriptsText() {
    return Array.from(document.scripts || []).map(function (s) { return s.text || s.textContent || ''; }).join('\n');
  }

  const RAW_WAIT_MS = 90 * 1000;
  const LINK_WAIT_MS = 60 * 1000;

  /** Is this tab's pull still running? (Stop in Roam or on the bar ends it.) */
  function stillActive() {
    return chrome.runtime.sendMessage({ type: 'JAA_HELLO' })
      .then(function (reply) { return Boolean(reply && reply.active); })
      .catch(function () { return false; });
  }

  /** 1/5/2026, 01/05/2026 and "01/05/2026 12:00:00 AM" are the same day (the site may redraw the box either way). */
  function sameJaaDate(shown, wanted) {
    const re = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/;
    const a = String(shown || '').trim().match(re);
    const b = String(wanted || '').trim().match(re);
    return Boolean(a && b && Number(a[1]) === Number(b[1]) && Number(a[2]) === Number(b[2]) && a[3] === b[3]);
  }

  /** Step 2 (on the reloaded page): check it shows our run, click "Switch to raw view", read the Raw CSV. */
  async function rawExport(request) {
    const kind = pageKind();
    if (kind === 'sign_in') return { ok: false, reason: 'signed_out' };
    if (kind !== 'report') return { ok: false, reason: 'site_changed' };
    const select = document.getElementById(J.SEL.company);
    const described = reportFormFrom(document);
    const dates = described && J.findDateFields(described.fields);
    const form = select && select.closest('form');
    const fromEl = form && liveControl(form, dates && dates.from);
    const toEl = form && liveControl(form, dates && dates.to);
    // The drawn report must be the one we asked for (company and dates kept after Run Report).
    if (!fromEl || !toEl || String(select.value) !== String(request.companyValue) ||
        !sameJaaDate(fromEl.value, J.toJaaDate(request.fromDate)) || !sameJaaDate(toEl.value, J.toJaaDate(request.toDate))) {
      return { ok: false, reason: 'site_changed' };
    }
    // A big report may be drawn a moment after the page loads: wait for the link a little.
    let link = null;
    const linkDeadline = Date.now() + LINK_WAIT_MS;
    while (true) {
      link = Array.from(document.querySelectorAll('a')).find(function (a) { return J.isRawLinkText(a.textContent); });
      if (link || Date.now() >= linkDeadline) break;
      if (isSignInPage()) return { ok: false, reason: 'signed_out' };
      await sleep(500);
    }
    if (!link) {
      // Drawn (its own export link is there) but no raw-view link: the site changed. Otherwise it never finished.
      return { ok: false, reason: J.extractExportUrlBase(pageScriptsText()) ? 'site_changed' : 'site_down' };
    }
    const before = J.findRawExportUrlBases(pageScriptsText());

    await sleep(Math.max(J.REQUEST_GAP_MS, Number(request.gapMs) || 0));
    if (!(await stillActive())) return { ok: false, reason: 'cancelled' };
    link.click();

    let base = null;
    const deadline = Date.now() + RAW_WAIT_MS;
    while (Date.now() < deadline) {
      await sleep(300);
      if (isSignInPage()) return { ok: false, reason: 'signed_out' };
      const found = J.findRawExportUrlBase(pageScriptsText(), before);
      if (found) { base = found; break; }
    }
    if (!base) return { ok: false, reason: 'site_down' };
    const csvUrl = J.exportCsvUrl(base, location.origin);
    if (!csvUrl) return { ok: false, reason: 'site_changed' };

    await sleep(Math.max(J.REQUEST_GAP_MS, Number(request.gapMs) || 0));
    if (!(await stillActive())) return { ok: false, reason: 'cancelled' };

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
    if (message.type === 'JAA_RUN') {
      try { sendResponse(runReport(message.request || {})); } catch (_) { sendResponse({ ok: false, reason: 'site_changed' }); }
      return true;
    }
    if (message.type === 'JAA_RAW_EXPORT') {
      rawExport(message.request || {})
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
