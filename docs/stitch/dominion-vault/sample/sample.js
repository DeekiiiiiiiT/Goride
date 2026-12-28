// Dominion vault: a moving design sample. Nothing here signs in, saves or sends anything. All numbers are made up.
import { I } from './icons.js';
import { createVault } from './vault.js';

const $ = (q, r = document) => r.querySelector(q);
const q = new URLSearchParams(location.search);
const reduced = q.has('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
if (q.has('embed')) document.documentElement.classList.add('embed');
const canvas = $('#vault'), gate = $('#gate'), home = $('#home'), flash = $('#flash');
const no3d = () => { document.documentElement.classList.add('no3d'); canvas.style.visibility = 'hidden'; };
/** No 3D on this device: the form works the same over a still picture. */
const stillVault = () => { no3d(); return new Proxy({}, { get: (_, k) => (k === 'info' ? { still: true } : () => 0) }); };
let vault;
try { vault = createVault(canvas, { reduced, onLost: no3d }); } catch { vault = stillVault(); }
const phone = () => innerWidth <= 700;
let state = '', timer = 0, dark = q.get('theme') !== 'light';

/* ---------------- sign-in ---------------- */
const steps = (n) => `<span class="steps" role="img" aria-label="Step ${n} of 2"><i class="${n > 1 ? 'done' : 'on'}"></i><i class="${n > 1 ? 'on' : ''}"></i></span>`;
const head = (t, n) => `<div class="head"><h1>${t}</h1>${n ? steps(n) : ''}</div>`;
const say = (kind, icon, text) => `<div class="say ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${I[icon]}<span>${text}</span></div>`;
const email = (v = '') => `<div class="field"><label class="lab" for="em">Work email</label><input class="inp" id="em" type="email" autocomplete="off" value="${v}" placeholder="you@example.com" /></div>`;
const pass = (id, lab, v = '') => `<div class="field"><label class="lab" for="${id}">${lab}</label><input class="inp has" id="${id}" type="password" autocomplete="off" value="${v}" /><button type="button" class="peek" data-peek="${id}" aria-label="Show password">${I.Eye}</button></div>`;
const go = (t, icon = '', busy) => `<button class="btn go" type="submit" ${busy ? 'disabled aria-busy="true"' : ''}>${busy ? '<span class="spin"></span>' : ''}${t}${icon ? I[icon] : ''}</button>`;
const code = (v = '') => `<div class="code"><input id="otp" inputmode="numeric" maxlength="6" autocomplete="off" aria-label="6-digit code" value="${v}" /><div class="cells" aria-hidden="true"></div></div>`;
const signIn = (note = '', busy, v = ['', '']) => `<form class="hub">${head('Sign in', 1)}${note}${email(v[0])}${pass('pw', 'Password', v[1])}${go(busy ? 'Checking' : 'Unlock', busy ? '' : 'LockOpen', busy)}<div class="pair"><button type="button" class="btn" data-to="forgot">Forgot password</button><button type="button" class="btn" data-to="help">Need access?</button></div></form>`;
const authStep = (note = '', busy, v = '') => `<form class="hub">${head('Enter your code', 2)}${note || `<p style="color:var(--muted);margin:-8px 0 16px">From your authenticator app.</p>`}${code(v)}${go(busy ? 'Checking' : 'Unlock', busy ? '' : 'LockOpen', busy)}<div class="pair" style="grid-template-columns:1fr"><button type="button" class="btn" data-to="signin">${I.LogOut}Sign out</button></div></form>`;
function fakeQr() {
  let r = '', n = 7;
  const eye = (x, y) => `<path d="M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z" fill-rule="evenodd"/>`;
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
    n = (n * 1103515245 + 12345) & 0x7fffffff;
    if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
    if (n % 100 < 48) r += `M${x} ${y}h1v1h-1z`;
  }
  return `<svg viewBox="0 0 25 25" width="100%" height="100%" role="img" aria-label="Sample code to scan" fill="#15121f"><path d="${r}"/>${eye(0, 0)}${eye(18, 0)}${eye(0, 18)}</svg>`;
}
const G = {
  signin: { name: 'Sign in', html: () => signIn(), v: () => vault.locked() },
  checking: { name: 'Checking', html: () => signIn('', true, ['test@example.com', 'sample-words']), v: () => { vault.locked(); vault.busy(); } },
  wrong: { name: 'Wrong password', html: () => signIn(say('bad', 'TriangleAlert', 'Incorrect credentials'), false, ['test@example.com', 'sample-words']), v: () => vault.refuse() },
  lockout: { name: 'Locked out', html: () => `<div class="hub mid"><span class="sr" role="alert">Too many tries. Try again in about 15 minutes.</span><h1>Locked</h1><p aria-hidden="true">Too many tries. Try again in</p><div class="big" id="clock" aria-hidden="true">14:32</div></div>`, v: () => vault.lockout(0.97) },
  offline: { name: 'No signal', html: () => signIn(say('warn', 'WifiOff', 'No signal. You need the internet to sign in.')), v: () => vault.offline() },
  code: { name: 'Code step', html: () => authStep(), v: () => vault.half() },
  badcode: { name: 'Wrong code', html: () => authStep(say('bad', 'TriangleAlert', 'That code was not accepted. Try the next one.')), v: () => { vault.half(); vault.refuse(); } },
  setup: { name: 'First time: set up code', wide: 1, html: () => `<form class="hub wide">${head('Set up your code', 2)}<div class="qr"><div class="pic">${fakeQr()}</div><div><span style="font-size:14px">Scan with your authenticator app, or type this key</span><code>SAMP LEKE YONL Y234</code><button type="button" class="btn" data-copy style="min-height:44px">${I.Copy}Copy key</button></div></div>${code()}${go('Finish setup', 'LockOpen')}<div class="pair"><button type="button" class="btn">${I.RefreshCw}New code</button><button type="button" class="btn" data-to="signin">${I.LogOut}Sign out</button></div></form>`, v: () => vault.half() },
  forgot: { name: 'Forgot password', html: () => `<form class="hub">${head('Reset password')}${email()}${go('Email me a link', 'Mail')}<div class="pair" style="grid-template-columns:1fr"><button type="button" class="btn" data-to="signin">${I.ArrowLeft}Back</button></div></form>`, v: () => vault.locked() },
  sent: { name: 'Reset link sent', html: () => signIn(say('good', 'Check', 'Check your email for the reset link.')), v: () => vault.locked() },
  newpass: { name: 'Choose a new password', html: () => `<form class="hub">${head('New password')}${pass('p1', 'New password (8 or more characters)')}${pass('p2', 'Type it again')}${go('Save password', 'KeyRound')}</form>`, v: () => vault.locked() },
  expired: { name: 'Reset link expired', html: () => `<div class="hub mid"><h1>This link has expired</h1><p style="margin-bottom:22px">Ask for a new one from the sign-in screen.</p><button class="btn go" data-to="signin">Back to sign in</button></div>`, v: () => { vault.locked(); vault.refuse(); } },
  help: { name: 'Need access?', html: () => `<div class="hub">${head('Need access?')}<div class="help"><div style="--c:var(--vehicles)"><span class="tile">${I.Shield}</span><span><strong>No account yet</strong><small>Ask the owner to add you under Staff and roles.</small></span></div><div style="--c:var(--stations)"><span class="tile">${I.Smartphone}</span><span><strong>Lost your authenticator</strong><small>Ask the owner to reset it.</small></span></div></div><button type="button" class="btn" data-to="signin">${I.ArrowLeft}Back</button></div>`, v: () => vault.locked() },
  resume: { name: 'Already signed in (opening)', html: () => `<div class="hub bare mid"><span class="sr" role="status">Opening Dominion</span></div>`, v: () => { vault.locked(); vault.busy(); } },
};

