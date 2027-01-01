/**
 * The words and layout of every page on roamplug.app (docs/plans/plug-website.md).
 * Plain text in, plain HTML out: vite.web.config.ts writes the fixed pages when the site is built, api/routes.mjs writes the route pages when they're asked for.
 */
import edges from './pictures/edges.mjs';

export const SITE = 'https://roamplug.app';
export const PLAY = 'https://play.google.com/store/apps/details?id=co.roam.plug';
const PARTNERS = 'https://partners.roamplug.app';
const PRIVACY = 'https://roamenterprise.co/privacy';

/** Every value that didn't come from this file goes through here. */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const money = (n, currency = 'JMD') => `${currency === 'JMD' ? 'J$' : `${currency} `}${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const MENU = svg('M4 7h16M4 12h16M4 17h16'), CLOSE = svg('M6 6l12 12M18 6 6 18'), BACK = svg('M19 12H5m6-6-6 6 6 6'), LENS = svg('M20 20l-4.6-4.6M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z'), DOWN = svg('m6 9 6 6 6-6'), CHAT = svg('M4 5h16v11H9l-5 4z'), MAIL = svg('M3 6h18v12H3zM3 7l9 6 9-6');
const icon = (n) => `<img src="/icons/places/${n}.svg" alt="" width="34" height="34" loading="lazy" />`;
const tile = (n, tint) => `<b class="tile" style="--tint:${tint}">${icon(n)}</b>`;

const STORE = `<a class="store" data-for="and pc" href="${PLAY}"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="#34d399" d="M4 2.5v19l9.5-9.5z"/><path fill="#3b82ff" d="M4 2.5 13.5 12l3-3z"/><path fill="#ff4d5e" d="m4 21.5 12.5-6.5-3-3z"/><path fill="#ffc21a" d="m16.5 9-3 3 3 3 4.7-2.5a.6.6 0 0 0 0-1z"/></svg><span><small>Get it on</small>Google Play</span></a>`;
const IPHONE = (on = 'ios pc') => `<p class="soon" data-for="${on}">${tile('mobile-phone', '#e2e8f0')}iPhone app coming soon</p>`;

/** One still picture of our 3D town, with a light running along the edges of the road. */
function scene(name, c, extra = '') {
  const light = (shape, box) => (edges[name]?.[shape] ?? []).filter(Boolean).length
    ? `<svg class="light ${shape}" viewBox="0 0 ${box}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${edges[name][shape].filter(Boolean).map((d) => `<path pathLength="100" d="${d}"/>`).join('')}</svg>` : '';
  return `<div class="scene ${extra}" style="--c:${c}"><picture><source media="(max-width: 899px)" srcset="/s/${name}-tall.webp" /><img src="/s/${name}-wide.webp" alt="" fetchpriority="high" /></picture>${light('wide', '1920 1000')}${light('tall', '860 900')}</div>`;
}

const HEAD = (p) => {
  const full = p.title === 'Roam Plug' ? 'Roam Plug | Find your way on any road' : `${p.title} | Roam Plug`, at = SITE + p.path, image = `${SITE}/s/share-${p.share ?? 'home'}.jpg`;
  return `<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${esc(full)}</title>
<meta name="description" content="${esc(p.about)}" />
${p.hidden ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${esc(at)}" />
<meta property="og:url" content="${esc(at)}" />`}
<meta property="og:type" content="website" /><meta property="og:site_name" content="Roam Plug" />
<meta property="og:title" content="${esc(p.title === 'Roam Plug' ? 'Find your way on any road' : p.title)}" /><meta property="og:description" content="${esc(p.about)}" />
<meta property="og:image" content="${image}" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta name="twitter:card" content="summary_large_image" />
<meta name="theme-color" content="#070c1a" />
<link rel="icon" href="/icons/icon-192.png" /><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
<script src="/s/first.js"></script>
<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Outfit:wght@700;800&display=swap" />
<link rel="stylesheet" href="/s/site.css" />
<script type="module" src="/s/site.js"></script>${p.head ?? ''}`;
};

/** The whole page: top bar, menu, the page's own part and the footer. */
export function shell(p) {
  const on = (path) => (p.path === path ? ' aria-current="page"' : '');
  const logo = (tag = 'a href="/"') => `<${tag} class="logo"><img src="/icons/icon-192.png" alt="" width="40" height="40" />Roam Plug</${tag.split(' ')[0]}>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
