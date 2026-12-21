/*
 * Roam staff reader: Advance Fleet Card (JAA) pull orchestrator. MV3 service worker.
 *
 * Privacy rules: never reads/fills the password, never clicks Log In, never
 * accesses cookies, never saves a file, never stores anything outside the
 * active run (chrome.storage.session, cleared on every ending). Only the raw
 * CSV text goes to the ticket-only rows route, through the Fleet Admin page.
 */
import './jaa.js';
import { openOrFocusRunTab } from './run-tabs.js';

const J = globalThis.RoamStaffJaa;
const STATE_KEY = 'roamStaffJaaRun';
const SIGNIN_ALARM = 'roam-staff-jaa-sign-in-timeout';
const SIGNIN_MS = 10 * 60 * 1000;
const EXPORT_TIMEOUT_MS = 180 * 1000;
const RUN_TIMEOUT_MS = 120 * 1000; // Run Report reloads the JAA tab; a big range can take a while
const DEV = J.isDevManifest(chrome.runtime.getManifest());

const BAR = {
  waiting: 'Roam is waiting for you to sign in.',
  reading: 'Roam is reading Advance Fleet Card\u2026 please keep this tab open.',
  saving: 'Roam is saving the lines\u2026 please keep this tab open.',
  done: 'Done. You can close this tab.',
  paused: 'Pulls from Advance Fleet Card are paused.',
  stopped: 'Pull stopped. You can close this tab.',
};

class PullAbort extends Error {
  constructor({ status = 'failed', reason = 'site_down', skipFinish = false }) {
    super(reason);
    this.status = status;
    this.reason = reason;
    this.skipFinish = skipFinish;
  }
}

let current = null;
let orchestrating = false;
let cancelResolve = null;
let cancelPromise = null;
let lastRequestAt = 0;
const lastReady = new Map();
const readyWaiters = new Map();
const tabChangeWaiters = new Set();

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function reportUrl(run) { return run.jaaOrigin + J.REPORT_PATH; }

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

async function ensureState() {
  if (current) return current;
  const o = await chrome.storage.session.get(STATE_KEY);
  current = o[STATE_KEY] || null;
  return current;
}

async function saveState() {
  if (!current) return;
  // Only run ids, tab ids and the ticket; never page data or CSV text.
  const { runId, ticket, apiBase, publicKey, fromDate, toDate, companyCodes, jaaOrigin, rowCap,
    roamTabId, jaaTabId, phase, cancelled, reloadedTabId } = current;
  await chrome.storage.session.set({ [STATE_KEY]: {
    runId, ticket, apiBase, publicKey, fromDate, toDate, companyCodes, jaaOrigin, rowCap,
    roamTabId, jaaTabId, phase, cancelled, reloadedTabId,
  } });
}

async function clearRunState() {
  current = null;
  lastRequestAt = 0;
  try { await chrome.storage.session.remove(STATE_KEY); } catch (_) { /* gone with the browser */ }
  try { await chrome.alarms.clear(SIGNIN_ALARM); } catch (_) { /* optional */ }
}

function recordReady(tabId, message) {
  if (tabId == null) return;
  const seq = (lastReady.get(tabId)?.seq || 0) + 1;
  const ready = { pageKind: message.pageKind, path: message.path || '', seq, at: Date.now() };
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

async function sendBar(text, showStop) {
  if (current?.jaaTabId == null) return;
  try {
    await chrome.tabs.sendMessage(current.jaaTabId, { type: 'JAA_BAR', text, showStop });
  } catch (_) { /* tab may be loading or closed */ }
}

async function emitProgress(event) {
  if (current?.roamTabId == null) return;
  try {
    await chrome.tabs.sendMessage(current.roamTabId, { type: 'ROAM_STAFF_EVENT', event: { runId: current.runId, ...event } });
  } catch (_) { /* Roam tab may have been closed */ }
}

async function apiCall(path, body, retries = 2) {
  if (!current) return { ok: false, status: 0, body: { code: 'NO_RUN' } };
  const request = {
    apiBase: current.apiBase,
    publicKey: current.publicKey,
    ticket: current.ticket,
    path,
    body: body ?? null,
  };
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(current.roamTabId, { type: 'ROAM_STAFF_API', request });
      if (res && typeof res === 'object' && typeof res.status === 'number') {
        // Retry only when the server did not answer at all.
        if (res.status !== 0 || attempt === retries) return res;
      }
    } catch (_) {
      // The Roam tab may be reloading; retry briefly.
    }
    if (attempt < retries) await sleep(500);
  }
  return { ok: false, status: 0, body: { code: 'NETWORK', message: 'The Roam server did not answer.' } };
}

