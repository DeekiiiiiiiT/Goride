// The words are already on the page. This adds the menu, the drive on Home, and what each page needs.
import { openApp } from './app-link.js';
const API = import.meta.env.VITE_SUPABASE_URL, KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, root = document.documentElement, $ = (q) => document.querySelector(q), all = (q) => [...document.querySelectorAll(q)];
const country = async () => { const r = await fetch(`${API}/functions/v1/platform-catalog/v1/countries/JM`, { headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'x-roam-app': 'plug' } }); if (!r.ok) throw new Error('country'); return (await r.json()).country; };

// ---- the phone's menu: #menu in the address opens it, so Back closes it
const menu = $('#menu'), opener = $('#open-menu'), behind = all('header, main, footer, .skip, .line'); let ours = false, was = false;
const menuState = () => { const on = location.hash === '#menu'; behind.forEach((x) => { x.inert = on; }); root.classList.toggle('menu-open', on); if (on) $('#close-menu').focus(); else if (was) opener.focus(); was = on; if (!on) ours = false; };
const closeMenu = () => { if (ours) history.back(); else { history.replaceState(null, '', location.pathname + location.search); location.replace('#closed'); history.replaceState(null, '', location.pathname + location.search); } };
opener.addEventListener('click', () => { ours = true; }); addEventListener('hashchange', menuState); menuState();
$('#close-menu').addEventListener('click', (e) => { e.preventDefault(); closeMenu(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && location.hash === '#menu') closeMenu(); });
for (const q of ['#open-menu', '#close-menu']) $(q).addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } });
// A page picked in the menu takes the menu's place, so Back doesn't open the menu again.
menu.querySelectorAll('nav a, .btn').forEach((a) => a.addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); if (new URL(a.href).pathname === location.pathname) closeMenu(); else location.replace(a.href); }));
matchMedia('(min-width: 900px)').addEventListener('change', (e) => { if (e.matches && location.hash === '#menu') closeMenu(); });

