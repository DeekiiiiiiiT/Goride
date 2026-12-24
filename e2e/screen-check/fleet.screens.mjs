// Roam Fleet's screens for the factory screen checker (phone frame rules 24-29). Test copy only.
//   $env:TESTCOPY_SLOT = "a"
//   node C:/Users/deeki/.dsh/factory/tools/check-screens.mjs --config e2e/screen-check/fleet.screens.mjs --themes light --sizes phone,small
// Fleet is light only, so always pass --themes light. Most ways to a screen come from the side-by-side checks (fleetShots.mjs).
// FLEET_MADE=1 also makes a test policy and two test toll tags on your own slot first, and removes them at the end
// (needed for the Money schedule and Tolls tag pop-ups).
import { createRequire } from 'node:module';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeTestData, shotsOf } from './fleetShots.mjs';

const slot = process.env.TESTCOPY_SLOT || 'a';
const baseURL = `http://127.0.0.1:${{ a: 5181, b: 5191, c: 5201 }[slot]}`;
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const logins = () => JSON.parse(readFileSync(`${process.env.USERPROFILE}/.roam-testcopy/logins${slot === 'a' ? '' : `-${slot}`}.json`, 'utf8')).accounts;
const EMAIL = { fleetOwner: 'testfleet-owner@local.test', fleetManager: 'testfleet-manager@local.test' };
const json = (r, body, status = 200) => r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) });

const DIALOG = '[role="dialog"]:visible, [role="alertdialog"]:visible';
const settle = async (p) => {
  await p.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await p.getByText(/^Loading/).filter({ visible: true }).first().waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
  await p.waitForTimeout(900);
};
// The orange TEST COPY bar pushes the page down 32px. Customers never see it, so it must not count.
const hideTestBar = (p) => p.evaluate(() => {
  for (const e of document.querySelectorAll('[role="status"]'))
    if (e.textContent.startsWith('TEST COPY')) { e.style.display = 'none'; document.documentElement.style.setProperty('--test-bar', '0px'); if (e.nextElementSibling?.ariaHidden === 'true') e.nextElementSibling.style.display = 'none'; }
  scrollTo(0, 0);
});
const open = async (p, path) => { await p.goto(path); await settle(p); await hideTestBar(p); };
const tap = async (p, name, role = 'button') => {
  const b = p.getByRole(role, { name }).filter({ visible: true }).first();
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await p.waitForTimeout(1000);
};

// The same picture twice means the way in did not lead anywhere (the fake data lacks what it needs).
const seen = new Map();
const note = (o) => process.env.SCREEN_NOTES && appendFileSync(process.env.SCREEN_NOTES, `${JSON.stringify(o)}\n`);
const measure = async (p, t, id, o = {}) => {
  await hideTestBar(p);
  await p.waitForTimeout(150);
  const words = (await p.evaluate(() => document.body.innerText)).replace(/\d+/g, '#');
  if (/Component Integrity Failure/i.test(words)) throw new Error('the page crashed');
  const key = `${t.size}|${words}`;
  if (seen.has(key)) return note({ size: t.size, id, sameAs: seen.get(key) });
  seen.set(key, id);
  note({ size: t.size, id, ...(await p.evaluate(shape)) });
  return (await p.locator(DIALOG).count()) ? t.sheet(id) : t.check(id, o);
};
// How long the page is and how many sections it stacks: rule 25 (one job per screen) is judged from this and the picture.
function shape() {
  const l = [...document.querySelectorAll('[data-frame="scroll"]')].pop();
  const shown = (e) => e.getBoundingClientRect().height > 1;
  const d = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter(shown).pop();
  return {
    screens: l ? +(l.scrollHeight / l.clientHeight).toFixed(1) : null,
    sections: l ? [...l.querySelectorAll('h2, h3')].filter(shown).map((e) => e.innerText.trim().slice(0, 40)).slice(0, 12) : [],
    popUpHigh: d ? +(d.getBoundingClientRect().height / innerHeight).toFixed(2) : undefined,
    broken: /Something went wrong/i.test(document.body.innerText) || undefined,
  };
}