/** Ask the JAA tab where it is (a tab that loaded before we listened never says READY again). */
async function probeTab(tabId) {
  try {
    const reply = await chrome.tabs.sendMessage(tabId, { type: 'JAA_WHERE' });
    if (reply && reply.page) {
      recordReady(tabId, { pageKind: reply.page, path: reply.path || '' });
      return reply;
    }
  } catch (_) {
    // No reader in the tab yet (opened before an extension update): reload it once.
    if (current && current.reloadedTabId !== tabId) {
      current.reloadedTabId = tabId;
      try { await chrome.tabs.reload(tabId); } catch (_) { /* tab closed */ }
    }
  }
  return null;
}

const PROBE_EVERY_MS = 4000;

/** Wait (up to the 10-minute alarm) until the JAA tab is on any page that is not the sign-in page. */
async function waitUntilSignedIn() {
  const deadline = Date.now() + SIGNIN_MS;
  let afterSeq = 0;
  while (true) {
    if (!current) throw new PullAbort({ status: 'cancelled', reason: 'cancelled' });
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new PullAbort({ status: 'failed', reason: 'signin_timeout' });
    const tabId = current.jaaTabId;
    if (tabId == null) {
      const changed = await raceAbort(waitForTabChange(remaining));
      if (!changed.tabChanged) throw new PullAbort({ status: 'failed', reason: 'signin_timeout' });
      afterSeq = 0;
      continue;
    }
    const known = lastReady.get(tabId);
    if (known && known.seq > afterSeq) {
      afterSeq = known.seq;
      if (known.pageKind === 'sign_in') {
        await sendBar(BAR.waiting, true);
        continue;
      }
      return known;
    }
    const ready = waitForPageReady(tabId, {
      afterSeq,
      timeout: Math.min(remaining, PROBE_EVERY_MS),
      timeoutAbort: new PullAbort({ status: 'failed', reason: 'probe' }),
    });
    let next;
    try {
      next = await raceAbort(Promise.race([ready, waitForTabChange(Math.min(remaining, PROBE_EVERY_MS))]));
    } catch (err) {
      if (!(err instanceof PullAbort) || err.reason !== 'probe') throw err;
      await probeTab(tabId);
      continue;
    }
    if (next && next.tabChanged === false) { await probeTab(tabId); continue; }
    if (next && next.tabChanged) { afterSeq = 0; continue; }
  }
}

async function gap() {
  const wait = J.nextRequestDelay(lastRequestAt, Date.now(), J.REQUEST_GAP_MS);
  if (wait > 0) await raceAbort(sleep(wait));
  if (!current || current.cancelled) throw new PullAbort({ status: 'cancelled', reason: 'cancelled' });
}

/** Make sure the JAA tab shows the Company Transactions report page. */
async function ensureReportPage() {
  const tabId = current.jaaTabId;
  if (tabId == null) throw new PullAbort({ status: 'failed', reason: 'signed_out' });
  let where = await probeTab(tabId);
  if (where && where.page === 'report' && where.ok) return where;
  await gap();
  const seq = lastReady.get(tabId)?.seq || 0;
  const readyPromise = waitForPageReady(tabId, { afterSeq: seq, timeout: 30000 });
  lastRequestAt = Date.now();
  try {
    await chrome.tabs.update(tabId, { url: reportUrl(current) });
  } catch (_) {
    throw new PullAbort({ status: 'failed', reason: 'site_down' });
  }
  const ready = await raceAbort(readyPromise);
  if (ready.pageKind === 'sign_in') throw new PullAbort({ status: 'failed', reason: 'signed_out' });
  where = await probeTab(tabId);
  if (!where || !where.ok || where.page !== 'report') {
    throw new PullAbort({ status: 'failed', reason: where && where.page === 'sign_in' ? 'signed_out' : 'site_changed' });
  }
  return where;
}

