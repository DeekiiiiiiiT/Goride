/**
 * The words and layout of every page on roamnexus.app (docs/plans/nexus-website.md).
 * Plain text in, plain HTML out, so every page reads in full with scripts off.
 */
export const SITE = 'https://roamnexus.app';
const FLEET = 'https://roamfleet.co', PLAY = (id) => `https://play.google.com/store/apps/details?id=${id}&referrer=utm_source%3Droamnexus`;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const DOWN = svg('m6 9 6 6 6-6'), MENU = svg('M4 7h16M4 12h16M4 17h16'), NEXT = svg('M5 12h14m-6-6 6 6-6 6');

import { PRIVACY, TERMS, UPDATED } from './legal.mjs';
/** The six products, in the order the knot shows them. `c`: the colour of its strand in the logo. */
export const PRODUCTS = [
  { path: '/fleet', name: 'Roam Fleet', c: '#f3f1ec', line: 'Run your vehicles, drivers, fuel, tolls and pay from one place.', ready: true },
  { path: '/rides', name: 'Roam Rides', c: '#a067ff', line: 'Book a ride and watch it come to you.' },
  { path: '/driver', name: 'Roam Driver', c: '#17c88a', line: 'Your trips, fuel, tolls and pay, all in your phone.', ready: true },
  { path: '/rush', name: 'Roam Rush', c: '#ff5f33', line: 'Order food and goods from shops near you.' },
  { path: '/rush-courier', name: 'Roam Rush Courier', c: '#ffc02e', line: 'Pick up orders, drop them off and get paid.' },
  { path: '/plug', name: 'Roam Plug', c: '#4a82ff', line: 'Find taxi stands, routes, fares, fuel and help near you.', ready: true },
];
const SOON = '<span class="tag">Coming soon</span>';
const list = (at) => `<ul class="products">${PRODUCTS.map((p) => `<li><a href="${p.path}" style="--c:${p.c}"${p.path === at ? ' aria-current="page"' : ''}>${p.name}${p.ready ? '' : '<small>Coming soon</small>'}</a></li>`).join('')}</ul>`;
const picture = (name) => `<picture><source media="(max-aspect-ratio: 105/100)" srcset="/s/${name}-phone.webp"><img src="/s/${name}.webp" alt="" fetchpriority="high"></picture>`;
const three = '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>';

