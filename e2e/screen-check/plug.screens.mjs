// Roam Plug's screens for the factory screen checker (phone frame rules 24-29, icons 30-33). Test copy only.
//   $env:TESTCOPY_SLOT = "c"
//   node C:/Users/deeki/.dsh/factory/tools/check-screens.mjs --config e2e/screen-check/plug.screens.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const slot = process.env.TESTCOPY_SLOT || 'a';
const baseURL = `http://127.0.0.1:${{ a: 5183, b: 5193, c: 5203 }[slot]}`;
const api = `http://127.0.0.1:${{ a: 54321, b: 54421, c: 54521 }[slot]}`;
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const logins = () => JSON.parse(readFileSync(`${process.env.USERPROFILE}/.roam-testcopy/logins${slot === 'a' ? '' : `-${slot}`}.json`, 'utf8')).accounts;
const settle = async (p) => {
  await p.locator('[data-plug-screen]').last().waitFor({ timeout: 30_000 });
  await p.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  await p.locator('[role="status"][aria-label^="Loading"]').first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  await p.waitForTimeout(400);
};
// The orange TEST COPY bar takes 32px from the page. Customers never see it, so it must not count.
const hideTestBar = (p) => p.evaluate(() => {
  for (const e of document.querySelectorAll('[role="status"]')) if (e.textContent.startsWith('TEST COPY')) { e.style.display = 'none'; delete document.documentElement.dataset.testcopy; if (e.nextElementSibling?.ariaHidden === 'true') e.nextElementSibling.style.display = 'none'; }
});
const ready = async (p) => { await settle(p); await hideTestBar(p); };
const tap = async (p, name) => { await p.getByRole('button', { name }).filter({ visible: true }).first().click(); await p.waitForTimeout(500); };
/** A page, and the sheets that open from it. */
const page = (id, path, o = {}) => ({ id, path: `/#${path}`, ...o });
const sheet = (id, path, ...names) => ({ id, path: `/#${path}`, async run(p, t) { for (const n of names) await tap(p, n); await t.sheet(id); } });
const phones = ['phone'];
// A page with a form of a few boxes needs no pictures.
const form = { icons: { page: false }, form: true };

const frame = { top: '.rp-top', scroll: 'main', system: '.rp-sys', nav: 'nav[aria-label="Main"]', footer: '.rp-foot' };

export default {
  baseURL, project: REPO, appName: 'Roam Plug', account: 'plugCustomer', icons: true, text: true, ready,
  frame,
  frameOnBigScreens: false,
  readPosts: /\/rpc\/|\/v1\/used|\/join$/,
  context: { geolocation: { latitude: 18.0179, longitude: -76.795, accuracy: 10 }, permissions: ['geolocation'] },
  setTheme: (context, theme) => context.addInitScript((t) => { if (location.origin !== 'null') localStorage.setItem('plug-theme', t); }, theme),
  async signIn(p, account) {
    const a = logins()[account];
    await p.goto('/#/signin');
    await p.getByRole('textbox', { name: 'Email' }).fill(a.email);
    await p.getByLabel('Password', { exact: true }).fill(a.password);
    const tick = p.getByRole('checkbox');
    if (await tick.count() && await tick.getAttribute('aria-checked') === 'false') await tick.click();
    await p.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.waitForURL((u) => !/signin/.test(u.hash), { timeout: 30_000 });
    await p.evaluate(() => { localStorage.setItem('plug-started', 'true'); localStorage.setItem('plug-mine-home', JSON.stringify({ started: 'drive', ids: ['fuel', 'tolls', 'mechanic'], trip: false, car: true, changed: true, at: Date.now() })); });
    await p.waitForTimeout(1000);
  },
  api,
  screens: [
    page('home', '/home', { fits: phones }),
    sheet('home-add', '/home', 'Add'),
    page('vehicle', '/garage', { fits: phones }),
    sheet('vehicle-paid', '/garage', 'Add something you paid for'),
    sheet('vehicle-edit', '/garage', 'Edit or remove'),
    page('spending', '/garage/spending'),
    page('spending-fuel', '/garage/spending?show=fuel'),
    page('spending-empty', '/garage/spending?show=other&month=2020-01'),
    page('cost-part', '/garage/cost?kind=part', { fits: phones, ...form }),
    page('cost-else', '/garage/cost', { fits: phones, form: true }),
    page('service-plan', '/garage/plan'),
    page('service-item', '/garage/plan/oil', { fits: phones }),
    page('service-log', '/garage/service', { form: true }),
    page('papers', '/garage/papers'),
    // Not here: /fuel is a full-screen camera, so its bars are see-through on purpose (e2e/plugroad-pump.spec.ts checks it).
    page('go', '/go'),
    page('go-find', '/go/find', { search: true }),
    page('help', '/sos', { numbers: true }),
    page('help-tyres', '/sos/tyre'),
    page('me', '/me', { fits: phones }),
    page('orders-and-holds', '/me/orders'),
    page('saved', '/saved'),
    page('reports', '/me/reports'),
    page('alerts', '/me/alerts'),
    page('alert-settings', '/me/alert-settings'),
    page('settings', '/me/settings', { fits: phones }),
    page('privacy', '/me/privacy'),
    page('support', '/me/support', { fits: phones }),
    page('nearby', '/nearby?show=fuel', { frame: { ...frame, scroll: '.rp-near .rp-list' } }),
    page('search', '/search', { search: true }),
    page('parts', '/parts'),
    page('find-part', '/parts/find', { search: true }),
    page('mechanics', '/mechanics'),
    page('problem', '/mechanics/problem'),
    page('me-signed-out', '/me', { account: null }),
    page('orders-signed-out', '/me/orders', { account: null }),
    page('spending-signed-out', '/garage/spending', { account: null }),
    ...[['vehicle', '/garage'], ['spending', '/garage/spending'], ['orders', '/me/orders']].map(([n, path]) => page(`${n}-failed`, path, { routes: async (c) => { await c.route(/\/explorer\/(my-vehicle|orders|holds)$/, (r) => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { error: 'x' } })); await c.addInitScript(() => { for (const k of Object.keys(localStorage)) if (/^plug-mine-(vehicle|orders|holds)/.test(k)) localStorage.removeItem(k); }); } })),
  ],
};