/** A closed JAA tab is a stop by the user, not a site problem. */
async function tabGoneOr(reason) {
  const tabId = current?.jaaTabId;
  const tab = tabId == null ? null : await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return new PullAbort({ status: 'cancelled', reason: 'cancelled' });
  return new PullAbort({ status: 'failed', reason });
}

function stopFromAnswer(answer) {
  const reason = answer && J.STOP_REASONS.includes(answer.reason) ? answer.reason : 'site_down';
  return new PullAbort({ status: 'failed', reason });
}

/**
 * One date part: fill in the report form and press Run Report (the JAA tab reloads with the drawn
 * report), then click "Switch to raw view" there and read the Raw CSV. JAA gives the Raw file only
 * from that view; the report's own export has other columns.
 */
async function readChunk(companyValue, chunk) {
  const tabId = current.jaaTabId;
  if (tabId == null) throw new PullAbort({ status: 'cancelled', reason: 'cancelled' });
  const request = { companyValue, fromDate: chunk.fromDate, toDate: chunk.toDate, gapMs: J.REQUEST_GAP_MS };

  await gap();
  lastRequestAt = Date.now();
  const seq = lastReady.get(tabId)?.seq || 0;
  const reloaded = waitForPageReady(tabId, { afterSeq: seq, timeout: RUN_TIMEOUT_MS });
  reloaded.catch(() => {}); // read below; an early stop must not leave it unhandled
  let ran;
  try {
    ran = await raceAbort(Promise.race([
      chrome.tabs.sendMessage(tabId, { type: 'JAA_RUN', request }),
      sleep(30000).then(() => ({ ok: false, reason: 'site_down' })),
    ]));
  } catch (error) {
    if (error instanceof PullAbort) throw error;
    throw await tabGoneOr('site_down');
  }
  if (!ran || ran.ok !== true) throw stopFromAnswer(ran);

  const ready = await raceAbort(reloaded);
  if (ready.pageKind === 'sign_in') throw new PullAbort({ status: 'failed', reason: 'signed_out' });
  if (ready.pageKind !== 'report') throw new PullAbort({ status: 'failed', reason: 'site_changed' });

  const rawSeq = lastReady.get(tabId)?.seq || 0;
  let answer;
  try {
    answer = await raceAbort(Promise.race([
      chrome.tabs.sendMessage(tabId, { type: 'JAA_RAW_EXPORT', request }),
      sleep(EXPORT_TIMEOUT_MS).then(() => ({ ok: false, reason: 'site_down' })),
    ]));
  } catch (error) {
    if (error instanceof PullAbort) throw error;
    // The page went away under the reader (JAA sends a signed-out page to Log In).
    const next = await raceAbort(waitForPageReady(tabId, { afterSeq: rawSeq, timeout: 20000 }).catch(() => null));
    if (next && next.pageKind === 'sign_in') throw new PullAbort({ status: 'failed', reason: 'signed_out' });
    throw await tabGoneOr('site_down');
  }
  lastRequestAt = Date.now();
  if (!answer || answer.ok !== true || typeof answer.csv !== 'string') throw stopFromAnswer(answer);
  const checked = J.checkCsv(answer.csv);
  if (!checked.ok) throw new PullAbort({ status: 'failed', reason: checked.reason });
  return checked.rows;
}

async function saveParts(rows) {
  const parts = J.chunkCsvRows(rows, current.rowCap, J.MAX_PART_BYTES);
  for (let i = 0; i < parts.length; i++) {
    if (!current || current.cancelled) throw new PullAbort({ status: 'cancelled', reason: 'cancelled' });
    await emitProgress({ phase: 'saving', label: 'Saving part ' + (i + 1) + ' of ' + parts.length, step: i + 1, steps: parts.length });
    const res = await apiCall('/fleet-fuel/jaa-pull/rows', { runId: current.runId, part: i + 1, csv: parts[i] }, 3);
    if (!res.ok) {
      const reason = J.serverStopReason(res);
      throw new PullAbort({ status: reason === 'cancelled' ? 'cancelled' : 'failed', reason });
    }
    if (res.body && res.body.stop) {
      const reason = J.STOP_REASONS.includes(res.body.stopReason) ? res.body.stopReason : 'paused';
      throw new PullAbort({ status: 'failed', reason });
    }
  }
}