/** `still`: the picture behind the first view. `stops`: the views of the knot this page goes through. */
function shell(p) {
  /** What shows when someone sends the link: made by take-share-pictures.mjs. */
  const share = (p, title) => { const all = { 'og:type': 'website', 'og:site_name': 'Roam Nexus', 'og:title': title.replace(' | Roam Nexus', ''), 'og:description': p.about, 'og:url': SITE + p.path, 'og:image': `${SITE}/s/share/${p.path.slice(1) || 'home'}.jpg`, 'og:image:width': 1200, 'og:image:height': 630, 'og:image:alt': `${p.title ?? 'Roam Nexus'}, with the Roam Nexus knot` }; return `\n${Object.entries(all).map(([k, v]) => `<meta property="${k}" content="${esc(String(v))}">`).join('')}<meta name="twitter:card" content="summary_large_image">\n`; };
  const on = (path) => (p.path === path ? ' aria-current="page"' : ''), title = p.path === '/' ? 'Roam Nexus | Where everything that moves meets' : `${p.title} | Roam Nexus`;
  const links = `<a href="/business"${on('/business')}>For business</a><a href="/help"${on('/help')}>Help</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0d1016">
<title>${esc(title)}</title>
<meta name="description" content="${esc(p.about)}">${p.hidden ? '\n<meta name="robots" content="noindex">' : `\n<link rel="canonical" href="${SITE}${p.path}">`}
<link rel="icon" href="/s/icon.svg" type="image/svg+xml"><link rel="icon" href="/s/icon-48.png" sizes="48x48" type="image/png"><link rel="apple-touch-icon" href="/s/icon-180.png">${p.hidden ? '' : share(p, title)}<link rel="preload" href="/s/fonts/space-grotesk.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/s/nexus.css">
${three}<script type="module" src="/s/${p.path === '/' ? 'home' : 'page'}.js"></script>
</head>
<body class="${p.kind}"${p.stops ? ` data-stops="${p.stops.join(' ')}" data-only="${p.only.join(' ')}" data-models="${p.models.join(' ')}"` : ''}>
<a class="skip" href="#main">Skip to the page</a>
${p.still ? `<div id="stage" aria-hidden="true">${picture(p.still)}<canvas></canvas></div>\n` : ''}<header>
  <a class="name" href="/"${on('/')}><img src="/s/icon.svg" alt="" width="30" height="30">Roam Nexus</a>
  <nav aria-label="Main"><details class="drop"><summary>Products${DOWN}</summary>${list(p.path)}</details>${links}</nav>
  <a class="btn main" href="/apps"${on('/apps')}>Find your app</a>
  <details class="drop menu"><summary aria-label="Menu">${MENU}</summary><nav aria-label="Menu">${list(p.path)}<div>${links}<a href="/about"${on('/about')}>About</a></div></nav></details>
</header>
<main id="main" tabindex="-1">
${p.body}
</main>
<footer><div class="col">
  <div><h2>Products</h2>${PRODUCTS.map((x) => `<a href="${x.path}">${x.name}</a>`).join('')}</div>
  <div><h2>Business</h2><a href="/business">For business</a><a href="https://partners.roamplug.app">Become a partner</a></div>
  <div><h2>Roam Nexus</h2><a href="/about">About</a><a href="/help">Help</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
  <p>© ${new Date().getUTCFullYear()} Roam Nexus</p>
</div></footer>
</body>
</html>
`;
}

export const home = () => shell({
  path: '/', kind: 'home', still: 'still', about: 'Rides, deliveries, vehicles and places, tied into one. The home of Roam Fleet, Roam Driver, Roam Plug and more.',
  body: `  <section><div><h1>Where everything that moves meets.</h1><p>Rides, deliveries, vehicles and places, tied into one.</p><div class="acts"><a class="btn main" href="/apps">Find your app</a><button type="button" class="btn" data-go="1">See what we make</button></div></div></section>
${PRODUCTS.map((p) => `  <section><div><h2>${p.name}</h2><p>${p.line}</p>${p.ready ? '' : SOON}<a class="btn" href="${p.path}">See ${p.name}${NEXT}</a></div></section>`).join('\n')}
  <section><div><h2>Pull one strand and you find another.</h2><p>What a driver logs in Roam Driver lands in Roam Fleet.</p></div></section>
  <section><div><h2>Roam Nexus</h2><p>Six products. One knot.</p><a class="btn main" href="/apps">Find your app</a></div></section>`,
});

/** The four things a product does. Each picture is the real app with made-up data (take-app-pictures.mjs). */
const things = (rows) => rows.map(([name, title, line, alt]) => `  <article class="thing"><div><h2>${title}</h2><p>${line}</p></div><figure><picture><source media="(max-width: 599px)" srcset="/s/app/${name}-phone.webp" width="393" height="480"><img src="/s/app/${name}.webp" alt="${esc(alt)}" width="1440" height="900" loading="lazy"></picture></figure></article>`).join('\n');

