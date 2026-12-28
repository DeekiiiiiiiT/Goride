import { clearAgreed, hasAgreed, saveAgreed } from './agreement.js';

const $ = (id) => document.getElementById(id);

function show(name, moveFocus = true) {
  for (const id of ['ask', 'on', 'off']) $(id).hidden = id !== name;
  $('problem').hidden = true;
  if (!moveFocus) return;
  const title = $(name).querySelector('h1');
  title.tabIndex = -1;
  title.focus();
}

function press(id, action) {
  $(id).addEventListener('click', async () => {
    try { await action(); } catch (_) { $('problem').hidden = false; }
  });
}

/** Also ends a pull that is waiting for the answer or already reading. */
async function refuse() {
  await clearAgreed();
  await chrome.runtime.sendMessage({ type: 'TTAG_NOT_AGREED' });
  show('off');
}

press('yes', async () => { await saveAgreed(); await chrome.runtime.sendMessage({ type: 'TTAG_AGREED' }); show('on'); });
press('no', refuse);
press('stop', refuse);
press('again', async () => show('ask'));

hasAgreed().then((yes) => show(yes ? 'on' : 'ask', false)).catch(() => show('ask', false));
