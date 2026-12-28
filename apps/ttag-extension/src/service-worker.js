/*
 * Roam T-Tag pull orchestrator. MV3 service worker.
 *
 * Privacy rules: never reads/fills a password, never clicks or ticks anything,
 * never accesses cookies, never stores anything outside the active run.
 * Only parsed rows/balances go to the ticket-only Save rows endpoint.
 */
import {
  TTAG_ORIGIN,
  isAllowedApiBase,
  isAllowedRoamOrigin,
  isAllowedTtagOrigin,
  nextPageDelay,
  normalizeTagNumber,
  optionForTag,
  PAGE_GAP_MS,
  progressLabel,
  sameTag,
  sleep,
} from './core.js';
import { openOrFocusRunTab } from './run-tabs.js';
import { AGREE_PAGE, hasAgreed } from './agreement.js';

const STATE_KEY = 'roamTtagActiveRun';
const SIGNIN_ALARM = 'roam-ttag-sign-in-timeout';

class PullAbort extends Error {
  constructor({ status = 'failed', reason = 'site_down', skipFinish = false }) {
    super(reason || 'pull-stopped');
    this.status = status;
    this.reason = reason;
    this.skipFinish = skipFinish;
  }
}

let current = null;
let orchestrating = false;
let cancelResolve = null;
let cancelPromise = null;
let lastPageAt = 0;
const lastReady = new Map();
const readyWaiters = new Map();
const tabChangeWaiters = new Set();

function resetCancel() {
  cancelPromise = new Promise((resolve) => { cancelResolve = resolve; });
}

function signalCancel(abort) {
  if (cancelResolve) {
    const resolve = cancelResolve;
    cancelResolve = null;
    resolve(abort);
  }
}

async function raceAbort(promise) {
  if (!cancelPromise) return await promise;
  const value = await Promise.race([promise, cancelPromise]);
  if (value instanceof PullAbort) throw value;
  return value;
}

function abortCurrent(abort) {
  if (current) current.cancelled = abort.reason === 'cancelled' || abort.reason === 'sign_in_timeout';
  signalCancel(abort);
}

async function ensureState() {
  if (current) return current;
  const o = await chrome.storage.session.get(STATE_KEY);
  current = o[STATE_KEY] || null;
  return current;
}

async function saveState() {
  if (!current) return;
  await chrome.storage.session.set({ [STATE_KEY]: current });
}

async function clearRunState() {
  current = null;
  lastPageAt = 0;
  try { await chrome.storage.session.remove(STATE_KEY); } catch (_) { /* session is gone with the browser */ }
  try { await chrome.alarms.clear(SIGNIN_ALARM); } catch (_) { /* optional */ }
}

function recordReady(tabId, message) {
  const seq = (lastReady.get(tabId)?.seq || 0) + 1;
  const ready = {
    ...message,
    seq,
    at: Date.now(),
  };
  lastReady.set(tabId, ready);
  const list = readyWaiters.get(tabId) || [];
  const keep = [];
  for (const waiter of list) {
    if (ready.seq > waiter.afterSeq) {
      clearTimeout(waiter.timer);
      waiter.resolve(ready);
    } else {
      keep.push(waiter);
    }
  }
  if (keep.length) readyWaiters.set(tabId, keep); else readyWaiters.delete(tabId);
}

function waitForPageReady(tabId, { afterSeq = 0, timeout = 20000, timeoutAbort = null } = {}) {
  const existing = lastReady.get(tabId);
  if (existing && existing.seq > afterSeq) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const waiter = {
      afterSeq,
      resolve,
      timer: setTimeout(() => {
        const list = readyWaiters.get(tabId) || [];
        readyWaiters.set(tabId, list.filter((w) => w !== waiter));
        reject(timeoutAbort || new PullAbort({ status: 'failed', reason: 'site_down' }));
      }, timeout),
    };
    const list = readyWaiters.get(tabId) || [];
    list.push(waiter);
    readyWaiters.set(tabId, list);
  });
}

function notifyTabChanged() {
  for (const resolve of [...tabChangeWaiters]) {
    tabChangeWaiters.delete(resolve);
    resolve({ tabChanged: true });
  }
}

function waitForTabChange(timeout) {
  return new Promise((resolve) => {
    let timer = null;
    const done = (value) => {
      clearTimeout(timer);
      tabChangeWaiters.delete(done);
      resolve(value);
    };
    timer = setTimeout(() => done({ tabChanged: false }), Math.max(1, timeout));
    tabChangeWaiters.add(done);
  });
}