export const fleet = () => shell({
  path: '/fleet', kind: 'product', title: 'Roam Fleet', still: 'still-fleet', stops: [1, 7], only: [0, 2], models: ['van', 'truck', 'car'],
  about: 'Run your vehicles, drivers, fuel, tolls and pay from one place.',
  body: `<section class="first"><div><h1>Roam Fleet</h1><p>${PRODUCTS[0].line}</p><div class="acts"><a class="btn main" href="${FLEET}/signup">Open an account</a><a class="btn" href="${FLEET}">Sign in</a></div></div></section>
<section class="solid" id="road-page"><svg id="road" aria-hidden="true"></svg><img id="rider" src="/s/van-top.webp" alt="" width="90" height="190" hidden>
${things([
    ['fleet-vehicles', 'Know every vehicle', 'Who has it, how it runs and what is due.', 'Roam Fleet showing a list of vehicles and who drives each one'],
    ['fleet-fuel', 'Fuel, checked', 'Drivers snap the pump. Fleet flags what looks wrong.', 'Roam Fleet flagging a fill with more litres than the tank holds'],
    ['fleet-pay', 'Pay drivers the right amount', 'Cash, fuel and tolls are worked out for you.', 'Roam Fleet showing each driver and what is owed'],
    ['fleet-money', 'See what you really make', 'Money in, money out and what is left.', 'Roam Fleet showing the money made and spent in a month'],
  ])}
  <article class="next"><h2>More ways to move are coming</h2><ul>${['Delivery', 'Taxi', 'Rental', 'Trucking', 'Shipping'].map((n) => `<li>${n}</li>`).join('')}</ul>${SOON}</article>
</section>
<section class="tied"><div><h2>Tied to Roam Driver</h2><p>What your drivers log on the road lands here.</p><a class="btn" href="/driver">See Roam Driver${NEXT}</a></div></section>
<section class="solid end"><div><h2>Put your vehicles on Roam</h2><div class="acts"><a class="btn main" href="${FLEET}/signup">Open an account</a><a class="btn" href="${PLAY('co.roamenterprise.fleet')}">Get the Android app</a></div></div></section>`,
});

/** Roam Driver and Roam Plug are phone apps, so their pictures are phones. */
const phones = (rows) => rows.map(([name, title, line, alt]) => `  <article class="thing"><div><h2>${title}</h2><p>${line}</p></div><figure><img src="/s/app/${name}.webp" alt="${esc(alt)}" width="786" height="1560" loading="lazy"></figure></article>`).join('\n');
/** The road that joins the pictures. `rider`: what goes along it, seen from above (take-pictures.mjs). */
const way = (rider, w, h, inside) => `<section class="solid" id="road-page"><svg id="road" aria-hidden="true"></svg><img id="rider" src="/s/${rider}.webp" alt="" width="${w}" height="${h}" hidden>
${inside}
</section>`;
/** Get the app: a button on a phone, and a code to scan beside it on a computer. */
const get = (title, app, id, more = '') => `<section class="solid end"><div><h2>${title}</h2><div class="acts"><a class="btn main" href="${PLAY(id)}">Get the Android app</a>${more}</div><p class="note">iPhone app coming soon</p></div><figure class="scan"><img src="/s/scan-${app}.svg" alt="Code to scan: opens the app's page on Google Play" width="180" height="180"><figcaption>Scan with your phone</figcaption></figure></section>`;

export const driver = () => shell({
  path: '/driver', kind: 'product phones driver', title: 'Roam Driver', still: 'still-driver', stops: [3, 7], only: [0, 2], models: ['van', 'truck', 'car'],
  about: PRODUCTS[2].line,
  body: `<section class="first"><div><h1>Roam Driver</h1><p>${PRODUCTS[2].line}</p><div class="acts"><a class="btn main" href="${PLAY('co.roamenterprise.driver')}">Get the Android app</a></div></div></section>
${way('arrow-top', 90, 120, `${phones([
    ['driver-trip', 'Start a trip in one tap', 'Your time and route are saved while you drive.', 'Roam Driver recording a trip, with the time and the route on a map'],
    ['driver-fuel', 'Snap the pump. Done.', 'The app reads the photo, so there are no numbers to type.', 'Roam Driver showing the fuel and tolls saved this week'],
    ['driver-weeks', 'Know what you made', 'Every week: what you earned, what came off and what is yours.', 'Roam Driver showing what was earned each week'],
  ])}
  <article class="next"><h2>Works with your company</h2><p>Your company uses Roam Fleet and invites you. You accept in the app.</p></article>`)}
<section class="tied"><div><h2>Tied to Roam Fleet</h2><p>What you log on the road goes straight to your company.</p><a class="btn" href="/fleet">See Roam Fleet${NEXT}</a></div></section>
${get('Put your day in your phone', 'driver', 'co.roamenterprise.driver')}`,
});