${HEAD(p)}
</head>
<body class="${p.kind ?? 'page'}">
<a class="skip" href="#main">Skip to the page</a>
<header>
  ${logo()}
  <nav aria-label="Main"><a href="/partners"${on('/partners')} style="--c:#34d399">Partners</a><a href="/help"${on('/help')} style="--c:#ff4d5e">Help</a></nav>
  <a class="btn main" href="/get"${on('/get')}>Get the app</a>
  <a class="round" id="open-menu" href="#menu" role="button" aria-label="Menu">${MENU}</a>
</header>
<div id="menu" role="dialog" aria-modal="true" aria-label="Menu">
  <div class="top">${logo('span')}<a class="round" id="close-menu" href="#closed" role="button" aria-label="Close">${CLOSE}</a></div>
  <nav aria-label="Menu"><a href="/"${on('/')} style="--c:#3b82ff">Home</a><a href="/partners"${on('/partners')} style="--c:#34d399">Partners</a><a href="/routes"${on('/routes')} style="--c:#ff9d2e">Routes</a><a href="/help"${on('/help')} style="--c:#ff4d5e">Help</a></nav>
  <a class="btn main" href="/get">Get the app</a>
</div>
${p.before ?? ''}<main id="main" tabindex="-1">
${p.body}
</main>
<footer><div class="col">
  <div class="cols">
    <div>${logo('span')}</div>
    <div><h2>Roam Plug</h2><a href="/">Home</a><a href="/routes">Routes</a><a href="/get">Get the app</a></div>
    <div><h2>Businesses</h2><a href="/partners">Partners</a><a href="${PARTNERS}">Become a partner</a></div>
    <div><h2>Support</h2><a href="/help">Help</a><a href="${PRIVACY}">Privacy</a></div>
  </div>
  <p>© ${new Date().getUTCFullYear()} Roam Plug</p>
</div></footer>
</body>
</html>
`;
}

const partner = (c) => `<a class="btn ${c}" href="${PARTNERS}">Become a partner</a>`;

export const home = () => shell({
  path: '/', title: 'Roam Plug', kind: 'drive', about: 'Buses, taxis, gas stations and help, on foot or driving. Free.',
  head: `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'MobileApplication', name: 'Roam Plug', url: SITE, operatingSystem: 'Android', applicationCategory: 'TravelApplication', installUrl: PLAY, offers: { '@type': 'Offer', price: '0', priceCurrency: 'JMD' } })}</script>`,
  before: '<canvas id="road" aria-hidden="true"></canvas>\n<ol class="line" aria-label="Stops on this page"></ol>\n',
  body: `  <section id="top" data-stop="Start"><div class="say">
    <h1>Find your way on any road</h1><p>Buses, taxis, gas stations and help, on foot or driving. Free.</p>
    <div class="acts">${STORE}${IPHONE('ios')}</div>
  </div></section>
  <section id="go" data-stop="Go"><div class="say">
    <h2>Know the bus, the stop and the fare</h2>
    <div class="ticket"><img src="/icons/places/bus.svg" alt="Bus" /><b class="no">21</b><span>Spanish Town<i></i>Half Way Tree</span><strong>J$100</strong></div>
    <div class="ticket taxi"><img src="/icons/places/taxi.svg" alt="Taxi" /><span>Spanish Town<i></i>Magil Palms</span><strong>J$250</strong></div>
    <div class="acts"><a class="btn" href="/routes">See the routes</a></div>
  </div></section>
  <section id="near" data-stop="Nearby" class="right"><div class="say"><h2>See what's around you</h2><p>Fuel, food, ATMs, pharmacies, restrooms and more.</p></div></section>
  <section id="sos" data-stop="Help"><div class="say"><h2>Help when you need it</h2>
    <dl class="sos"><div><dt>Police</dt><dd data-sos="police">119</dd></div><div><dt>Ambulance</dt><dd data-sos="ambulance">110</dd></div><div><dt>Fire</dt><dd data-sos="fire">110</dd></div></dl><p>Find the nearest help and share where you are.</p></div></section>
  <section id="vehicle" data-stop="Vehicle" class="right"><div class="say"><h2>Your vehicle, looked after</h2>
    <ul class="care"><li><img src="/icons/places/page-facing-up.svg" alt="" />Know when your papers end</li><li><img src="/icons/places/toolbox.svg" alt="" />Know when service is due</li><li><img src="/icons/places/fuel-pump.svg" alt="" />Keep your fuel in one place</li></ul></div></section>
  <section id="shops" data-stop="Partners"><div class="say"><h2>Our partners</h2>
    <ul class="part"><li><img src="/icons/places/nut-and-bolt.svg" alt="" />Auto parts<em class="on">Joining now</em></li><li><img src="/icons/places/wrench.svg" alt="" />Mechanics<em class="on">Joining now</em></li><li><img src="/icons/places/p-button.svg" alt="" />Facilities<em>Coming soon</em></li><li><img src="/icons/places/laptop.svg" alt="" />Online motor vehicle services<em>Coming soon</em></li></ul>
    <div class="acts">${partner('')}</div></div></section>
  <section id="end" data-stop="Get the app"><div class="say"><h2>Take it with you</h2><div class="acts"><a class="btn main" href="/get">Get the app</a></div></div></section>`,
});

const JOIN = [['nut-and-bolt', '#e2e8f0', 'Auto parts', 1], ['wrench', '#ffedd5', 'Mechanics', 1], ['p-button', '#dbeafe', 'Facilities'], ['laptop', '#ede9fe', 'Online motor vehicle services']];
const GETS = [['round-pushpin', '#fee2e2', 'Your shop on the map'], ['nut-and-bolt', '#e2e8f0', 'Your parts in search'], ['wrench', '#ffedd5', 'Orders straight from drivers'], ['receipt', '#ede9fe', 'Prices agreed before you start'], ['bellhop-bell', '#fef3c7', 'Customers ask you to hold a part'], ['bar-chart', '#dcfce7', 'Stock and sales in one place']];
export const partners = () => shell({
  path: '/partners', title: 'Bring your business to Roam Plug', about: 'Be found by people already on the road. Auto parts stores and mechanics are joining now.', share: 'partners',
  body: `<section class="hero">${scene('partners', '#34d399')}<div class="col"><h1>Bring your business to Roam Plug</h1><p>Be found by people already on the road.</p><div class="acts">${partner('main')}</div></div></section>