async function waitForReadyOrTabChange(tabId, afterSeq, timeout) {
  const ready = waitForPageReady(tabId, {
    afterSeq,
    timeout: Math.max(1, timeout),
    timeoutAbort: new PullAbort({ status: 'failed', reason: 'sign_in_timeout' }),
  });
  const changed = waitForTabChange(timeout);
  const first = await Promise.race([ready, changed]);
  if (first && first.tabChanged) return { tabChanged: true };
  return { ready: first };
}

async function sendBar(text, showStop) {
  if (!current?.ttagTabId) return;
  try {
    await chrome.tabs.sendMessage(current.ttagTabId, { type: 'ROAM_TTAG_BAR', text, showStop });
  } catch (_) { /* tab may have been closed */ }
}

async function emitProgress(event) {
  if (!current?.roamTabId) return;
  try {
    await chrome.tabs.sendMessage(current.roamTabId, { type: 'ROAM_TTAG_EVENT', event });
  } catch (_) { /* Roam tab may have been closed */ }
}

async function apiCall(path, method, body, retries = 2) {
  if (!current) return { ok: false, status: 0, body: { code: 'NO_RUN' } };
  const request = {
    apiBase: current.apiBase,
    publicKey: current.publicKey,
    ticket: current.ticket,
    path,
    method,
    body: body ?? null,
  };
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(current.roamTabId, {
        type: 'ROAM_TTAG_API',
        request,
      });
      if (res && typeof res === 'object' && typeof res.status === 'number') return res;
    } catch (_) {
      // The Roam tab may be reloading; retry briefly.
    }
    if (attempt < retries) await sleep(300);
  }
  return {
    ok: false,
    status: 0,
    body: { code: 'NETWORK', message: 'The Roam server did not answer.' },
  };
}

function serverStateAbort(body, fallbackStatus = 'failed') {
  if (body && body.active === false) {
    const status = body.status === 'failed' ? 'failed' : 'stopped';
    let reason = body.stopReason;
    if (!reason) {
      reason = status === 'failed' ? 'site_down' : 'cancelled';
    }
    return new PullAbort({ status, reason });
  }
  return new PullAbort({ status: fallbackStatus, reason: 'site_down' });
}

async function beforePage() {
  if (!current) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
  if (current.cancelled) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
  if (current.pagesRead >= current.pageCap) {
    throw new PullAbort({ status: 'stopped', reason: 'page_cap' });
  }
  const stateRes = await apiCall('/toll/ttag/pull/state', 'GET', null, 2);
  if (stateRes.status === 403) {
    throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
  }
  if (!stateRes.ok || !stateRes.body || stateRes.body.ok !== true) {
    throw new PullAbort({ status: 'failed', reason: 'site_down' });
  }
  if (stateRes.body.active === false) throw serverStateAbort(stateRes.body, 'failed');
  if (Number.isInteger(stateRes.body.pagesRead) && stateRes.body.pagesRead >= 0) {
    current.pagesRead = stateRes.body.pagesRead;
  }
  if (Number.isInteger(stateRes.body.pageCap) && stateRes.body.pageCap > 0) {
    current.pageCap = stateRes.body.pageCap;
  }
  if (current.pagesRead >= current.pageCap) {
    throw new PullAbort({ status: 'stopped', reason: 'page_cap' });
  }
  const gap = nextPageDelay(lastPageAt, Date.now(), PAGE_GAP_MS);
  if (gap > 0) await raceAbort(sleep(gap));
  if (!current || current.cancelled) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
}

async function goToAndRead(url) {
  if (!current?.ttagTabId) throw new PullAbort({ status: 'failed', reason: 'site_down' });
  const tabId = current.ttagTabId;
  const seq = lastReady.get(tabId)?.seq || 0;
  const readyPromise = waitForPageReady(tabId, { afterSeq: seq, timeout: 20000 });
  lastPageAt = Date.now();
  try {
    await chrome.tabs.update(tabId, { url });
  } catch (_) {
    throw new PullAbort({ status: 'failed', reason: 'site_down' });
  }
  const ready = await raceAbort(readyPromise);
  if (ready.pageKind === 'sign_in') return { ok: false, page: 'sign_in', path: ready.path };
  try {
    const result = await chrome.tabs.sendMessage(tabId, { type: 'ROAM_TTAG_READ' });
    if (!result || typeof result !== 'object') {
      return { ok: false, page: 'unknown', reason: 'site_changed', missing: ['readable page'] };
    }
    return result;
  } catch (_) {
    throw new PullAbort({ status: 'failed', reason: 'site_down' });
  }
}