const at = (id, path, o = {}, ...steps) => ({
  id,
  path: '/robots.txt',
  ready: async () => {},
  ...o,
  run: async (p, t) => {
    await open(p, path);
    for (const s of steps) await s(p, t);
    await measure(p, t, id, o);
  },
});
const btn = (name) => (p) => tap(p, name);
const tabTo = (name) => async (p) => { await tap(p, name, 'tab'); await settle(p); };

const SECTIONS = ['vehicles', 'fuel', 'maintenance', 'inventory', 'settings', 'tolls', 'money', 'settlements', 'weekrecon', 'bf'];
const NEEDS_DATA = /^(tolls-(detail|edit|assign)|money-(edit-policy|schedule|add-version|rename-version|assign$|edit-period))/;
// No car on the test copy has a service schedule, so these three pop-ups get one from here.
const DUE = [
  { category_name: 'Engine oil and filter', category_code: 'engine_oil', category_id: 'c1', due_status: 'overdue', km_overdue: 1200, next_due_km: 86000, current_odometer: 87200, source_type: 'maker_manual', interval_sentence: '10,000 km or 6 months' },
  { category_name: 'Brake fluid', category_code: 'brake_fluid', category_id: 'c2', due_status: 'history_unknown', source_type: 'maker_manual', interval_sentence: '40,000 km or 24 months' },
];
const withDue = async (p) => {
  await p.route(/\/maintenance-due\//, (r) => json(r, { items: DUE }));
  await p.route(/\/maintenance\/vehicles\/[^/]+\/history/, (r) => json(r, { vehicle: { id: 'tc_car_09', licensePlate: '4109TC', make: 'Mazda', model: 'Demio', year: 2017, odometer: null, odometerDate: null }, parts: ['Brake fluid', 'Coolant', 'Air filter', 'Spark plugs', 'Drive belt'].map((n, i) => ({ schedule_id: `s${i}`, category_id: `c${i}`, category_name: n, position: null, last_km: null, last_date: null, last_source: null, from_service_vendor: null, check_next_service: false, history_unknown: true })), unknownCount: 5 }));
};
const borrowed = [];
for (const s of SECTIONS)
  for (const shot of await shotsOf(s)) {
    const id = `${s}-${shot.key.replace(/_phone(?=_|$)/, '').replace(/_loaded$/, '')}`;
    if (NEEDS_DATA.test(id) && !process.env.FLEET_MADE) continue;
    borrowed.push({ id, path: '/robots.txt', ready: async () => {}, run: async (p, t) => { if (/^maintenance-(why|custom|fill-history)$/.test(id)) await withDue(p); await shot.go(p); await measure(p, t, id, id === 'vehicles-no-match' ? { search: true } : {}); } });
  }

if (process.env.FLEET_MADE) {
  const { chromium } = createRequire(`${REPO}package.json`)('@playwright/test');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL });
  await signIn(await ctx.newPage(), 'fleetOwner');
  const use = { baseURL, viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, storageState: await ctx.storageState() };
  await ctx.close();
  // An open browser keeps node running, and then the clean-up never starts: close it, and open a new one to clean up.
  let now = browser;
  const undo = await makeTestData({ newContext: (o) => now.newContext(o) }, use, ['tolls', 'money']);
  await browser.close();
  process.once('beforeExit', async () => {
    now = await chromium.launch();
    await undo().catch((e) => console.error(`Clean-up of the test policy / tags failed: ${e.message.split('\n')[0]}`));
    await now.close();
  });
}

async function signIn(p, account) {
  await p.goto('/login');
  await p.locator('#email').fill(EMAIL[account], { timeout: 30_000 });
  await p.locator('#password').fill(logins()[account].password);
  await p.getByRole('button', { name: 'Sign in' }).click();
  await p.locator('#password').waitFor({ state: 'detached', timeout: 45_000 });
  await p.waitForTimeout(2500);
}

