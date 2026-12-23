/*
 * Joins one Dominion tab to the JAA tab it opened. Keeps only the two tab numbers, in session storage,
 * so it survives Chrome putting it to sleep while staff sign in. The file passes through and is not kept.
 */
const KEY = 'run';
const JAA = new URL(chrome.runtime.getManifest().content_scripts[0].matches[0].replace('*', '')).origin;
const getRun = async () => (await chrome.storage.session.get(KEY))[KEY] || null;
const clearRun = () => chrome.storage.session.remove(KEY);
const tell = (run, message) => chrome.tabs.sendMessage(run.roam, { ...message, id: run.id }).catch(() => {});
let starting = Promise.resolve();

async function start(roam, id) {
  const old = await getRun();
  await clearRun();
  if (old) await chrome.tabs.remove(old.jaa).catch(() => {});
  const tab = await chrome.tabs.create({ url: JAA + '/reports/myreports.aspx', active: true, openerTabId: roam });
  await chrome.storage.session.set({ [KEY]: { id, roam, jaa: tab.id } });
}

async function finish(run, message) {
  await clearRun();
  await tell(run, message);
  const tab = await chrome.tabs.update(run.roam, { active: true }).catch(() => null);
  if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  if (message.csv) await chrome.tabs.remove(run.jaa).catch(() => {});
}

async function handle(m, sender) {
  const tab = sender.tab && sender.tab.id;
  if (tab == null || sender.frameId !== 0) return null;
  if (sender.origin !== JAA) {
    if (m.type === 'START') {
      starting = start(tab, String(m.id));
      await starting;
      return { ok: true };
    }
    if (m.type === 'STOP') {
      await starting.catch(() => {}); // Stop can come while the tab is still opening
      const run = await getRun();
      if (!run || run.roam !== tab) return null;
      await clearRun();
      await chrome.tabs.remove(run.jaa).catch(() => {});
    }
    return null;
  }
  await starting.catch(() => {});
  const run = await getRun();
  if (!run || run.jaa !== tab) return { run: false };
  if (m.type === 'STEP') await tell(run, { type: 'STEP', step: m.step });
  if (m.type === 'DONE') await finish(run, { type: 'DONE', csv: m.csv, reason: m.reason });
  return { run: true };
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  handle(m, sender).then(reply, () => reply(null));
  return true;
});

chrome.tabs.onRemoved.addListener(async (tab) => {
  const run = await getRun();
  if (run && run.jaa === tab) await finish(run, { type: 'DONE', reason: 'closed' });
  else if (run && run.roam === tab) await clearRun();
});