function isSiteChangedResult(result) {
  return !result || result.ok !== true || result.reason === 'site_changed';
}

async function recordPage(pageKey) {
  const res = await apiCall('/toll/ttag/pull/page', 'POST', { pageKey }, 3);
  if (res.status === 403) {
    throw new PullAbort({
      status: 'stopped',
      reason: res.body?.code === 'TICKET_EXPIRED' ? 'ticket_expired' : 'cancelled',
    });
  }
  if (!res.ok || !res.body || res.body.ok !== true) {
    if (res.body?.code === 'TTAG_PAGE_CAP') {
      throw new PullAbort({ status: 'stopped', reason: 'page_cap' });
    }
    throw new PullAbort({ status: 'failed', reason: res.status === 0 ? 'site_down' : 'site_changed' });
  }
  if (Number.isInteger(res.body.pagesRead) && res.body.pagesRead >= 0) {
    current.pagesRead = res.body.pagesRead;
  }
  if (Number.isInteger(res.body.pageCap) && res.body.pageCap > 0) {
    current.pageCap = res.body.pageCap;
  }
  if (res.body.stop) {
    throw new PullAbort({ status: 'stopped', reason: res.body.stopReason || 'paused' });
  }
  await saveState();
  return res.body;
}

async function readSignedInTags() {
  let result = await goToAndRead(current.ttagOrigin + '/etc-tag');
  if (result.page === 'sign_in') throw new PullAbort({ status: 'failed', reason: 'signed_out' });
  if (isSiteChangedResult(result) || result.page !== 'tags') {
    throw new PullAbort({ status: 'failed', reason: 'site_changed' });
  }
  await recordPage('tags');
  return result;
}

async function readHistoryBase() {
  const result = await goToAndRead(current.ttagOrigin + '/transaction-history');
  if (result.page === 'sign_in') throw new PullAbort({ status: 'failed', reason: 'signed_out' });
  if (isSiteChangedResult(result) || result.page !== 'history') {
    throw new PullAbort({ status: 'failed', reason: 'site_changed' });
  }
  await recordPage('history-base');
  return result;
}

function safeTollRows(rows) {
  const out = [];
  for (const row of rows || []) {
    const amount = Math.abs(Number(row.amountMinor));
    if (!Number.isInteger(amount) || amount < 100 || amount > 1_000_000) {
      throw new PullAbort({ status: 'failed', reason: 'site_changed' });
    }
    out.push({
      plazaName: String(row.plazaName || '').trim(),
      laneId: String(row.laneId || '').trim(),
      occurredAt: String(row.occurredAt || ''),
      amountMinor: amount,
    });
  }
  return out;
}

/** Stop means stop: nothing more goes to Roam after it. */
function throwIfCancelled() {
  if (!current || current.cancelled) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
}

async function saveDay(target, day, rows) {
  throwIfCancelled();
  await emitProgress({ phase: 'saving', runId: current.runId, tagNumber: target.tagNumber, day });
  const res = await apiCall('/toll/ttag/pull/rows', 'POST', {
    kind: 'day',
    tagNumber: target.tagNumber,
    day,
    rows,
  }, 3);
  if (res.status === 403) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
  if (!res.ok || !res.body || res.body.ok !== true) {
    throw new PullAbort({ status: 'failed', reason: res.status === 0 ? 'site_down' : 'site_changed' });
  }
  if (res.body.stop) {
    throw new PullAbort({ status: 'stopped', reason: res.body.stopReason || 'paused' });
  }
  await saveState();
  return res.body;
}

async function saveBlock(target, accountTag, topups, rebates) {
  throwIfCancelled();
  const res = await apiCall('/toll/ttag/pull/rows', 'POST', {
    kind: 'block',
    tagNumber: target.tagNumber,
    balanceMinor: accountTag.balanceMinor,
    balanceAt: accountTag.balanceAt || new Date().toISOString(),
    topups: topups.map((t) => ({
      occurredAt: t.occurredAt,
      amountMinor: Math.abs(Number(t.amountMinor)),
      status: 'Success',
      transactionId: t.transactionId,
    })),
    rebates: (rebates || []).map((r) => ({
      occurredAt: r.occurredAt,
      amountMinor: Math.abs(Number(r.amountMinor)),
      plazaName: r.plazaName,
    })),
  }, 3);
  if (res.status === 403) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
  if (!res.ok || !res.body || res.body.ok !== true) {
    throw new PullAbort({ status: 'failed', reason: res.status === 0 ? 'site_down' : 'site_changed' });
  }
  if (res.body.stop) {
    throw new PullAbort({ status: 'stopped', reason: res.body.stopReason || 'paused' });
  }
  await saveState();
  return res.body;
}