const ANDRE = '/drivers/a7e50001-0000-4000-8000-000000000003';
/** Open the full menu from More in the bottom bar, then a group, then a page. */
const viaMenu = (group, page) => async (p) => {
  await tap(p, /^More$/);
  if (group && (await p.getByRole('button', { name: group, exact: true }).getAttribute('aria-expanded')) !== 'true') await tap(p, group);
  if (page) { await tap(p, page); await settle(p); }
};

// Every main page, for its loading, empty, failed and no-signal versions.
const PAGES = {
  dashboard: '/', drivers: '/drivers', driver: ANDRE, 'driver-wallet': `${ANDRE}/wallet`, 'driver-money': `${ANDRE}/financial`, vehicles: '/vehicles',
  maintenance: '/maintenance', 'maintenance-cars': '/maintenance?tab=by-vehicle', 'work-orders': '/maintenance?tab=work-orders',
  inventory: '/vehicle-operations/inventory', 'inventory-stock': '/vehicle-operations/inventory?tab=stock',
  'fuel-queue': '/fuel-reimbursements', 'fuel-cards': '/fuel-cards', 'fuel-logs': '/fuel-logs', 'fuel-integrity': '/fuel-integrity', 'fuel-config': '/fuel-configuration',
  tags: '/toll-management/tag-inventory', tolls: '/toll-management/tolls', earnings: '/earnings', 'earnings-policy': '/earnings-policy', wallet: '/wallet', owed: '/owed-to-drivers',
  'bf-overview': '/business-finance', statements: '/statements', 'expense-hub': '/expense-hub', 'bank-cards': '/bank-cards', indrive: '/indrive-wallet', ledgers: '/ledgers',
  'week-recon': '/week-reconciliation', settlements: '/driver-settlements', 'driver-analytics': '/driver-analytics', 'trip-analytics': '/trip-analytics', 'fuel-analytics': ['Analytics', 'Fuel Analytics'], 'vehicle-analytics': ['Analytics', 'Vehicle Analytics'], reports: '/reports',
  team: '/team', 'data-center': '/imports',
};
const API = /\/(functions|rest)\/v1\//;
const emptied = (v) => (Array.isArray(v) ? [] : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, emptied(x)])) : v);
const STATES = {
  loading: (p) => p.route(API, () => {}),
  failed: (p) => p.route(API, (r) => json(r, { error: 'screen check' }, 503)),
  empty: (p) => p.route(API, async (r) => {
    if (!['GET', 'POST'].includes(r.request().method()) || (r.request().method() === 'POST' && !/\/rpc\//.test(r.request().url()))) return r.fallback();
    const res = await r.fetch().catch(() => null);
    const body = await res?.json().catch(() => undefined);
    return body === undefined ? r.fallback() : json(r, emptied(body), res.status());
  }),
  offline: async (p, t) => { t.net.down = true; await p.context().setOffline(false); await p.evaluate(() => { Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); window.dispatchEvent(new Event('offline')); }); },
};
/** Load a light page first so the app is signed in, turn the state on, then move to the page inside the app. */
const inState = (state, name, path) => ({
  id: `${state}-${name}`, path: '/robots.txt', ready: async () => {}, sizes: ['phone'],
  run: async (p, t) => {
    await open(p, path === '/settings' ? '/' : '/settings');
    await STATES[state](p, t);
    // Two analytics pages have no address of their own: go through the menu.
    if (Array.isArray(path)) { await tap(p, /^More$/); await tap(p, path[0]); await tap(p, path[1]); }
    else await p.evaluate((to) => { history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, path);
    await p.waitForTimeout(state === 'loading' ? 1200 : 5000);
    await measure(p, t, `${state}-${name}`, { savedOk: state === 'offline' });
  },
});
const announce = (c) => c.route(/platform-status/, (r) => json(r, { announcement: { message: 'Portmore toll road closed until 6 PM today.', type: 'warning', dismissible: true } }));
const signedOut = { account: null };

export default {
  baseURL,
  appName: 'Roam Fleet',
  project: process.env.APP_REPO || REPO,
  account: 'fleetOwner',
  timeout: 15_000,
  useSizes: ['phone', 'small'],
  frameOnBigScreens: false,
  // Reads that travel as POST, plus the app's own sign-in. Every other save is blocked.
  readPosts: /\/rpc\/|\/fleet-login$|\/trips\/(search|stats|analytics)$|\/fleet-tag\/me$/,
  context: { timezoneId: 'America/Jamaica', serviceWorkers: 'block' },
  signIn,
  ready: (p) => settle(p),
  screens: [
    ...borrowed,
    // Frame: menu, alerts, account
    at('menu', '/', {}, viaMenu()),
    ...['Fuel Management', 'Toll Management', 'Money', 'Vehicle Operations', 'Analytics', 'Business Finance'].map((g) => at(`menu-${g.toLowerCase().replace(' ', '-')}`, '/', {}, viaMenu(g))),
    at('bell', '/', {}, btn(/^Alerts/)),
    at('bell-announcement', '/', { routes: announce }, btn(/^Alerts/)),
    at('driver-work', '/drivers', {}, btn(/^Alerts/), btn('Review')),
    {
      id: 'alerts-move-dashboard', path: '/settings', ready: settle,
      run: async (p, t) => {
        await open(p, '/fuel-cards');
        await t.alerts('no-signal-moves-the-page', () => STATES.offline(p, t));
        await t.check('no-signal-loaded-page');
      },
    },
    at('announcement', '/', { routes: announce }),
    // Dashboard
    at('dashboard', '/'),
    ...Object.entries({ filters: 'Open filters', more: 'More actions', 'change-car': 'Change car for Andre Campbell', 'driver-menu': 'More for Andre Campbell' }).map(([k, n]) => at(`dashboard-${k}`, '/', {}, btn(n))),
    ...['Log cash', 'Add vehicle'].map((n) => at(`dashboard-${n.toLowerCase().replace(' ', '-')}`, '/', {}, btn('More actions'), btn(n))),
    at('dashboard-assign-car', '/', {}, btn('Change car for Andre Campbell'), btn('Assign another vehicle')),
    // Drivers
    at('drivers', '/drivers'),
    ...Object.entries({ add: 'Add driver', more: 'More drivers actions', filters: 'Filters', 'driver-menu': 'More actions for Andre Campbell' }).map(([k, n]) => at(`drivers-${k}`, '/drivers', {}, btn(n))),
    ...['Invite driver', 'Pending invites', 'Select drivers'].map((n) => at(`drivers-${n.toLowerCase().replace(' ', '-')}`, '/drivers', {}, btn('More drivers actions'), btn(n))),
    at('drivers-assign-car', '/drivers', {}, btn('More actions for Andre Campbell'), btn('Change car for Andre Campbell')),
    ...['Add note', 'Remove from fleet'].map((n) => at(`drivers-${n.toLowerCase().replaceAll(' ', '-')}`, '/drivers', {}, btn('More actions for Andre Campbell'), btn(n))),
    ...['overview', 'financial', 'activity', 'quality', 'wallet', 'profile'].map((n) => at(`driver-${n}`, n === 'overview' ? ANDRE : `${ANDRE}/${n}`)),
    ...['Expenses', 'Settlement', 'Payout', 'Reconciliation'].map((n) => at(`driver-financial-${n.toLowerCase()}`, `${ANDRE}/financial`, {}, tabTo(n))),
    at('driver-menu', ANDRE, {}, btn(/^More actions for Andre/)),
    at('driver-week-picker', ANDRE, {}, btn(/^Settlement week/)),
    at('driver-filters', ANDRE, {}, btn('Platform and time filters')),
    at('driver-earnings-breakdown', ANDRE, {}, btn('Open breakdown')),
    at('driver-wallet-week', `${ANDRE}/wallet`, {}, btn(/^Open cash detail for week/)),
    at('driver-log-cash', `${ANDRE}/wallet`, {}, btn('Log cash')),
    at('driver-write-off', `${ANDRE}/wallet`, {}, btn(/^Open cash detail for week/), btn('Write off cash')),
    at('driver-pay', `${ANDRE}/wallet`, {}, btn('Pay driver')),
    at('driver-payments-log', `${ANDRE}/wallet`, {}, btn('Payments log')),
    at('driver-licence', `${ANDRE}/profile`, {}, btn('Update licence')),
    at('driver-personal', `${ANDRE}/profile`, {}, tabTo('Personal information')),
    at('vehicles-car-tab', '/vehicles', {}, btn(/^View details|Toyota Roomy/), tabTo('Car')),
    // Analytics and reports
    at('driver-analytics', '/driver-analytics'),
    at('trip-analytics', '/trip-analytics'),
    at('trip-analytics-filters', '/trip-analytics', {}, btn('Filters')),
    at('fuel-queue-to-approve', '/fuel-reimbursements', {}, btn(/^To approve/)),
    at('fuel-awaiting-cash-part', '/fuel-logs', {}, tabTo(/^Awaiting/), btn(/^Cash part/)),
    ...['Fuel Analytics', 'Vehicle Analytics'].map((n) => at(n.toLowerCase().replace(' ', '-'), '/', {}, viaMenu('Analytics', n))),
    ...[['driver-analytics', ['Leaderboard', 'Alerts', 'Trends']], ['trip-analytics', ['Demand', 'Hours', 'Cancellations', 'By driver', 'Money', 'Fares', 'Map', 'Needs a look', 'Trips']]].flatMap(([page, parts]) => parts.map((n) => at(`${page}-${n.toLowerCase().replaceAll(' ', '-')}`, `/${page}`, {}, tabTo(n)))),
    ...[['Fuel Analytics', ['Trends', 'Vehicles', 'Alerts', 'Refuels', 'Prices']], ['Vehicle Analytics', ['Money', 'Costs', 'Fees', 'Trends', 'Use', 'Activity', 'Health', 'Service', 'Service log']]].flatMap(([page, parts]) => parts.map((n) => at(`${page} ${n}`.toLowerCase().replaceAll(' ', '-'), '/', {}, viaMenu('Analytics', page), tabTo(n)))),
    ...['Business', 'Cars', 'Drivers', 'Fuel', 'Tolls', 'Maintenance', 'Year end'].map((n) => at(`reports-${n.toLowerCase().replace(' ', '-')}`, '/reports', {}, tabTo(n))),
    at('reports-period', '/reports', {}, async (p) => { await p.getByTestId('reports-period-button').click(); await p.waitForTimeout(900); }),
    at('reports-export', '/reports', {}, btn('Export')),
    at('reports-schedule', '/reports', {}, btn('Schedule')),
    // The parts of Settings, General
    ...['checklist', 'platforms', 'driving', 'ownership'].map((n) => at(`settings-${n}`, `/settings?tab=${n}`, n === 'ownership' ? { form: true } : {})),
    // Team and Data Center
    at('team', '/team'),
    ...[/^Drivers/, 'Join Requests', 'Activity'].map((n) => at(`team-${String(n).replace(/[^a-z]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}`, '/team', {}, tabTo(n))),
    at('team-invite', '/team', {}, btn('Invite staff')),
    at('team-staff-menu', '/team', {}, btn('Staff actions')),
    at('team-fleet-tag', '/team', {}, tabTo('Join Requests'), btn('Set Fleet Tag')),
    at('data-import', '/imports'),
    at('data-export', '/imports', {}, btn('Export')),
    at('data-delete', '/imports', {}, btn('Delete')),
    at('data-fields', '/imports', {}, btn('Fields')),
    // Every main page: loading, empty, failed, no signal
    ...Object.keys(STATES).flatMap((s) => Object.entries(PAGES).map(([n, path]) => inState(s, n, path))),
    // Signed out: no app frame here, so only check they fit and nothing is off the side.
    ...[['sign-in', '/login'], ['sign-up', '/signup'], ['forgot-password', '/login', 'Forgot password?']].map(([id, path, press]) => ({
      id, ...signedOut, path, ready: settle,
      run: async (p, t) => {
        if (press) await tap(p, press).catch(() => tap(p, press, 'link'));
        const wide = await p.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
        note({ size: t.size, id, tall: await p.evaluate(() => +(document.scrollingElement.scrollHeight / innerHeight).toFixed(2)) });
        await t.ok(id, wide <= 1, `goes off the side by ${wide}`);
      },
    })),
  ],
};
