import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openOrFocusRunTab } from '../src/run-tabs.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..');
const bridgeSource = readFileSync(join(APP, 'src/roam-bridge.js'), 'utf8');
const workerSource = readFileSync(join(APP, 'src/service-worker.js'), 'utf8');

function bridgeHarness() {
  const sent = [];
  const posted = [];
  const listeners = [];
  const window = {
    addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    postMessage(data, origin) { posted.push({ data, origin }); },
    dispatchEvent() {},
  };
  const document = { documentElement: { dataset: {} } };
  const location = { origin: 'http://127.0.0.1:5181' };
  class FakeCustomEvent {
    constructor(type, init) { this.type = type; this.detail = init?.detail; }
  }
  const chrome = {
    runtime: {
      id: "test-extension-id",
      getManifest: () => ({ version: '1.0.0' }),
      sendMessage: (message) => { sent.push(message); return Promise.resolve({ ok: true }); },
      onMessage: { addListener() {} },
    },
  };
  new Function('window', 'document', 'location', 'chrome', 'CustomEvent', bridgeSource)(
    window, document, location, chrome, FakeCustomEvent,
  );
  return { window, location, listeners, sent, posted };
}

describe('ROAM_TTAG_OPEN page message', () => {
  it('forwards OPEN only from the same window, origin and channel', () => {
    const h = bridgeHarness();
    expect(h.listeners).toHaveLength(1);
    const send = (data, extra = {}) => h.listeners[0]({
      source: h.window, origin: h.location.origin, data, ...extra,
    });

    send({ channel: 'roam-ttag', type: 'ROAM_TTAG_OPEN' }, { origin: 'https://evil.example' });
    send({ channel: 'other', type: 'ROAM_TTAG_OPEN' });
    send({ channel: 'roam-ttag', type: 'ROAM_TTAG_OPEN' }, { source: {} });
    expect(h.sent).toHaveLength(0);

    send({ channel: 'roam-ttag', type: 'ROAM_TTAG_OPEN' });
    expect(h.sent).toEqual([{ type: 'ROAM_TTAG_OPEN' }]);
  });

  it('worker handles OPEN and keeps the current run tab recoverable after close', () => {
    expect(workerSource).toContain("if (message.type === 'ROAM_TTAG_OPEN')");
    expect(workerSource).toContain("openOrFocusRunTab({");
    expect(workerSource).toContain('current.ttagTabId = null;');
    expect(workerSource).toContain('notifyTabChanged();');
  });
});

describe('openOrFocusRunTab', () => {
  it('does nothing when there is no active run', async () => {
    let calls = 0;
    const res = await openOrFocusRunTab({
      tabs: {
        get: async () => { calls++; return { id: 1 }; },
        update: async () => { calls++; },
        create: async () => { calls++; return { id: 2 }; },
      },
      run: null,
      saveState: async () => { calls++; },
    });
    expect(res).toEqual({ ok: true, opened: false });
    expect(calls).toBe(0);
  });

  it('brings the existing run tab back to the front', async () => {
    const calls = [];
    const run = { ttagTabId: 7, ttagOrigin: 'http://localhost:5185' };
    const res = await openOrFocusRunTab({
      tabs: {
        get: async (id) => { calls.push(['get', id]); return { id, windowId: 3 }; },
        update: async (id, patch) => { calls.push(['update', id, patch]); },
        create: async () => { calls.push(['create']); return { id: 99 }; },
      },
      windows: { update: async (id, patch) => { calls.push(['window', id, patch]); } },
      run,
      saveState: async () => { calls.push(['save']); },
    });
    expect(res).toEqual({ ok: true, opened: true, reused: true });
    expect(calls).toEqual([
      ['get', 7],
      ['update', 7, { active: true }],
      ['window', 3, { focused: true }],
    ]);
    expect(run.ttagTabId).toBe(7);
  });

  it('reopens the sign-in tab when the run tab was closed', async () => {
    let saved = 0;
    let changed = 0;
    const run = { ttagTabId: 7, ttagOrigin: 'http://localhost:5185' };
    const res = await openOrFocusRunTab({
      tabs: {
        get: async () => { throw new Error('No tab with id: 7'); },
        update: async () => { throw new Error('should not update a closed tab'); },
        create: async (patch) => {
          expect(patch).toEqual({ url: 'http://localhost:5185/sign-in', active: true });
          return { id: 44, windowId: 3 };
        },
      },
      run,
      saveState: async () => { saved++; },
      onTabChanged: () => { changed++; },
    });
    expect(res).toEqual({ ok: true, opened: true, reused: false });
    expect(run.ttagTabId).toBe(44);
    expect(saved).toBe(1);
    expect(changed).toBe(1);
  });
});