const PROBE_EVERY_MS = 4000;

/**
 * Ask the T-Tag tab where it is. A tab that loaded before we were listening (already
 * signed in, or the worker restarted) never sends TTAG_PAGE_READY again, so we ask.
 * A tab with no reader in it (opened before an extension update) is reloaded once.
 */
async function probeTab(tabId) {
  try {
    const reply = await chrome.tabs.sendMessage(tabId, { type: 'ROAM_TTAG_WHERE' });
    if (reply && (reply.pageKind === 'sign_in' || reply.pageKind === 'other')) {
      recordReady(tabId, { type: 'TTAG_PAGE_READY', pageKind: reply.pageKind, path: reply.path || '' });
      return true;
    }
  } catch (_) {
    if (current && current.reloadedTabId !== tabId) {
      current.reloadedTabId = tabId;
      try { await chrome.tabs.reload(tabId); } catch (_) { /* tab closed; the tab-change wait handles it */ }
    }
  }
  return false;
}

async function waitUntilSignedIn() {
  const deadline = Date.now() + 10 * 60 * 1000;
  let afterSeq = 0;
  while (true) {
    if (!current) throw new PullAbort({ status: 'failed', reason: 'signed_out' });
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new PullAbort({ status: 'failed', reason: 'sign_in_timeout' });
    const tabId = current.ttagTabId;
    if (!tabId) {
      const changed = await raceAbort(waitForTabChange(remaining));
      if (!changed.tabChanged) throw new PullAbort({ status: 'failed', reason: 'sign_in_timeout' });
      afterSeq = 0;
      continue;
    }
    const known = lastReady.get(tabId);
    if (known && known.seq > afterSeq) {
      afterSeq = known.seq;
      if (known.pageKind === 'sign_in') {
        await sendBar('Roam is waiting for you to sign in.', true);
        continue;
      }
      return known;
    }
    let next;
    try {
      next = await raceAbort(waitForReadyOrTabChange(tabId, afterSeq, Math.min(remaining, PROBE_EVERY_MS)));
    } catch (err) {
      // Only our own short wait ends here; a real cancel or the 10-minute sign-in alarm still stops the pull.
      if (!(err instanceof PullAbort) || err.reason !== 'sign_in_timeout' || !current || current.cancelled ||
        deadline - Date.now() <= 0) throw err;
      await probeTab(tabId);
      continue;
    }
    if (next.tabChanged) {
      afterSeq = 0;
      continue;
    }
    afterSeq = next.ready.seq;
    if (next.ready.pageKind === 'sign_in') {
      await sendBar('Roam is waiting for you to sign in.', true);
      continue;
    }
    if (current.ttagTabId === tabId) return next.ready;
  }
}

async function readAllPages(urlForPage, expectedPage, pageKeyForPage, progress = null) {
  const collected = [];
  let page = 1;
  let maxPage = 1;
  do {
    await beforePage();
    const result = await goToAndRead(urlForPage(page));
    if (result.page === 'sign_in') throw new PullAbort({ status: 'failed', reason: 'signed_out' });
    if (isSiteChangedResult(result) || result.page !== expectedPage) {
      throw new PullAbort({ status: 'failed', reason: 'site_changed' });
    }
    const pageKey = pageKeyForPage(page, result);
    await recordPage(pageKey);
    if (progress) {
      await emitProgress({
        phase: 'reading', runId: current.runId, pageKey, pagesRead: current.pagesRead,
        ...progress,
      });
    }
    if (expectedPage === 'history') collected.push(...(result.rows || []));
    if (expectedPage === 'topups') collected.push(...(result.topups || []));
    if (expectedPage === 'rebates') collected.push(...(result.rebates || []));
    maxPage = Math.max(maxPage, Number(result.maxPage) || page);
    page += 1;
  } while (page <= maxPage);
  return collected;
}

/**
 * Nothing on T-Tag is opened or read until the person has agreed on the extension's own page.
 * Asking every second also keeps this worker awake; the 10-minute alarm ends an unanswered wait.
 */