async function runPull() {
  orchestrating = true;
  lastRequestAt = 0;
  let outcome = null;
  try {
    await waitUntilSignedIn();
    current.phase = 'reading';
    await saveState();
    try { await chrome.alarms.clear(SIGNIN_ALARM); } catch (_) { /* optional */ }
    await emitProgress({ phase: 'sign_in_done', label: 'Signed in' });
    await sendBar(BAR.reading, true);

    const where = await ensureReportPage();
    await sendBar(BAR.reading, true);
    const companies = J.allowedCompanies(where.companies, current.companyCodes);
    if (!companies.length) throw new PullAbort({ status: 'failed', reason: 'wrong_account' });

    // Read everything first (in memory); save only once every part was read whole.
    const chunks = J.splitDateRange(current.fromDate, current.toDate, J.MAX_CHUNK_DAYS);
    const steps = chunks.length * companies.length;
    const rows = [];
    let step = 0;
    for (const company of companies) {
      for (const chunk of chunks) {
        step += 1;
        await emitProgress({ phase: 'reading', label: J.readingLabel(chunk.fromDate, chunk.toDate), step, steps });
        rows.push(...await readChunk(company.value, chunk));
      }
    }

    current.phase = 'saving';
    await saveState();
    await sendBar(BAR.saving, true);
    await saveParts(rows);
    outcome = { status: 'done', reason: null };
  } catch (error) {
    if (error instanceof PullAbort) {
      outcome = error.skipFinish ? null : { status: error.status, reason: error.reason };
    } else {
      console.error('[roam-staff] unexpected reader failure', String(error && error.message || error).slice(0, 200));
      outcome = { status: 'failed', reason: 'site_down' };
    }
  } finally {
    orchestrating = false;
    if (outcome) await finishRun(outcome.status, outcome.reason);
    else await clearRunState();
  }
}

async function finishRun(status, reason) {
  const run = current;
  if (!run || run.finishing) return null;
  run.finishing = true;
  let summary = null;
  try {
    const body = { runId: run.runId, status };
    if (reason) body.reason = reason;
    const res = await apiCall('/fleet-fuel/jaa-pull/finish', body, 3);
    summary = res.body && typeof res.body === 'object'
      ? res.body
      : { ok: false, code: 'NO_RESULT', message: 'The Roam server did not answer.' };
  } catch (_) {
    summary = { ok: false, code: 'NETWORK', message: 'The Roam server did not answer.' };
  } finally {
    const text = status === 'done' ? BAR.done : reason === 'paused' ? BAR.paused : BAR.stopped;
    await clearRunState();
    if (run.jaaTabId != null) {
      try { await chrome.tabs.sendMessage(run.jaaTabId, { type: 'JAA_BAR', text, showStop: false }); } catch (_) { /* closed */ }
    }
    if (run.roamTabId != null) {
      try {
        await chrome.tabs.sendMessage(run.roamTabId, {
          type: 'ROAM_STAFF_RESULT', summary, status, reason: reason || null, runId: run.runId,
        });
      } catch (_) { /* Roam tab closed */ }
      try {
        const tab = await chrome.tabs.update(run.roamTabId, { active: true });
        if (tab && tab.windowId != null && chrome.windows?.update) await chrome.windows.update(tab.windowId, { focused: true });
      } catch (_) { /* closed */ }
    }
  }
  return summary;
}

function isRoamSender(sender) {
  return Boolean(sender?.tab?.id != null && sender.url && J.isAllowedRoamSenderUrl(sender.url, DEV));
}

function isJaaSender(sender) {
  try {
    return Boolean(sender?.tab?.id != null && sender.url && J.isAllowedJaaOrigin(new URL(sender.url).origin, DEV));
  } catch (_) {
    return false;
  }
}

async function startFromRoam(sender, payload) {
  if (!isRoamSender(sender)) return { ok: false, code: 'NOT_ROAM', message: 'Start this from Fleet Admin.' };
  await ensureState();
  if (current) return { ok: false, code: 'ALREADY_RUNNING', message: 'A pull is already running.' };
  const checked = J.validateStartPayload(payload, DEV);
  if (!checked.ok) return { ok: false, code: checked.code, message: checked.message };

  await clearRunState();
  resetCancel();
  current = { ...checked.value, roamTabId: sender.tab.id, jaaTabId: null, phase: 'sign_in', cancelled: false };
  await saveState();
  try {
    await chrome.alarms.create(SIGNIN_ALARM, { when: Date.now() + SIGNIN_MS });
    const tab = await chrome.tabs.create({ url: reportUrl(current), active: true });
    current.jaaTabId = tab.id;
    await saveState();
  } catch (_) {
    await clearRunState();
    return { ok: false, code: 'TAB_FAILED', message: 'Could not open Advance Fleet Card.' };
  }
  void runPull();
  return { ok: true, started: true, runId: current.runId };
}