<section class="col part-page"><h2>Who can join</h2><ul class="join">${JOIN.map(([i, t, n, on]) => `<li${on ? ' class="now"' : ''}>${tile(i, t)}<strong>${n}</strong><em${on ? ' class="on">Joining now' : '>Coming soon'}</em></li>`).join('')}</ul></section>
<section class="band"><div class="col"><h2>What you get</h2><ul class="gets">${GETS.map(([i, t, n]) => `<li>${tile(i, t)}<strong>${n}</strong></li>`).join('')}</ul></div></section>
<section class="col part-page"><h2>Three stops to join</h2><ol class="stops"><li>Create an account</li><li>Add your shop</li><li>Load your stock or set your prices</li></ol><div class="acts">${partner('main')}</div></section>`,
});

/** `code`: the scan code as an SVG. */
export const get = (code) => shell({
  path: '/get', title: 'Get Roam Plug', about: 'Get Roam Plug free on Google Play.', share: 'get',
  body: `<section class="hero tall">${scene('get', '#7fb2ff', 'mid')}<div class="col two"><div><h1>Get Roam Plug</h1>
  <div class="scan" data-for="pc">${code}<strong>Scan with your phone</strong></div>
  <div class="acts">${STORE}</div>${IPHONE('ios and pc')}</div>
  <div class="phone"><img src="/s/app-go.webp" alt="Roam Plug showing routes from Spanish Town with their fares" width="780" height="1560" /></div></div></section>`,
});

const ASKS = [
  ['Is Roam Plug free?', 'Yes.'], ['Do I need an account?', 'Only for your vehicle, alerts and adding places.'], ['Does it book a taxi?', 'No. It shows the route, the stand and the usual fare.'],
  ['Can I order from a mechanic?', 'Yes, where shops have joined. Tap Mechanic, pick what you need, then a shop. You pay the shop.'], ['Is there an iPhone app?', 'Coming soon.'], ['A fare or a place is wrong. What do I do?', "Open it in Roam Plug, tap the three dots, then Something's wrong."], ['How do I delete my account?', 'In Roam Plug, open Me, then Privacy, then Delete my account.'],
];
export const help = () => shell({
  path: '/help', title: 'Help', about: 'Answers about Roam Plug, and how to reach us.', share: 'help',
  body: `<section class="hero low">${scene('help', '#ff4d5e')}<div class="col"><h1>Help</h1></div></section>