async function waitUntilAgreed() {
  if (current.phase !== 'agree') return;
  while (!(await hasAgreed())) await raceAbort(sleep(1000));
  if (!current || current.cancelled) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
  current.phase = 'sign_in';
  const url = current.ttagOrigin + '/sign-in';
  // A new tab, not the question's: reloading a slow T-Tag page there would bring the question back.
  const askedTabId = current.ttagTabId;
  const tab = await chrome.tabs.create({ url, active: true });
  current.ttagTabId = tab.id;
  try { if (askedTabId) await chrome.tabs.remove(askedTabId); } catch (_) { /* already closed */ }
  await chrome.alarms.create(SIGNIN_ALARM, { when: Date.now() + 10 * 60 * 1000 });
  await saveState();
}

async function runPull(runId) {
  orchestrating = true;
  lastPageAt = 0;
  let outcome = null;
  try {
    await waitUntilAgreed();
    // They may have pressed Stop reading T-Tag just as this pull started.
    if (!(await hasAgreed())) throw new PullAbort({ status: 'stopped', reason: 'cancelled' });
    await waitUntilSignedIn();
    current.phase = 'reading';
    await chrome.alarms.clear(SIGNIN_ALARM);
    await saveState();
    await sendBar('Roam is reading your T-Tag tags… please keep this tab open.', true);
    await emitProgress({ phase: 'sign_in_done', runId });

    const tagsPage = await readSignedInTags();
    const accountTags = (tagsPage.tags || []).map((tag) => ({
      tagNumber: String(tag.tagNumber || '').trim(),
      tagName: String(tag.tagName || '').trim(),
      status: String(tag.status || '').trim(),
      balanceMinor: Number(tag.balanceMinor),
      balanceAt: tag.balanceAt || null,
    })).filter((tag) => tag.tagNumber);
    current.accountTags = accountTags;
    current.accountSeen = true;
    await saveState();

    const accountByTag = new Map();
    for (const tag of accountTags) accountByTag.set(normalizeTagNumber(tag.tagNumber), tag);
    const ownedTargets = current.targets.filter((t) => accountByTag.has(normalizeTagNumber(t.tagNumber)));
    const targetsWithDays = ownedTargets.filter((t) => (t.days || []).length > 0);

    // Each tag's own (encrypted) pick on T-Tag; history days and top-ups are both read per tag.
    const pnoByTag = new Map();
    if (ownedTargets.length > 0) {
      const base = await readHistoryBase();
      for (const target of ownedTargets) {
        const pno = optionForTag(base.options || [], target.tagNumber);
        if (!pno) throw new PullAbort({ status: 'failed', reason: 'site_changed' });
        pnoByTag.set(normalizeTagNumber(target.tagNumber), pno);
      }
    }

    for (const target of ownedTargets) {
      const days = target.days || [];
      const pno = pnoByTag.get(normalizeTagNumber(target.tagNumber));
      for (let di = 0; di < days.length; di++) {
        const day = days[di];
        if (!pno) throw new PullAbort({ status: 'failed', reason: 'site_changed' });
        await sendBar('Roam is reading ' + target.tagNumber + '… please keep this tab open.', true);
        const progress = {
          tagNumber: target.tagNumber,
          dayIndex: di + 1,
          dayCount: days.length,
          day,
          label: progressLabel(target.tagNumber, di + 1, days.length),
        };
        await emitProgress({
          phase: 'reading', runId, ...progress, pagesRead: current.pagesRead,
        });
        const rawRows = await readAllPages(
          (page) =>
            current.ttagOrigin + '/transaction-history?trp=2&page=' + page +
            '&pno=' + encodeURIComponent(pno) + '&date=' + encodeURIComponent(day),
          'history',
          (page) => 'history:' + normalizeTagNumber(target.tagNumber) + ':' + day + ':' + page,
          progress,
        );
        await saveDay(target, day, safeTollRows(rawRows));
      }
    }

    const topupsByTag = new Map();
    for (const target of ownedTargets) {
      // T-Tag shows one tag's top-ups at a time: the first tag unless one is picked.
      const pno = pnoByTag.get(normalizeTagNumber(target.tagNumber));
      if (!pno) throw new PullAbort({ status: 'failed', reason: 'site_changed' });
      await sendBar('Roam is reading top-ups for ' + target.tagNumber + '… please keep this tab open.', true);
      const tagTopups = await readAllPages(
        (page) => current.ttagOrigin + '/transaction-history-mytag?pno=' + encodeURIComponent(pno) +
          '&trp=1&page=' + page,
        'topups',
        (page) => 'topups:' + normalizeTagNumber(target.tagNumber) + ':' + page,
      );
      for (const topup of tagTopups) {
        if (String(topup.status).toLowerCase() !== 'success') continue;
        // Only rows for this tag count, even if T-Tag ever mixes tags on the page.
        if (!sameTag(target.tagNumber, topup.tagNumber)) continue;
        const amount = Math.abs(Number(topup.amountMinor));
        if (!Number.isInteger(amount) || amount < 100 || amount > 1_000_000) continue;
        const key = normalizeTagNumber(target.tagNumber);
        if (!topupsByTag.has(key)) topupsByTag.set(key, []);
        topupsByTag.get(key).push(topup);
      }
    }

    // T-Tag shows one tag's rebates at a time too. Read every page after top-ups, still only for Roam tags.
    const rebatesByTag = new Map();
    for (const target of ownedTargets) {
      const pno = pnoByTag.get(normalizeTagNumber(target.tagNumber));
      if (!pno) throw new PullAbort({ status: 'failed', reason: 'site_changed' });
      await sendBar('Roam is reading rebates for ' + target.tagNumber + '… please keep this tab open.', true);
      const tagRebates = await readAllPages(
        (page) => current.ttagOrigin + '/transaction-history-rebate?pno=' + encodeURIComponent(pno) +
          (page > 1 ? '&trp=1&page=' + page : ''),
        'rebates',
        (page) => 'rebates:' + normalizeTagNumber(target.tagNumber) + ':' + page,
      );
      for (const rebate of tagRebates) {
        if (!sameTag(target.tagNumber, rebate.tagNumber)) continue;
        const amount = Math.abs(Number(rebate.amountMinor));
        if (!Number.isInteger(amount) || amount < 1 || amount > 100000) continue;
        const key = normalizeTagNumber(target.tagNumber);
        if (!rebatesByTag.has(key)) rebatesByTag.set(key, []);
        rebatesByTag.get(key).push(rebate);
      }
    }

    for (const target of ownedTargets) {
      const accountTag = accountByTag.get(normalizeTagNumber(target.tagNumber));
      if (!accountTag) continue;
      await saveBlock(
        target,
        accountTag,
        topupsByTag.get(normalizeTagNumber(target.tagNumber)) || [],
        rebatesByTag.get(normalizeTagNumber(target.tagNumber)) || [],
      );
    }

    outcome = { status: 'done', reason: null };
  } catch (error) {
    if (error instanceof PullAbort) {
      if (error.skipFinish) outcome = null;
      else outcome = { status: error.status, reason: error.reason };
    } else {
      console.error('[ttag-pull] unexpected reader failure', String(error && error.message || error));
      outcome = { status: 'failed', reason: 'site_down' };
    }
  } finally {
    orchestrating = false;
    if (outcome) await finishRun(outcome.status, outcome.reason);
    else await abandonRun();
  }
}