async function openFromRoam(sender) {
  if (!isRoamSender(sender)) return { ok: false, code: 'NOT_ROAM' };
  await ensureState();
  if (!current) return { ok: true, opened: false };
  try {
    return await openOrFocusRunTab({
      tabs: chrome.tabs,
      windows: chrome.windows,
      run: current,
      url: reportUrl(current),
      saveState,
      onTabChanged: notifyTabChanged,
    });
  } catch (_) {
    return { ok: false, code: 'TAB_FAILED' };
  }
}

async function cancelRun() {
  await ensureState();
  if (!current) return;
  current.cancelled = true;
  if (orchestrating) signalCancel(new PullAbort({ status: 'cancelled', reason: 'cancelled' }));
  else await finishRun('cancelled', 'cancelled');
}

async function respondHello(sender) {
  await ensureState();
  if (!current || sender.tab?.id == null || current.jaaTabId !== sender.tab.id) return { active: false };
  if (current.phase === 'sign_in') return { active: true, text: BAR.waiting, showStop: true };
  return { active: true, text: current.phase === 'saving' ? BAR.saving : BAR.reading, showStop: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  if (message.type === 'JAA_PAGE_READY') {
    if (!isJaaSender(sender)) return false;
    recordReady(sender.tab.id, message);
    sendResponse({ ok: true });
    return false;
  }
  if (message.type === 'JAA_HELLO') {
    if (!isJaaSender(sender)) return false;
    respondHello(sender).then(sendResponse).catch(() => sendResponse({ active: false }));
    return true;
  }
  if (message.type === 'JAA_STOP_FROM_BAR') {
    if (!isJaaSender(sender)) return false;
    cancelRun().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'ROAM_STAFF_JAA_START') {
    startFromRoam(sender, message.payload).then(sendResponse).catch(() =>
      sendResponse({ ok: false, code: 'EXTENSION_ERROR', message: 'Could not start the pull.' }));
    return true;
  }
  if (message.type === 'ROAM_STAFF_JAA_CANCEL') {
    if (!isRoamSender(sender)) return false;
    cancelRun().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'ROAM_STAFF_JAA_OPEN') {
    openFromRoam(sender).then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === 'ROAM_STAFF_STATE') {
    if (!isRoamSender(sender)) { sendResponse({ ok: false }); return false; }
    ensureState().then(() => sendResponse({ ok: true, busy: Boolean(current) }))
      .catch(() => sendResponse({ ok: true, busy: false }));
    return true;
  }
  return false;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'roam-staff-keepalive') return;
  // The connected JAA tab keeps this worker alive during a run. No payload is used.
  port.onDisconnect.addListener(() => { void chrome.runtime.lastError; });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== SIGNIN_ALARM) return;
  (async () => {
    await ensureState();
    if (!current || current.phase !== 'sign_in') return;
    if (orchestrating) signalCancel(new PullAbort({ status: 'failed', reason: 'signin_timeout' }));
    else await finishRun('failed', 'signin_timeout');
  })().catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  lastReady.delete(tabId);
  (async () => {
    await ensureState();
    if (!current || current.finishing) return;
    if (tabId === current.jaaTabId) {
      current.jaaTabId = null;
      await saveState();
      notifyTabChanged();
      // Closing the JAA tab while reading stops the pull (nothing is saved).
      if (current.phase !== 'sign_in' && orchestrating) {
        signalCancel(new PullAbort({ status: 'cancelled', reason: 'cancelled' }));
      }
      return;
    }
    if (tabId !== current.roamTabId) return;
    // Without the Fleet Admin tab there is no way to reach the server: the server's idle close ends the run.
    if (orchestrating) signalCancel(new PullAbort({ status: 'cancelled', reason: 'cancelled', skipFinish: true }));
    else await clearRunState();
  })().catch(() => {});
});