<section class="col asks"><div class="panel">${ASKS.map(([q, a], i) => `<details${i ? '' : ' open'}><summary>${q}${DOWN}</summary><p>${a}</p></details>`).join('')}</div>
<div class="panel talk" id="talk" hidden><h2>Talk to us</h2><a class="btn" data-reach="whatsapp" target="_blank" rel="noopener noreferrer" hidden>${CHAT}WhatsApp</a><a class="btn" data-reach="email" hidden>${MAIL}Email</a></div></section>`,
});

/** Where a shared link lands when the app isn't on the phone. */
export const open = (code) => shell({
  path: '/open', title: 'See it in Roam Plug', about: 'Get Roam Plug free on Google Play.', share: 'get', hidden: true,
  body: `<section class="hero tall">${scene('get', '#7fb2ff', 'mid')}<div class="col two"><div><h1>See it in Roam Plug</h1>
  <div class="scan" data-for="pc">${code}<strong>Scan with your phone</strong></div>
  <div class="acts"><a class="btn main" id="open-app" data-for="and" href="${PLAY}">Open Roam Plug</a>${STORE}</div>${IPHONE()}</div>
  <div class="phone"><img src="/s/app-go.webp" alt="" width="780" height="1560" /></div></div></section>`,
});

export const password = () => shell({
  path: '/password', title: 'New password', about: 'Choose a new password for Roam Plug.', hidden: true, head: '\n<meta name="referrer" content="no-referrer" />\n<script type="module" src="/s/password.js"></script>',
  body: `<section class="col small"><h1>New password</h1>
<form class="panel" id="new-password" method="post" action="/password" novalidate hidden><label for="pw">New password</label><div class="field"><input id="pw" name="password" type="password" autocomplete="new-password" required aria-describedby="pw-hint pw-bad" /><button type="button" class="btn" id="pw-show" aria-pressed="false">Show</button></div><p id="pw-hint">At least 8 characters</p><p class="bad" id="pw-bad" role="alert"></p><button class="btn main" type="submit">Save password</button></form>
<div class="panel" id="pw-again" hidden><h2>Open the link in your email again</h2><p>If it has ended, ask for a new one in Roam Plug.</p></div>
<div class="panel" id="pw-done" role="status" tabindex="-1" hidden><h2>Password saved</h2><p>Sign in to Roam Plug with it.</p><a class="btn main" id="open-app" data-page="/signin" data-for="and" href="${PLAY}">Open Roam Plug</a></div>
<noscript><div class="panel"><h2>Turn on JavaScript to choose a password</h2></div></noscript></section>`,
});

export const notFound = () => shell({
  path: '/404', title: "This page isn't on the map", about: 'Go to Home.', hidden: true, kind: 'page lost',
  body: `<section class="hero full">${scene('lost', '#5b9bff', 'mid')}<div class="col"><h1>This page isn't on the map</h1><div class="acts"><a class="btn main" href="/">Go to Home</a></div></div></section>`,
});

export const trouble = () => shell({
  path: '/routes', title: 'Routes', about: 'Bus and taxi routes with their fares.', hidden: true,
  body: `<section class="hero low">${scene('routes', '#ff9d2e')}<div class="col"><h1>Routes</h1></div></section><section class="col part-page"><div class="panel say-it"><h2>Couldn't load the routes</h2><a class="btn main" href="">Try again</a></div></section>`,
});

// ---- the route pages
const of = (r) => (r.bus ? ['bus', '#dbeafe', '#3b82ff'] : ['taxi', '#fef3c7', '#ffc21a']);
const fare = (r) => (r.fare == null ? '' : money(r.fare, r.currency));
const SHOWN = 24;
export const routes = (all) => shell({
  path: '/routes', title: 'Routes', about: 'Bus and taxi routes with their fares, town to town.', share: 'routes',
  body: `<section class="hero low">${scene('routes', '#ff9d2e')}<div class="col"><h1>Routes</h1><form class="find" role="search" hidden><label class="field">${LENS}<input type="search" id="find" placeholder="Where from or where to?" aria-label="Where from or where to?" autocomplete="off" enterkeyhint="search" /></label>
<div class="pills" role="group" aria-label="Show"><button type="button" data-kind="bus" aria-pressed="true">Buses</button><button type="button" data-kind="taxi" aria-pressed="false">Taxis</button></div></form></div></section>
<section class="col part-page"><h2 class="quiet" id="count" role="status"></h2><ul class="cards" id="cards" data-shown="${SHOWN}">${all.map((r) => { const [i, t, c] = of(r); return `<li data-kind="${i}" style="--c:${c}"><a href="/routes/${r.slug}">${tile(i, t)}<span>${r.number ? `<b class="no">${esc(r.number)}</b>` : ''}${esc(r.name)}</span><strong>${fare(r)}</strong></a></li>`; }).join('\n')}</ul>
<div class="mid"><button type="button" class="btn" id="more" hidden>Show more</button></div><div class="panel say-it" id="none" hidden><h2>No route found</h2><button type="button" class="btn" id="clear">Clear</button></div></section>`,
});