async function abandonRun() {
  await clearRunState();
}

async function finishRun(status, reason) {
  const run = current;
  if (!run) return null;
  if (run.finishing) return null;
  run.finishing = true;
  let responseBody = null;
  try {
    const accountTags = run.accountSeen && !run.refused
      ? (run.accountTags || []).map((t) => {
        const out = { tagNumber: t.tagNumber };
        if (t.tagName) out.name = t.tagName;
        return out;
      })
      : null;
    const res = await apiCall('/toll/ttag/pull/finish', 'POST', {
      status,
      reason,
      accountTags,
    }, 3);
    responseBody = res.body && typeof res.body === 'object'
      ? res.body
      : { ok: false, code: 'NO_RESULT', message: 'The Roam server did not answer.' };
  } catch (_) {
    responseBody = { ok: false, code: 'NETWORK', message: 'The Roam server did not answer.' };
  } finally {
    const barMessage = status === 'done'
      ? 'Done. You can close this tab.'
      : reason === 'paused'
        ? 'T-Tag pulls are paused right now.'
        : 'Pull stopped. You can close this tab.';
    await clearRunState();
    if (run.ttagTabId) {
      try {
        await chrome.tabs.sendMessage(run.ttagTabId, {
          type: 'ROAM_TTAG_BAR', text: barMessage, showStop: false,
        });
      } catch (_) { /* tab closed */ }
    }
    if (run.roamTabId) {
      try {
        await chrome.tabs.sendMessage(run.roamTabId, {
          type: 'ROAM_TTAG_RESULT', result: responseBody,
        });
      } catch (_) { /* Roam tab closed */ }
      try { await chrome.tabs.update(run.roamTabId, { active: true }); } catch (_) { /* closed */ }
    }
  }
  return responseBody;
}