function frame() {
  const W = innerWidth, H = innerHeight;
  if (phone()) {
    const bare = state === 'resume';
    const hubPx = Math.min(W * 0.3, 122);
    const hub = $('.hub', gate);
    const top = H - (bare || !hub ? H * 0.5 : hub.offsetHeight);
    return { hubPx: bare ? hubPx * 1.15 : hubPx, offY: H / 2 - (bare ? H * 0.46 : Math.max(hubPx * 1.2, top / 2 + 4)) };
  }
  const base = Math.max(248, Math.min(H * 0.284, 330));
  return { hubPx: G[state]?.wide ? Math.max(330, H * 0.37) : state === 'resume' ? base * 0.86 : base, offY: 0 };
}
function fit(d) {
  const f = frame();
  document.documentElement.style.setProperty('--hubd', `${f.hubPx * 1.98}px`);
  document.documentElement.style.setProperty('--hy', `${-f.offY}px`);
  vault.layout(f, d);
}
function show(name, first) {
  clearTimeout(timer); clearInterval(show.clock); cancelOpening();
  state = name;
  const s = G[name];
  home.hidden = true; home.classList.remove('enter');
  canvas.style.visibility = 'visible'; canvas.style.opacity = 1;
  if (!reduced) vault.start();
  gate.hidden = false; gate.classList.remove('gone'); gate.innerHTML = s.html();
  fit(first ? 0 : 0.6);
  s.v();
  drawCode();
  if (!q.has('embed') && !phone()) gate.querySelector('input:not([value]), #otp')?.focus({ preventScroll: true });
  if (name === 'lockout') { let left = 872; show.clock = setInterval(() => { left -= 1; $('#clock').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`; vault.lockout(left / 900); }, 1000); }
  prime();
  if (name === 'resume') timer = setTimeout(() => enter(true), reduced ? 300 : 900);
  syncDemo();
}
function drawCode() {
  const inp = $('#otp'); if (!inp) return;
  const old = $('.cells').textContent;
  $('.cells').innerHTML = Array.from({ length: 6 }, (_, i) => `<span class="${i === Math.min(5, inp.value.length) ? 'at' : ''}">${inp.value[i] ? (old[i] === inp.value[i] ? `<i style="font-style:normal">${inp.value[i]}</i>` : `<b>${inp.value[i]}</b>`) : ''}</span>`).join('');
}
gate.addEventListener('input', (e) => {
  if (e.target.id === 'otp') { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); drawCode(); }
  vault.key();
});
gate.addEventListener('focusin', () => state !== 'offline' && state !== 'lockout' && vault.focus(true));
gate.addEventListener('focusout', () => state !== 'offline' && state !== 'lockout' && vault.focus(false));
gate.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.to) show(b.dataset.to);
  if (b.dataset.peek) { const i = $('#' + b.dataset.peek); i.type = i.type === 'password' ? 'text' : 'password'; b.innerHTML = i.type === 'password' ? I.Eye : I.EyeOff; b.setAttribute('aria-label', i.type === 'password' ? 'Show password' : 'Hide password'); }
  if ('copy' in b.dataset) { b.innerHTML = I.Check + 'Copied'; }
});
gate.addEventListener('submit', (e) => {
  e.preventDefault();
  const btn = $('.btn.go', gate);
  if (btn.disabled) return;
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Checking';
  vault.busy();
  const next = { code: () => enter(), badcode: () => enter(), setup: () => enter(), forgot: () => show('sent'), newpass: () => show('signin') }[state] || (() => show('code'));
  timer = setTimeout(next, 650);
});

/* ---------------- opening ---------------- */
let ending = 0;
function cancelOpening() {
  clearTimeout(ending);
  removeEventListener('pointerdown', enter.skip); removeEventListener('keydown', enter.skip);
  flash.getAnimations().forEach((a) => a.cancel());
}
function enter(fast) {
  clearTimeout(timer); clearInterval(show.clock);
  gate.classList.add('gone');
  paintHome('home');
  state = 'home'; syncDemo();
  const ms = document.documentElement.classList.contains('no3d') ? 0 : vault.open(fast);
  if (!ms) { finish(); return; }
  home.classList.remove('enter');
  // The light at the end of the tunnel becomes the page.
  flash.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1, offset: 0.84 }, { opacity: 0 }], { duration: ms + 420, easing: 'ease-out' });
  ending = setTimeout(finish, ms * 0.985);
  enter.skip = () => { cancelOpening(); finish(); };
  addEventListener('pointerdown', enter.skip);
  addEventListener('keydown', enter.skip);
}
function finish() {
  removeEventListener('pointerdown', enter.skip); removeEventListener('keydown', enter.skip);
  gate.hidden = true; gate.innerHTML = '';
  canvas.style.visibility = 'hidden'; vault.stop();
  home.classList.add('enter');
  setTimeout(() => home.classList.remove('enter'), 1200);
}
function leave() {
  show('signin'); vault.close();
  gate.classList.add('gone');
  flash.animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: reduced ? 0 : 350 });
  setTimeout(() => gate.classList.remove('gone'), reduced ? 0 : 450);
}

/* ---------------- home (made-up sample numbers) ---------------- */
const NAV = [['', [['Overview', 'LayoutDashboard', 1]]], ['Master data', [['Vehicles', 'Car', 0, 5], ['Places and Maps', 'Map'], ['Fuel', 'Fuel'], ['Tolls', 'Coins'], ['Tax', 'Scale']]], ['Engines', [['Fuel Brain', 'Droplets'], ['Toll Brain', 'Route'], ['Matching Brain', 'Combine']]], ['Distribution', [['Apps', 'AppWindow'], ['Data API', 'Gauge'], ['Change requests', 'Inbox', 0, 5]]], ['Platform', [['Staff and roles', 'Shield'], ['Activity log', 'ClipboardList'], ['Platform Ops', 'ShieldCheck'], ['Global settings', 'Globe']]], ['Back office', [['GCT registrations', 'BadgeCheck'], ['Ledger', 'BookOpen'], ['Remittance', 'Receipt']]]];
const CELLS = [['Stations', 'Fuel', 'stations', 82, '213 of 260 verified'], ['Toll plazas', 'Coins', 'tolls', 96], ['Places', 'Map', 'places', 74], ['Vehicles', 'Car', 'vehicles', 88], ['Places quality', 'MapPinCheck', 'quality', 69]];
const LOG = [['Station price checked', 'Stations', 'A. Sample', 'Today, 2:14 pm', 'Fuel', 'stations'], ['New town pin approved', 'Places', 'B. Sample', 'Today, 11:40 am', 'Map', 'places'], ['Model year corrected', 'Vehicles', 'A. Sample', 'Yesterday, 4:05 pm', 'Car', 'vehicles'], ['Plaza rate updated', 'Toll plazas', 'A. Sample', 'Fri 25 Dec, 9:20 am', 'Coins', 'tolls']];
const APPS = [['Roam Fleet', 'Today, 2:00 pm'], ['Roam Driver', 'Today, 2:00 pm'], ['Roam Plug', 'Today, 1:30 pm']];
const gauge = (v) => `<svg viewBox="0 0 66 66" fill="none" stroke-width="4"><circle cx="33" cy="33" r="30" stroke="color-mix(in srgb,var(--text) 14%,transparent)"/>${v === null ? '' : `<circle cx="33" cy="33" r="30" stroke="var(--c)" stroke-linecap="round" pathLength="100" stroke-dasharray="${v} 100"/>`}</svg>`;
const arc = (r, a, b, c) => { const p = (t) => { const x = t * Math.PI * 2 - Math.PI / 2; return `${200 + Math.cos(x) * r} ${200 + Math.sin(x) * r}`; }; return `<path d="M${p(a)}A${r} ${r} 0 ${b - a > 0.5 ? 1 : 0} 1 ${p(b)}" stroke="${c}" stroke-width="15" stroke-linecap="round" fill="none"/>`; };
const teeth = (r1, r2, n, every, w) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, k = i % every ? r1 : r1 - 7; return `<path d="M${200 + Math.cos(a) * k} ${200 + Math.sin(a) * k}L${200 + Math.cos(a) * r2} ${200 + Math.sin(a) * r2}" stroke-width="${i % every ? w : w * 2}"/>`; }).join('');
const iris = () => Array.from({ length: 9 }, (_, i) => `<path transform="rotate(${i * 40} 200 200)" d="M200 200C214 160 250 116 306 118"/>`).join('');
const core = (a, b) => { const t = a + b, m = t ? a / t : 0; return `<button class="ring" aria-label="${t} waiting. Open change requests"><svg class="r" viewBox="0 0 400 400" fill="none"><defs><radialGradient id="cg"><stop offset="0" stop-color="#ff5a90" stop-opacity=".34"/><stop offset=".6" stop-color="#7c5cff" stop-opacity=".12"/><stop offset="1" stop-color="#7c5cff" stop-opacity="0"/></radialGradient><linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop stop-color="var(--panel2)"/><stop offset=".5" stop-color="var(--line)"/><stop offset="1" stop-color="var(--panel)"/></linearGradient></defs><circle cx="200" cy="200" r="235" fill="url(#cg)"/><g class="turn" stroke="var(--ctl)">${teeth(188, 194, 120, 10, 1.3)}</g><circle cx="200" cy="200" r="162" stroke="url(#m)" stroke-width="31"/><circle cx="200" cy="200" r="178" stroke="var(--line)"/><circle cx="200" cy="200" r="146" stroke="var(--line)"/>${t ? arc(162, 0.018, Math.max(0.03, m - 0.018), 'var(--places)') + arc(162, m + 0.018, 0.982, 'var(--vehicles)') : ''}<circle cx="200" cy="200" r="134" fill="var(--panel)" stroke="var(--line)"/><g class="turn b" stroke="var(--line)" stroke-width="1.5">${iris()}</g><circle cx="200" cy="200" r="86" fill="var(--panel)" opacity=".86"/></svg><span class="num">${t}<small>waiting</small></span></button>`; };
const splitBtns = `<div class="split"><button class="btn" style="--c:var(--places)">${I.Map}Places<b>9</b></button><button class="btn" style="--c:var(--vehicles)">${I.Car}Vehicles<b>5</b></button></div>`;
const cells = (off) => `<div class="cellsv">${CELLS.map(([n, ic, c, v, sub], i) => { const dead = off === i; return `<button class="cell ${i < 2 ? 'w' : ''} ${dead ? 'off' : ''}" style="--c:var(--${c});--i:${i}"><span class="in"></span><span class="door"><span class="dial">${gauge(dead ? null : v)}<b>${dead ? '–' : v}</b></span><span class="n">${I[ic]}${n}${dead ? '<small>Not scored yet</small>' : sub ? `<small>${sub}</small>` : ''}</span></span></button>`; }).join('')}</div>`;
const logList = () => LOG.map(([t, d, w, at, ic, c]) => `<div class="line"><span class="tile" style="--c:var(--${c})">${I[ic]}</span><span style="min-width:0"><strong>${t}</strong><small>${d} · ${w}</small></span><time>${at.replace(', ', '<br>')}</time></div>`).join('');
const appList = () => APPS.map(([n, at]) => `<div class="line"><span class="tile" style="--c:var(--vehicles)">${I.AppWindow}</span><strong>${n}</strong><time>${at.replace(', ', '<br>')}</time></div>`).join('');
const failed = `<div class="none">Couldn’t load this<button class="btn">${I.RefreshCw}Try again</button></div>`;
const rail = (cls = '') => `<aside class="rail ${cls}"><div class="brand"><span class="mark"><i></i></span>DOMINION</div><nav class="nav" aria-label="Dominion">${NAV.map(([h, l]) => `${h ? `<h3>${h}</h3>` : ''}${l.map(([n, i, on, b]) => `<button class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}>${I[i]}${n}${b ? `<em>${b}</em>` : ''}</button>`).join('')}`).join('')}</nav></aside>`;
const H = {
  home: 'Home', loading: 'Home: loading', error: 'Home: couldn’t load', part: 'Home: one part failed', alert: 'Home: something needs you', clear: 'Home: nothing waiting',
};
/** Paint an empty Home (no data in it) behind the door while the person types.
 *  Otherwise the browser paints those shapes for the first time in the middle of the opening, and it stutters. */
function prime() {
  if (prime.done || reduced || q.has('embed')) return;
  prime.done = true;
  setTimeout(() => {
    if (!home.hidden || gate.hidden) return;
    paintHome('prime');
    home.inert = true; home.setAttribute('aria-hidden', 'true');
    setTimeout(() => { if (home.inert) { home.hidden = true; home.innerHTML = ''; unprime(); } }, 700);
  }, 250);
}
const unprime = () => { home.inert = false; home.removeAttribute('aria-hidden'); };
function paintHome(kind) {
  if (kind !== 'prime') unprime();
  const alertB = kind === 'alert';
  const body = kind === 'loading'
    ? `<div class="row1" aria-busy="true"><div class="core"><div class="sk" style="width:min(300px,30vh);aspect-ratio:1;border-radius:50%"></div><div class="sk" style="width:100%;max-width:420px;height:54px"></div></div><div class="cellsv">${CELLS.map((_, i) => `<div class="cell sk ${i < 2 ? 'w' : ''}"></div>`).join('')}</div></div><span class="sr" role="status">Loading</span>`
    : kind === 'error'
      ? `<div class="none" style="flex:1;align-content:center"><span class="tile" style="--c:var(--stations);width:64px;height:64px">${I.WifiOff}</span><h2 style="color:var(--text)">Couldn’t load Overview</h2><button class="btn go" style="width:200px;isolation:isolate">Try again</button></div>`
      : `<div class="row1"><div class="core">${kind === 'clear' ? core(0, 0) : core(...(kind === 'prime' ? [1, 1] : [9, 5]))}${kind === 'clear' ? '' : splitBtns}</div>${cells(kind === 'part' ? 1 : -1)}</div>
         <div class="row2"><section class="panel"><h2>Recent changes</h2>${kind === 'part' ? failed : logList()}</section><section class="panel"><h2>Apps last sync</h2>${appList()}</section></div>
         <div class="two"><button class="btn" data-sheet="log">${I.History}Changes</button><button class="btn" data-sheet="apps">${I.AppWindow}Apps</button></div>`;
  home.innerHTML = `${rail()}<div class="body"><header class="top"><button class="ico menu" data-menu aria-label="Open menu">${I.Menu}</button><h1 class="ph" style="display:${phone() ? 'block' : 'none'}">Overview</h1>
    <label class="find dk">${I.Search}<input aria-label="Find a page" placeholder="Find a page" /></label><span class="dk" style="flex:1"></span>
    <button class="ico ph" data-sheet="alert" aria-label="${alertB ? 'Alerts, 1 needs you' : 'Alerts'}" style="${alertB ? 'color:var(--warn);background:var(--warn-bg)' : ''}">${I.Bell}</button>
    <button class="ico dk" data-theme aria-label="Light or dark">${dark ? I.Sun : I.Moon}</button>
    <span class="who dk"><span class="face"><span>TO</span></span><span>Test Owner<small>Owner</small></span></span><button class="ico" data-out aria-label="Sign out" title="Sign out">${I.LogOut}</button></header>
    <div class="stage"><div class="title"><h1>Overview</h1>${alertB ? `<button class="btn alert" data-sheet="alert">${I.Pause}Research is paused</button>` : ''}<span style="flex:1"></span><button class="btn">${I.RefreshCw}Refresh</button></div>${body}</div></div>`;
  home.hidden = false;
}
function sheet(kind) {
  const t = { log: ['Recent changes', logList()], apps: ['Apps last sync', appList()], alert: ['Needs you', `<p style="margin-bottom:16px">Research is paused: today’s research spend reached the daily cap.</p><button class="btn go" style="isolation:isolate">Open settings</button>`] }[kind];
  const d = document.createElement('div'); d.className = 'pop';
  d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${t[0]}"><header><h2>${t[0]}</h2><button class="ico" aria-label="Close">${I.X}</button></header>${t[1]}</div>`;
  const from = document.activeElement;
  const shut = () => { if (d.classList.contains('bye')) return; d.classList.add('bye'); removeEventListener('keydown', esc); from?.focus(); setTimeout(() => d.remove(), reduced ? 0 : 160); };
  const esc = (e) => { if (e.key === 'Escape') shut(); };
  d.onclick = (e) => { if (e.target === d || e.target.closest('header button')) shut(); };
  addEventListener('keydown', esc);
  home.append(d);
  $('header button', d).focus();
}
home.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if ('out' in b.dataset) leave();
  if ('theme' in b.dataset) setTheme(!dark);
  if (b.dataset.sheet) sheet(b.dataset.sheet);
  if ('menu' in b.dataset) { const d = document.createElement('div'); d.className = 'pop'; d.innerHTML = rail('show'); d.onclick = () => d.remove(); home.append(d); }
});
function showHome(kind) { cancelOpening(); state = kind; clearTimeout(timer); clearInterval(show.clock); gate.hidden = true; gate.innerHTML = ''; canvas.style.visibility = 'hidden'; vault.stop(); paintHome(kind); syncDemo(); }