export const plug = () => shell({
  path: '/plug', kind: 'product phones plug', title: 'Roam Plug', still: 'still-plug', stops: [6, 0], only: [5], models: ['car', 'bus'],
  about: PRODUCTS[5].line,
  body: `<section class="first"><div><h1>Roam Plug</h1><p>${PRODUCTS[5].line}</p><div class="acts"><a class="btn main" href="${PLAY('co.roam.plug')}">Get the Android app</a><a class="btn" href="https://roamplug.app">Visit roamplug.app</a></div></div></section>
${way('taxi-top', 90, 190, `${phones([
    ['plug-route', 'Know the fare before you go', 'See where the taxi leaves from and the usual fare.', 'Roam Plug showing a taxi route, its usual fare and where the stand is'],
    ['plug-near', 'Find what is near you', 'Food, ATMs, pharmacies, gas and more, on foot or driving.', 'Roam Plug showing places near you on a map'],
    ['plug-help', 'Get help fast', 'Emergency numbers, and the nearest tyre shop or mechanic.', 'Roam Plug showing emergency numbers and help near you'],
    ['plug-vehicle', 'Look after your vehicle', 'See when your papers end and when service is due.', 'Roam Plug showing a vehicle, its next service and its fuel'],
  ])}
  <article class="next"><h2>Growing town by town</h2><p>Some areas have more stands and fares than others. New ones are added as they are checked.</p></article>`)}
<section class="tied"><div><h2>One of six</h2><p>Roam Plug is one strand of Roam Nexus.</p><a class="btn" href="/apps">Find your app${NEXT}</a></div></section>
${get('Find your way', 'plug', 'co.roam.plug', '<a class="btn" href="https://roamplug.app">Visit roamplug.app</a>')}`,
});

/** A product that isn't open yet: what it will do, in three lines on its own road. No date, no store button, no form. */
const coming = (p, { road, stops, only, models, says, tied, to }) => shell({
  path: p.path, kind: `product soon ${road}`, title: p.name, still: `still-${road}`, stops, only, models, about: `${p.line} Coming soon.`,
  body: `<section class="first"><div><h1>${p.name}</h1><p>${p.line}</p>${SOON}</div></section>
${way(`${road}-top`, 90, 190, says.map(([title, line]) => `  <article class="thing"><div><h2>${title}</h2><p>${line}</p></div><i class="bend"></i></article>`).join('\n'))}
<section class="tied"><div><h2>${tied[0]}</h2><p>${tied[1]}</p><a class="btn" href="${to.path}">See ${to.name}${NEXT}</a></div></section>`,
});
export const rides = () => coming(PRODUCTS[1], { road: 'rides', stops: [2, 3], only: [1, 2], models: ['car'], to: PRODUCTS[2], tied: ['Tied to Roam Driver', 'You book here. A driver picks you up.'],
  says: [['Say where to', 'Pick where you are and where you are going.'], ['See the fare', 'Know what the ride should cost.'], ['Watch it come', 'Follow your driver on the map.']] });
export const rush = () => coming(PRODUCTS[3], { road: 'rush', stops: [4, 5], only: [3, 4], models: ['foodbag', 'groceries', 'scooter'], to: PRODUCTS[4], tied: ['Tied to Roam Rush Courier', 'You order here. A courier brings it.'],
  says: [['Pick a shop', 'Food, groceries and more from shops near you.'], ['Fill your cart', 'Order and pay in one place.'], ['Follow it home', 'See your courier on the map.']] });
export const courier = () => coming(PRODUCTS[4], { road: 'courier', stops: [5, 4], only: [3, 4], models: ['foodbag', 'groceries', 'scooter'], to: PRODUCTS[3], tied: ['Tied to Roam Rush', 'People order there. You deliver it here.'],
  says: [['Take the orders you want', 'Say yes or no to each one.'], ['Know the way', 'Directions to the shop, then to the door.'], ['See what you made', 'Every delivery adds up in the app.']] });