function validTicket(ticket) {
  return typeof ticket === 'string' && /^[A-Za-z0-9_-]{20,200}$/.test(ticket);
}

function validUuid(id) {
  return typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function cleanTargets(targets) {
  if (!Array.isArray(targets) || targets.length === 0 || targets.length > 200) return null;
  const out = [];
  for (const raw of targets) {
    if (!raw || typeof raw !== 'object') return null;
    const tagNumber = String(raw.tagNumber || '').trim();
    if (!tagNumber || tagNumber.length > 64) return null;
    if (!Array.isArray(raw.days) || raw.days.length > 2000) return null;
    const days = [];
    for (const day of raw.days) {
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
      days.push(day);
    }
    out.push({ tagNumber, days });
  }
  return out;
}

async function startFromRoam(sender, payload) {
  if (!sender.tab?.id || !sender.url) {
    return { ok: false, code: 'NOT_ROAM', message: 'Start this from Roam Fleet.' };
  }
  try {
    if (!isAllowedRoamOrigin(new URL(sender.url).origin)) {
      return { ok: false, code: 'NOT_ROAM', message: 'Start this from Roam Fleet.' };
    }
  } catch (_) {
    return { ok: false, code: 'NOT_ROAM', message: 'Start this from Roam Fleet.' };
  }
  await ensureState();
  if (current) {
    return { ok: false, code: 'ALREADY_RUNNING', message: 'A T-Tag pull is already running.' };
  }
  if (!payload || typeof payload !== 'object') {
    return { ok: false, code: 'BAD_REQUEST', message: 'The run details are missing.' };
  }
  const targets = cleanTargets(payload.targets);
  const ttagOrigin = payload.ttagOrigin === undefined || payload.ttagOrigin === null
    ? TTAG_ORIGIN
    : String(payload.ttagOrigin);
  if (!validUuid(payload.runId) || !validTicket(payload.ticket) ||
      !isAllowedApiBase(payload.apiBase) ||
      !isAllowedTtagOrigin(ttagOrigin) ||
      typeof payload.publicKey !== 'string' || payload.publicKey.length < 10 || payload.publicKey.length > 500 ||
      !targets ||
      !Number.isInteger(payload.pageCap) || payload.pageCap < 1 || payload.pageCap > 10000) {
    return { ok: false, code: 'BAD_REQUEST', message: 'The run details are not valid.' };
  }

  const agreed = await hasAgreed();
  await clearRunState();
  resetCancel();
  current = {
    runId: payload.runId,
    ticket: payload.ticket,
    apiBase: payload.apiBase,
    publicKey: payload.publicKey,
    ttagOrigin,
    roamTabId: sender.tab.id,
    ttagTabId: null,
    targets,
    pageCap: payload.pageCap,
    pagesRead: 0,
    accountTags: [],
    accountSeen: false,
    cancelled: false,
    phase: agreed ? 'sign_in' : 'agree',
  };
  await saveState();
  try {
    await chrome.alarms.create(SIGNIN_ALARM, { when: Date.now() + 10 * 60 * 1000 });
    const tab = await chrome.tabs.create({
      url: agreed ? ttagOrigin + '/sign-in' : chrome.runtime.getURL(AGREE_PAGE),
      active: true,
    });
    current.ttagTabId = tab.id;
    await saveState();
  } catch (_) {
    await clearRunState();
    return { ok: false, code: 'TAB_FAILED', message: 'Could not open the T-Tag sign-in tab.' };
  }
  void runPull(payload.runId);
  return { ok: true, started: true, runId: payload.runId };
}

function isRoamSender(sender) {
  if (!sender.tab?.id || !sender.url) return false;
  try {
    return isAllowedRoamOrigin(new URL(sender.url).origin);
  } catch (_) {
    return false;
  }
}

async function openFromRoam(sender) {
  if (!isRoamSender(sender)) {
    return { ok: false, code: 'NOT_ROAM', message: 'Open T-Tag from Roam Fleet.' };
  }
  await ensureState();
  if (!current) return { ok: true, opened: false };
  try {
    return await openOrFocusRunTab({
      tabs: chrome.tabs,
      windows: chrome.windows,
      run: current,
      saveState,
      onTabChanged: notifyTabChanged,
      startUrl: current.phase === 'agree' ? chrome.runtime.getURL(AGREE_PAGE) : undefined,
    });
  } catch (_) {
    return { ok: false, code: 'TAB_FAILED', message: 'Could not open the T-Tag tab.' };
  }
}

async function cancelFromOutside({ refused = false } = {}) {
  await ensureState();
  if (!current) return;
  if (refused) current.refused = true;
  current.cancelled = true;
  if (orchestrating) {
    signalCancel(new PullAbort({ status: 'stopped', reason: 'cancelled' }));
  } else {
    await finishRun('stopped', 'cancelled');
  }
}

async function onPageReady(tabId, message) {
  recordReady(tabId, message);
}

async function respondHello(sender) {
  await ensureState();
  if (!current || !sender.tab?.id || current.ttagTabId !== sender.tab.id) {
    return { active: false };
  }
  if (current.phase === 'sign_in') {
    return { active: true, text: 'Roam is waiting for you to sign in.', showStop: true };
  }
  return { active: true, text: 'Roam is reading your T-Tag tags… please keep this tab open.', showStop: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  if (message.type === 'TTAG_PAGE_READY') {
    onPageReady(sender.tab?.id, message).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'TTAG_HELLO') {
    respondHello(sender).then(sendResponse).catch(() => sendResponse({ active: false }));
    return true;
  }
  if (message.type === 'ROAM_TTAG_START') {
    startFromRoam(sender, message.payload).then(sendResponse).catch(() =>
      sendResponse({ ok: false, code: 'EXTENSION_ERROR', message: 'Could not start the pull.' }));
    return true;
  }
  if (message.type === 'ROAM_TTAG_CANCEL' || message.type === 'TTAG_STOP_FROM_BAR') {
    cancelFromOutside().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'TTAG_NOT_AGREED') {
    // "No thanks" or "Stop reading T-Tag" on the extension's own page ends a pull that is under way.
    if (!sender.url?.startsWith(chrome.runtime.getURL(AGREE_PAGE))) { sendResponse({ ok: false }); return false; }
    cancelFromOutside({ refused: true }).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'TTAG_AGREED') {
    // Normally the waiting pull sees the yes itself; this picks it up again if Chrome restarted this worker.
    if (!sender.url?.startsWith(chrome.runtime.getURL(AGREE_PAGE))) { sendResponse({ ok: false }); return false; }
    ensureState().then(() => {
      if (current?.phase === 'agree' && !orchestrating) {
        resetCancel();
        void runPull(current.runId);
      }
      sendResponse({ ok: true });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'ROAM_TTAG_OPEN') {
    openFromRoam(sender).then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'ROAM_TTAG_STATE') {
    // Lets the Fleet page refuse before it starts (and counts) a server run.
    if (!isRoamSender(sender)) { sendResponse({ ok: false }); return false; }
    ensureState().then(() => sendResponse({ ok: true, busy: Boolean(current) }))
      .catch(() => sendResponse({ ok: true, busy: false }));
    return true;
  }
  return false;
});

function openAgreePage() {
  chrome.tabs.create({ url: chrome.runtime.getURL(AGREE_PAGE), active: true }).catch(() => {});
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') openAgreePage();
});
chrome.action.onClicked.addListener(openAgreePage);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'ttag-keepalive') return;
  // The connected T-Tag tab keeps this worker alive during a run. No payload is used.
  port.onDisconnect.addListener(() => {
    // The tab closed, navigated or went into the back/forward cache. Read the reason so Chrome does not log it.
    void chrome.runtime.lastError;
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== SIGNIN_ALARM) return;
  (async () => {
    await ensureState();
    if (!current || current.phase === 'reading') return;
    if (orchestrating) {
      abortCurrent(new PullAbort({ status: 'failed', reason: 'sign_in_timeout' }));
    } else {
      await finishRun('failed', 'sign_in_timeout');
    }
  })().catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  (async () => {
    await ensureState();
    if (!current) return;
    if (current.finishing) return;
    if (tabId === current.ttagTabId) {
      current.ttagTabId = null;
      await saveState();
      notifyTabChanged();
      return;
    }
    if (tabId !== current.roamTabId) return;
    if (orchestrating) {
      signalCancel(new PullAbort({ status: 'stopped', reason: 'cancelled', skipFinish: true }));
    } else {
      await clearRunState();
    }
  })().catch(() => {});
});
