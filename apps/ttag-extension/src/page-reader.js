/*
 * The single T-Tag page reader. It reads text from expected tables only.
 * It never reads cookies, never reads or fills a password, and never clicks or
 * changes a T-Tag control. On an unexpected heading it returns site_changed.
 */
(function () {
  'use strict';

  const P = globalThis.RoamTtagParse;
  const STYLE_ID = 'roam-ttag-bar-style';
  const BAR_ID = 'roam-ttag-bar-root';

  function normalizePath() {
    const p = location.pathname.replace(/\/+$/, '');
    return p || '/';
  }

  function isSignInPage() {
    return normalizePath() === '/sign-in' || Boolean(document.querySelector('input[type="password"]'));
  }

  function tableRows() {
    return Array.from(document.querySelectorAll('table')).map(function (table) {
      return Array.from(table.rows || []).map(function (row) {
        // T-Tag keeps hidden cells (class d-none) in its rows; read only what is on screen.
        return Array.from(row.cells || []).filter(function (cell) {
          try { return getComputedStyle(cell).display !== 'none'; } catch (_) { return true; }
        }).map(function (cell) {
          return (cell.innerText || cell.textContent || '').replace(/\s+/g, ' ').trim();
        });
      });
    });
  }

  function parseSomeTable(parser) {
    const tables = tableRows();
    let missing = ['table'];
    for (const rows of tables) {
      const result = parser(rows);
      if (result.ok) return result;
      if (Array.isArray(result.missing) && result.missing.length) missing = result.missing;
    }
    return { ok: false, missing: missing };
  }

  function currentPageNumber() {
    const n = Number(new URL(location.href).searchParams.get('page') || '1');
    return Number.isInteger(n) && n > 0 ? n : 1;
  }

  function hrefs() {
    return Array.from(document.querySelectorAll('a[href]')).map(function (a) {
      return a.getAttribute('href') || '';
    });
  }

  /** T-Tag pages its tables with a drop-down (e.g. #passageHistoryPaginations), not links. */
  function pagerSelectMax() {
    let max = 0;
    document.querySelectorAll('select').forEach(function (select) {
      if (!/paginat/i.test(select.id || '')) return;
      Array.from(select.options).forEach(function (option) {
        const n = Number(option.value || option.textContent);
        if (Number.isInteger(n) && n > max) max = n;
      });
    });
    return max;
  }

  function options() {
    return Array.from(document.querySelectorAll('select option')).map(function (option) {
      return { value: option.value || '', text: (option.textContent || '').replace(/\s+/g, ' ').trim() };
    }).filter(function (option) { return option.value !== ''; });
  }

  function readCurrentPage() {
    const path = normalizePath();
    if (isSignInPage()) {
      return { ok: true, page: 'sign_in', path: path };
    }

    if (path === '/etc-tag') {
      let result = parseSomeTable(P.parseTagsTable);
      if (!result.ok) {
        // Live T-Tag shows tags as cards, not a table.
        const cards = P.parseTagCardsText(document.body ? document.body.innerText : '');
        if (cards.ok) result = cards;
      }
      if (!result.ok) {
        return { ok: false, page: 'tags', reason: 'site_changed', missing: result.missing, path: path };
      }
      return {
        ok: true, page: 'tags', path: path, tags: result.tags,
        options: options(), hrefs: hrefs(), currentPage: currentPageNumber(),
      };
    }

    if (path === '/transaction-history') {
      const result = parseSomeTable(P.parsePassagesTable);
      if (!result.ok) {
        return { ok: false, page: 'history', reason: 'site_changed', missing: result.missing, path: path };
      }
      const page = currentPageNumber();
      return {
        ok: true, page: 'history', path: path, rows: result.rows, noRecords: Boolean(result.noRecords),
        options: options(), currentPage: page,
        maxPage: Math.max(P.pagerMaxPage(hrefs(), page), pagerSelectMax()),
      };
    }

    if (path === '/transaction-history-mytag') {
      const result = parseSomeTable(P.parseTopupsTable);
      if (!result.ok) {
        return { ok: false, page: 'topups', reason: 'site_changed', missing: result.missing, path: path };
      }
      const page = currentPageNumber();
      return {
        ok: true, page: 'topups', path: path, topups: result.topups, noRecords: Boolean(result.noRecords),
        currentPage: page, maxPage: Math.max(P.pagerMaxPage(hrefs(), page), pagerSelectMax()),
      };
    }

    if (path === '/transaction-history-rebate') {
      const result = parseSomeTable(P.parseRebatesTable);
      if (!result.ok) {
        return { ok: false, page: 'rebates', reason: 'site_changed', missing: result.missing, path: path };
      }
      const page = currentPageNumber();
      return {
        ok: true, page: 'rebates', path: path, rebates: result.rebates, noRecords: Boolean(result.noRecords),
        currentPage: page, maxPage: Math.max(P.pagerMaxPage(hrefs(), page), pagerSelectMax()),
      };
    }

    return {
      ok: false, page: 'unknown', reason: 'site_changed',
      missing: ['known T-Tag page'], path: path,
    };
  }

  /** T-Tag fills its tables and cards after the page loads; a read that is not settled yet is retried. */
  function settled(result) {
    if (!result || result.page === 'sign_in') return true;
    if (!result.ok) return false;
    if (result.page === 'tags') return (result.tags || []).length > 0;
    if (result.page === 'history') return (result.rows || []).length > 0 || result.noRecords;
    if (result.page === 'topups') return (result.topups || []).length > 0 || result.noRecords;
    if (result.page === 'rebates') return (result.rebates || []).length > 0 || result.noRecords;
    return true;
  }

  function safeRead() {
    try {
      return readCurrentPage();
    } catch (_) {
      return { ok: false, page: 'unknown', reason: 'site_changed', missing: ['readable page'] };
    }
  }

  async function readWhenSettled(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let result = safeRead();
    while (!settled(result) && Date.now() < deadline) {
      await new Promise(function (resolve) { setTimeout(resolve, 400); });
      result = safeRead();
    }
    return result;
  }

  let barText = null;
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
    barButton.style.cssText = 'border:0;border-radius:8px;background:#fff;color:#312e81;font:600 14px system-ui,sans-serif;padding:7px 16px;cursor:pointer';
    barButton.addEventListener('click', function () {
      chrome.runtime.sendMessage({ type: 'TTAG_STOP_FROM_BAR' }).catch(function () {});
    });
    wrap.appendChild(barMessage);
    wrap.appendChild(barButton);
    shadow.appendChild(wrap);
    (document.documentElement || document.body).appendChild(barHost);
  }

  function setBar(message, showStop) {
    barText = message;
    ensureBar();
    if (barMessage) barMessage.textContent = message;
    if (barButton) barButton.style.display = showStop ? '' : 'none';
  }

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || typeof message !== 'object') return false;
    if (message.type === 'ROAM_TTAG_READ') {
      readWhenSettled(12000).then(sendResponse);
      return true;
    }
    if (message.type === 'ROAM_TTAG_WHERE') {
      sendResponse({ pageKind: isSignInPage() ? 'sign_in' : 'other', path: normalizePath() });
      return true;
    }
    if (message.type === 'ROAM_TTAG_BAR') {
      setBar(String(message.text || ''), Boolean(message.showStop));
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  chrome.runtime.sendMessage({
    type: 'TTAG_HELLO',
    pageKind: isSignInPage() ? 'sign_in' : 'other',
    path: normalizePath(),
  }).then(function (reply) {
    if (reply && reply.active) {
      setBar(reply.text || 'Roam is waiting for you to sign in.', Boolean(reply.showStop || true));
    }
  }).catch(function () {});

  chrome.runtime.sendMessage({
    type: 'TTAG_PAGE_READY',
    pageKind: isSignInPage() ? 'sign_in' : 'other',
    path: normalizePath(),
  }).catch(function () {});

  // An open port keeps the MV3 worker alive while a pull is in progress. No data is sent on it.
  let keepAlive = null;
  try {
    keepAlive = chrome.runtime.connect({ name: 'ttag-keepalive' });
    keepAlive.onDisconnect.addListener(function () {
      // Chrome closes the line when the page goes into the back/forward cache; reading the reason
      // marks it as handled so it is not logged as an error.
      try { void chrome.runtime.lastError; } catch (_) { /* extension reloaded */ }
      keepAlive = null;
    });
  } catch (_) {
    keepAlive = null;
  }
})();