/* ---------------- sample controls ---------------- */
function setTheme(v) { dark = v; document.documentElement.classList.toggle('dark', v); vault.setLight(!v); if (H[state]) paintHome(state); syncDemo(); }
const demo = $('#demo');
demo.innerHTML = `Sample<select aria-label="Screen to show"><optgroup label="Sign in">${Object.entries(G).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</optgroup><optgroup label="Home">${Object.entries(H).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</optgroup></select><button data-d="play">Play unlock</button><button data-d="theme">Light</button><button data-d="phone">Phone</button>`;
function syncDemo() { const s = $('select', demo); if (s) s.value = state; const t = $('[data-d=theme]', demo); if (t) t.textContent = dark ? 'Light' : 'Dark'; }
const jump = (k) => (H[k] ? showHome(k) : show(k));
$('select', demo).onchange = (e) => jump(e.target.value);
demo.onclick = (e) => {
  const k = e.target.dataset?.d;
  if (k === 'play') { show('code'); timer = setTimeout(() => enter(), 1100); }
  if (k === 'theme') setTheme(!dark);
  if (k === 'phone') {
    const open = $('.phoneview');
    if (open) { open.remove(); e.target.textContent = 'Phone'; if (!H[state] && !reduced) vault.start(); return; }
    const d = document.createElement('div'); d.className = 'phoneview';
    d.innerHTML = `<iframe title="Phone view" src="?embed&theme=${dark ? 'dark' : 'light'}&s=${state}"></iframe>`;
    document.body.append(d); e.target.textContent = 'Close phone'; vault.stop();
  }
};
addEventListener('pointermove', (e) => vault.pointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1));
addEventListener('resize', () => { vault.resize(); if (!H[state]) fit(0); });
window.sample = { jump, enter, vault, setTheme };
if (!dark) setTheme(false);
const first = q.get('s');
if (first && H[first]) showHome(first); else show(G[first] ? first : 'signin', true);