// ---- Home: the drive
if (document.body.classList.contains('drive')) {
  const secs = all('main section'), says = secs.map((s) => s.querySelector('.say')), line = $('.line');
  const COL = ['#3b82ff', '#ff9d2e', '#22d3ee', '#ff4d5e', '#a78bfa', '#34d399', '#3b82ff'];
  secs.forEach((s) => { const li = document.createElement('li'), a = document.createElement('a'), w = document.createElement('span'); a.href = `#${s.id}`; w.textContent = s.dataset.stop; a.append(w); li.append(a); line.append(li); });
  const dots = [...line.querySelectorAll('a')]; let road = null, asked = false;
  /** 0 at the first stop, 1 at the second…: it holds at a stop, then drives on. */
  const where = () => { const y = scrollY, h = innerHeight; for (let i = secs.length - 1; i >= 0; i--) { const top = secs[i].offsetTop; if (y >= top - 1) { if (i === secs.length - 1) return i; const hold = secs[i].offsetHeight - h; return i + Math.min(1, Math.max(0, (y - top - hold * 0.45) / (hold * 0.55 + h))); } } return 0; };
  /** The emergency numbers come from the country's settings; the ones in the page are what they were when it was made. */
  const numbers = () => { asked = true; country().then((c) => c.emergency.forEach((x) => { const at = $(`[data-sos="${x.kind}"]`); if (at && /^[\d ]{2,12}$/.test(x.number)) at.textContent = x.number; })).catch(() => undefined); };
  const move = () => { const p = where(), n = Math.round(p); if (!asked && p > 1) numbers(); says.forEach((s, i) => s.classList.toggle('off', Math.abs(p - i) > 0.42)); dots.forEach((d, i) => { d.classList.toggle('now', i === n); i === n ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current'); }); line.style.setProperty('--p', p / (secs.length - 1)); root.style.setProperty('--c', COL[n]); root.classList.toggle('moved', scrollY > 24); road?.set(p); };
  addEventListener('scroll', move, { passive: true }); addEventListener('resize', move); move();
  const canvas = $('#road'); /** Without the drive the page is still whole: the plain night-to-sunrise background shows. */
  const park = () => { canvas.classList.remove('on'); road = null; }; canvas.addEventListener('webglcontextlost', park);
  const start = () => import('./road.js').then(({ mountRoad }) => { road = mountRoad(canvas, { tooSlow: () => { const r = road; park(); r?.dispose(); window.__parked = true; }, still: matchMedia('(prefers-reduced-motion: reduce)').matches }); window.__road = road; road.set(where()); return road.ready; }).then(() => road && canvas.classList.add('on')).catch((e) => { const r = road; park(); r?.dispose(); console.warn('No 3D here:', e.message); });
  // The words come first: the 3D is fetched once they're on the screen.
  if (document.readyState === 'complete') void start(); else addEventListener('load', () => void start(), { once: true });
}

// ---- Help: our contacts come from the country's settings, so they aren't printed in the page
const talk = $('#talk');
if (talk) country().then((c) => {
  const digits = String(c.support?.whatsapp ?? '').replace(/\D/g, ''), dial = String(c.phone?.dialCode ?? ''), full = digits && !(digits.startsWith(dial) && digits.length > 10) ? dial + digits : digits, mail = String(c.support?.email ?? '');
  const links = { whatsapp: /^\d{10,15}$/.test(full) ? `https://wa.me/${full}` : '', email: /^[^\s@?&]+@[^\s@?&]+\.[a-z]{2,}$/i.test(mail) ? `mailto:${mail}` : '' };
  for (const [k, href] of Object.entries(links)) { const b = talk.querySelector(`[data-reach="${k}"]`); if (href) { b.href = href; b.hidden = false; } }
  talk.hidden = !links.whatsapp && !links.email;
}).catch(() => undefined);

// ---- a shared link, when the app isn't here
if (/^\/open(\/|$)/.test(location.pathname)) openApp(location.pathname.slice(5) + location.search);

// ---- Routes: find, switch, show more
const cards = $('#cards');
if (cards) {
  const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const rows = [...cards.children].map((li) => ({ li, kind: li.dataset.kind, words: ` ${plain(li.querySelector('span').textContent.replace(li.querySelector('.no')?.textContent ?? '', (n) => `${n} `))}` })), step = Number(cards.dataset.shown);
  const find = $('#find'), form = $('.find'), more = $('#more'), none = $('#none'), count = $('#count'), pills = all('.pills button'); let kind = rows.some((r) => r.kind === 'bus') ? 'bus' : 'taxi', shown = step;
  const draw = () => {
    const ask = plain(find.value).split(' ').filter((w) => w && w !== 'to'), hit = (r) => ask.every((w) => r.words.includes(` ${w}`)), found = rows.filter(hit), mine = found.filter((r) => r.kind === kind), first = new Set(mine.slice(0, shown));
    rows.forEach((r) => { r.li.hidden = !first.has(r); }); more.hidden = mine.length <= shown; none.hidden = mine.length > 0; cards.hidden = !mine.length;
    count.textContent = !ask.length ? '' : mine.length === 1 ? '1 route' : mine.length ? `${mine.length} routes` : ''; pills.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    history.replaceState(history.state, '', `${location.pathname}${find.value.trim() || kind === 'taxi' ? `?${new URLSearchParams({ ...(find.value.trim() ? { q: find.value.trim() } : {}), ...(kind === 'taxi' ? { show: 'taxis' } : {}) })}` : ''}${location.hash}`);
    return found;
  };
  const before = new URLSearchParams(location.search); find.value = (before.get('q') ?? '').slice(0, 80); if (before.get('show') === 'taxis') kind = 'taxi';
  form.hidden = false; form.addEventListener('submit', (e) => { e.preventDefault(); find.blur(); });
  // Typing a place that only taxis (or only buses) go to shows those.
  find.addEventListener('input', () => { shown = step; const found = draw(); if (found.length && !found.some((r) => r.kind === kind)) { kind = found[0].kind; draw(); } });
  pills.forEach((b) => b.addEventListener('click', () => { kind = b.dataset.kind; shown = step; draw(); }));
  more.addEventListener('click', () => { const at = shown; shown += step; draw(); [...cards.children].filter((li) => !li.hidden)[at]?.querySelector('a').focus({ preventScroll: true }); });
  $('#clear').addEventListener('click', () => { find.value = ''; shown = step; draw(); find.focus(); }); draw();
}