/** Find your app: what a person wants to do, in their words. The ones they can use today come first. */
const WANTS = [['Run vehicles', 0], ['Drive for work', 2], ['Get around', 5], ['Get a ride', 1], ['Order food and goods', 3], ['Deliver orders', 4]];
export const apps = () => shell({
  path: '/apps', kind: 'product choose', title: 'Find your app', about: 'Say what you want to do and get the right Roam app.',
  body: `<section><h1>What do you want to do?</h1><ul>${WANTS.map(([want, i]) => { const p = PRODUCTS[i]; return `<li><a href="${p.path}"><img src="/s/pick${p.path.replace('/', '-')}.webp" alt="" width="720" height="480"><span><b>${want}</b><small>${p.name}${p.ready ? '' : '<i> · </i><em>Coming soon</em>'}</small></span></a></li>`; }).join('')}</ul></section>`,
});

/** Full views, one after the other, each on its own view of the knot. */
const walk = (rows) => rows.map(([title, line, more], i) => `<section class="${i ? 'tied' : 'first'}"><div>${i ? `<h2>${title}</h2>` : `<h1>${title}</h1>`}<p>${line}</p>${more ?? ''}</div></section>`).join('\n');

export const business = () => shell({
  path: '/business', kind: 'product walk', title: 'For business', still: 'still', stops: [0, 1, 6, 4], only: [0, 3, 5], models: ['van', 'truck', 'car', 'bus', 'foodbag', 'groceries'], about: 'Run vehicles, sell parts or sell food? Put your business on Roam.',
  body: walk([
    ['Put your business on Roam', 'Pick what you do.', '<div class="acts pick"><a class="btn" href="#vehicles">I run vehicles</a><a class="btn" href="#parts">I sell auto parts</a><a class="btn" href="#food">I sell food or goods</a></div>'],
    ['You run vehicles', 'Know every vehicle, check the fuel and pay drivers the right amount with Roam Fleet.', `<div class="acts"><a class="btn main" href="${FLEET}/signup">Open an account</a><a class="btn" href="/fleet">See Roam Fleet${NEXT}</a></div>`],
    ['You sell auto parts', 'List your stock and let drivers near you find it in Roam Plug.', '<div class="acts"><a class="btn main" href="https://partners.roamplug.app">Become a partner</a></div>'],
    ['You sell food or goods', 'Take orders from people near you with Roam Rush Partner.', `${SOON}<a class="btn" href="/rush">See Roam Rush${NEXT}</a>`],
  ]).replace('<section class="tied">', '<section class="tied" id="vehicles">').replace('<section class="tied">', '<section class="tied" id="parts">').replace('<section class="tied">', '<section class="tied" id="food">'),
});

export const about = () => shell({
  path: '/about', kind: 'product walk', title: 'About', still: 'still', stops: [0, 1, 7, 8], only: [0, 2], models: ['van', 'truck', 'car'], about: 'Nexus means a place where things are tied together. That is what Roam Nexus makes.',
  body: walk([
    ['Nexus means tied together', 'It is the point where separate things meet and connect.'],
    ['We make apps for things that move', 'For companies with vehicles, for the people who drive, and for anyone getting from here to there.'],
    ['Each one makes another better', 'A driver logs the day in Roam Driver. The company sees it in Roam Fleet. Nobody types it twice.'],
    ['Made in Jamaica', 'Six products. One knot.', '<a class="btn main" href="/apps">Find your app</a>'],
  ]),
});

