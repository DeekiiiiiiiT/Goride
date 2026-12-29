// The one job left on the web: a new password from the email's link (docs/plans/plug-website.md §8).
import { openApp } from './app-link.js';
const API = import.meta.env.VITE_SUPABASE_URL, KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, $ = (id) => document.getElementById(id);
const code = /^#reset=([\w\-.~]{8,512})$/.exec(location.hash)?.[1];
// Out of the address at once, so it isn't kept in the history or passed on.
history.replaceState(null, '', location.pathname);
// A newer link opened in this same tab changes only the part after #, so the page is started again for it.
addEventListener('hashchange', () => { if (location.hash.startsWith('#reset=')) location.reload(); });
let pass = null; // the link works once: kept until the new password is accepted
const call = async (path, method, body) => { const r = await fetch(`${API}/auth/v1/${path}`, { method, headers: { apikey: KEY, authorization: `Bearer ${pass ?? KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }; };
const show = (id) => ['new-password', 'pw-again', 'pw-done'].forEach((x) => { $(x).hidden = x !== id; });
const form = $('new-password'), input = $('pw'), bad = $('pw-bad'), save = form.querySelector('[type=submit]');
const say = (words) => { bad.textContent = words; words ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid'); if (words) input.focus(); };
show(code ? 'new-password' : 'pw-again');
$('pw-show').addEventListener('click', (e) => { const on = input.type === 'password'; input.type = on ? 'text' : 'password'; e.currentTarget.textContent = on ? 'Hide' : 'Show'; e.currentTarget.setAttribute('aria-pressed', String(on)); });
form.addEventListener('submit', async (e) => {
  e.preventDefault(); if (save.disabled) return; if (input.value.length < 8) return say('Use at least 8 characters'); if (new TextEncoder().encode(input.value).length > 72) return say('Use 72 characters or fewer');
  say(''); save.disabled = true; save.textContent = 'Saving…';
  try {
    if (!pass) { const r = await call('verify', 'POST', { type: 'recovery', token_hash: code }); if (r.status === 429) return say('Too many tries. Wait a minute, then try again.'); if (r.status >= 500) throw new Error('server'); if (!r.ok || !r.data.access_token) return show('pw-again'); pass = r.data.access_token; }
    const r = await call('user', 'PUT', { password: input.value });
    if (r.data.error_code === 'same_password') return say('Use a different password from the old one');
    if (r.data.error_code === 'weak_password') return say('Choose a stronger password');
    if (r.status === 401 || r.status === 403) return show('pw-again');
    if (!r.ok) throw new Error('server');
    input.value = ''; void call('logout?scope=local', 'POST', {}).catch(() => undefined); show('pw-done'); openApp($('open-app').dataset.page); $('pw-done').focus();
  } catch { say("Couldn't save it. Check your internet and try again."); } finally { save.disabled = false; save.textContent = 'Save password'; }
});