/** The route's own shape from its stops' places. Nothing around it is made up: only a plain grid. */
function shape(r) {
  const W = 560, H = 420, pad = 74, pts = (r.line ?? []).filter((p) => p?.length === 2 && p.every(Number.isFinite)); if (pts.length < 2) return '';
  const k = Math.cos(pts[0][0] * Math.PI / 180), xy = pts.map(([la, ln]) => [ln * k, -la]), xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0; if (!w && !h) return '';
  const z = Math.min((W - pad * 2) / (w || 1e-9), (H - pad * 2) / (h || 1e-9)), dx = (W - w * z) / 2, dy = (H - h * z) / 2, at = xy.map(([x, y]) => [Math.round((x - x0) * z + dx), Math.round((y - y0) * z + dy)]);
  const a = at[0], b = at[at.length - 1], loop = r.loop || Math.hypot(a[0] - b[0], a[1] - b[1]) < 24, up = a[1] <= b[1];
  const end = (p, words, above) => { const side = p[0] < W * 0.3 ? 'start' : p[0] > W * 0.7 ? 'end' : 'middle', x = side === 'start' ? Math.max(16, p[0] - 16) : side === 'end' ? Math.min(W - 16, p[0] + 16) : p[0]; return `<circle class="halo" cx="${p[0]}" cy="${p[1]}" r="20"/><circle class="stop" cx="${p[0]}" cy="${p[1]}" r="9"/><text x="${x}" y="${p[1] + (above ? -30 : 44)}" text-anchor="${side}">${esc(words)}</text>`; };
  return `<svg class="shape" viewBox="0 0 ${W} ${H}" role="img" aria-label="The shape of the route from ${esc(r.from)} to ${esc(r.to)}" style="--c:${of(r)[2]}"><defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#1b2a52"/></pattern></defs><rect width="${W}" height="${H}" fill="url(#grid)"/><path class="glow" d="M${at.map((p) => p.join(' ')).join('L')}"/><path class="way" d="M${at.map((p) => p.join(' ')).join('L')}"/>${end(a, r.from, loop || up)}${loop ? '' : end(b, r.to, !up)}</svg>`;
}
export const route = (r) => {
  const [i, tint, c] = of(r), price = fare(r), what = r.bus ? `${r.number} bus` : 'Taxi', drawn = shape(r), card = r.bus && r.card ? 'Fare, with a SmartFare card' : r.bus ? 'Fare' : 'Usual fare';
  return shell({
    path: `/routes/${r.slug}`, title: `${what}: ${r.name}`, about: `${what} from ${r.from} to ${r.to}${price ? `. ${r.bus ? 'Fare' : 'Usual fare'} ${price}` : ''}. See the stops in Roam Plug.`, share: 'routes',
    head: `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Routes', item: `${SITE}/routes` }, { '@type': 'ListItem', position: 2, name: r.name, item: `${SITE}/routes/${r.slug}` }] }).replace(/</g, '\\u003c')}</script>`,
    body: `<section class="col one-route"><a class="btn back" href="/routes">${BACK}Routes</a>
<div class="title">${tile(i, tint)}${r.number ? `<b class="no">${esc(r.number)}</b>` : ''}<h1>${esc(r.name)}</h1></div>
<div class="halves${drawn ? '' : ' alone'}"><div class="slip" style="--c:${r.bus ? '#1456f0' : '#b45309'}"><ol><li>${esc(r.from)}</li><li>${esc(r.loop ? `Back to ${r.from}` : r.to)}</li></ol>${price ? `<div><strong>${price}</strong><span>${card}</span></div>` : ''}</div>${drawn}</div>
<div class="panel next"><img src="/icons/icon-192.png" alt="" width="56" height="56" /><strong>See the stops in Roam Plug</strong><a class="btn main" href="/get">Get the app</a></div></section>`,
  });
};