/** Help: each answer says what the app really does (checked in the code, 30 Dec 2026). */
const IPHONE = ['Is there an iPhone app?', 'Not yet. It is coming soon.'];
const ASKED = [
  [0, 'fleet', [
    ['How do I open an account?', `Go to <a href="${FLEET}/signup">roamfleet.co/signup</a> and follow the steps.`],
    ['How do I add a vehicle?', 'On the Dashboard, press <b>Add vehicle</b>.'],
    ['How do I add a driver?', 'On the Dashboard, press <b>Add driver</b>. If the driver already uses Roam Driver, invite them and they accept in the app.'],
    ['How do I let my staff in?', 'Open <b>User Management</b> and press <b>Invite staff</b>.'],
    ['I forgot my password', 'On the sign-in page, press <b>Forgot password</b> and type your email. We send you a link to choose a new one.'],
    ['How do I delete my account?', 'Open your account menu and press <b>Delete my account</b>. If you own the company, you are shown what to do with it first.'],
    IPHONE,
  ]],
  [2, 'driver', [
    ['How do I join my company?', 'Ask your company to invite you from Roam Fleet. The invite shows up in the app, and you press <b>Accept invite</b>.'],
    ['How do I start a trip?', 'On Home, press <b>Start Trip</b>. You only see it when you are with a company that has it turned on.'],
    ['How do I log fuel?', 'Open <b>Expenses</b> and take a photo of your odometer and the pump. The app reads the numbers for you.'],
    ['What if I have no signal?', 'Your fuel photos are saved on your phone and sent when the signal comes back.'],
    ['I forgot my password', 'On the sign-in screen, press <b>Forgot password?</b> and type your email. We send you a link to choose a new one.'],
    ['How do I delete my account?', 'Open <b>Settings</b> and press <b>Delete my account</b>. You need signal to do it.'],
    IPHONE,
  ]],
];
export const help = () => shell({
  path: '/help', kind: 'product help', title: 'Help', about: 'Answers for Roam Fleet, Roam Driver and Roam Plug.',
  body: `<section><h1>Help</h1><p>Which app is it about?</p>
${ASKED.map(([i, id, list]) => `<details class="app" id="${id}"><summary><img src="/s/pick-${id}.webp" alt="" width="720" height="480"><span>${PRODUCTS[i].name}</span>${DOWN}</summary><div>${list.map(([q, a]) => `<details class="ask"><summary>${q}${DOWN}</summary><p>${a}</p></details>`).join('')}</div></details>`).join('\n')}
<a class="app" href="https://roamplug.app/help"><img src="/s/pick-plug.webp" alt="" width="720" height="480"><span>Roam Plug<small>Opens roamplug.app</small></span>${NEXT}</a></section>`,
});

/** Privacy and Terms: a light page to read, with every section one tap away. */
const reading = (path, title, about, rows) => shell({
  path, kind: 'product read', title, about,
  body: `<div class="sheet"><h1>${title}</h1><p class="date">Updated ${UPDATED}</p>
<details class="toc" open><summary>On this page${DOWN}</summary><nav aria-label="On this page"><ol>${rows.map(([id, h]) => `<li><a href="#${id}">${h}</a></li>`).join('')}</ol></nav></details>
<div class="words">${rows.map(([id, h, ps], i) => `<section id="${id}"><h2>${i + 1}. ${h}</h2>${ps.map((p) => `<p>${p}</p>`).join('')}</section>`).join('\n')}</div></div>`,
});
export const privacy = () => reading('/privacy', 'Privacy', 'What each Roam app collects, why, who sees it and how to delete it.', PRIVACY);
export const terms = () => reading('/terms', 'Terms', 'The rules for using the Roam apps, in plain words.', TERMS);

export const notFound = () => shell({ path: '/404', kind: 'product lost', title: 'Page not found', still: 'still', hidden: true, about: 'Go to Home.', body: '<section class="first"><div><h1>This strand doesn\'t lead anywhere</h1><div class="acts"><a class="btn main" href="/">Go to Home</a></div></div></section>' });
/** Only on this computer, while the rest is being built. */

export const PAGES = { '/': home, '/fleet': fleet, '/driver': driver, '/plug': plug, '/rides': rides, '/rush': rush, '/rush-courier': courier, '/apps': apps, '/business': business, '/about': about, '/help': help, '/privacy': privacy, '/terms': terms };
