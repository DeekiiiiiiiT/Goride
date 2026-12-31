/**
 * Pictures of the real Roam Driver with the test copy's made-up driver. It starts one made-up trip there and cancels nothing.
 *   node apps/nexus/site/take-driver-pictures.mjs http://127.0.0.1:5202 <the slot's logins file> <folder>
 * Look at every picture before copying it to site/app: no real person may be in it.
 */
import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs'; import { join } from 'node:path';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('@playwright/test'), [, , base, logins, out] = process.argv, me = JSON.parse(readFileSync(logins, 'utf8')).accounts.fleetDriver;
const b = await chromium.launch({ channel: 'chrome' }), c = await b.newContext({ viewport: { width: 393, height: 780 + 36 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 18.0179, longitude: -76.8099 }, serviceWorkers: 'block', timezoneId: 'America/Jamaica' }), p = await c.newPage(); p.setDefaultTimeout(9000);
/** The orange test banner is cut off the top. */
const snap = async (n) => { await p.waitForTimeout(2500); await p.evaluate(() => { const w = document.createTreeWalker(document.body, 4), as = { 'Test Fuel Station 2': 'Town Gas Station', "Fuel fill from the driver's phone": 'Harbour Gas Station' }; for (let t = w.nextNode(); t; t = w.nextNode()) if (as[t.data.trim()]) t.data = as[t.data.trim()]; }); await p.screenshot({ path: join(out, `${n}.png`), clip: { x: 0, y: 36, width: 393, height: 780 } }); console.log(n); };
const tab = (n) => p.getByRole('button', { name: n, exact: true }).filter({ visible: true }).last().click(), step = async (n, f) => { try { await f(); await snap(n); } catch (e) { console.log(n, 'FAILED', e.message.slice(0, 120)); await p.screenshot({ path: join(out, `${n}-failed.png`) }); } };
await p.goto(base); await p.getByRole('button', { name: 'Sign in' }).first().click(); await p.waitForTimeout(800); const mail = p.getByRole('button', { name: /email/i }).first(); if (!(await p.locator('input[type=email]').count()) && (await mail.count())) await mail.click();
await p.locator('input[type=email]').first().fill(me.email); await p.locator('input[type=password]').first().fill(me.password); await p.keyboard.press('Enter'); await p.getByText("Today's earnings").first().waitFor({ timeout: 25000 });
await step('driver-home', async () => { await p.getByRole('button', { name: 'Work week' }).click(); });
await step('driver-earnings', () => tab('Earnings'));
await step('driver-trips', () => tab('Trips'));
await step('driver-settlement', async () => { await tab('Home'); await p.getByRole('button', { name: /menu/i }).first().click(); await p.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Fleet Settlement' }).click(); });
await step('driver-weeks', async () => { await p.getByRole('button', { name: 'Weekly earnings' }).or(p.getByRole('tab', { name: 'Weekly earnings' })).first().click(); });
await step('driver-weeks2', async () => { await p.getByText(/^Mon 14|Dec 14|14 – /).first().scrollIntoViewIfNeeded(); });
await step('driver-fuel', async () => { for (let i = 0; i < 3 && !(await p.getByRole('button', { name: /menu/i }).count()); i++) await p.getByRole('button', { name: 'Back' }).first().click(); await p.getByRole('button', { name: /menu/i }).first().click(); await p.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Expenses' }).click(); });
await step('driver-trip', async () => { await tab('Home'); const going = p.getByText('Trip in progress').first(); if (!(await going.count())) { await p.getByRole('button', { name: 'Start a manual trip' }).click(); await p.getByRole('button', { name: 'Start trip', exact: true }).click(); await p.waitForTimeout(1500); const no = p.getByRole('button', { name: 'Not now' }); if (await no.count()) await no.click(); } await going.waitFor(); for (let i = 1; i <= 14; i++) { await c.setGeolocation({ latitude: 18.0179 + i * 0.00022, longitude: -76.8099 + i * 0.0003 }); await p.waitForTimeout(900); } });
await b.close();
