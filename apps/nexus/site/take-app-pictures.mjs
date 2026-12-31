/**
 * Pictures of the real Roam Fleet with the test copy's made-up company:
 *   node apps/nexus/site/take-app-pictures.mjs http://127.0.0.1:5201 <the slot's logins file> <folder> [name ...]
 * Look at every picture before copying it to site/app: no real person may be in it.
 */
import { createRequire } from 'node:module'; import { readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('@playwright/test'), [, , base, logins, out, ...only] = process.argv;
const who = JSON.parse(readFileSync(logins, 'utf8')).accounts, me = Object.values(who).find((a) => a.email?.startsWith('testfleet-owner@'));
/** [page, taps by name, how far down, window width]. The test banner and the app's top bar are cut off (TOP). */
const TOP = 142, SHOTS = { 'fleet-vehicles': ['/vehicles', ['Table'], 0, 1280], 'fleet-fuel': ['/fuel-integrity', [], 0, 1040], 'fleet-pay': ['/driver-settlements', ['Reconciled'], 400, 1440], 'fleet-money': ['/business-finance', ['Last week'], 40, 1240],
  // The same four on a phone, for phones.
  'fleet-vehicles-phone': ['/vehicles', [], 0, 393], 'fleet-fuel-phone': ['/fuel-integrity', [], 0, 393], 'fleet-pay-phone': ['/driver-settlements', [], 0, 393], 'fleet-money-phone': ['/business-finance', ['Last week'], 0, 393] };
const b = await chromium.launch({ channel: 'chrome' }), c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.4 }), first = await c.newPage();
await first.goto(base); await first.waitForTimeout(2500); if (!(await first.locator('input[type=password]').count())) await first.getByRole('button', { name: /sign in|email/i }).first().click();
await first.locator('input[type=email], input[name=email]').first().fill(me.email); await first.locator('input[type=password]').first().fill(me.password); await first.keyboard.press('Enter'); await first.waitForFunction(() => !document.querySelector('input[type=password]'), null, { timeout: 30000 });
await Promise.all(Object.entries(SHOTS).filter(([n]) => !only.length || only.includes(n)).map(async ([n, [path, taps, down, wide]]) => {
  const p = await c.newPage(), phone = wide < 500, high = phone ? 852 : wide / 1.6, BAR = phone ? 33 : TOP; await p.setViewportSize({ width: wide, height: high + BAR }); await p.goto(base + path); await p.waitForFunction(() => !/Signing you in|Loading/.test(document.body.innerText), null, { timeout: 40000 }).catch(() => console.log(n, 'still loading')); await p.waitForTimeout(6000);
  for (const t of taps) { await p.getByRole('button', { name: t, exact: true }).or(p.getByRole('tab', { name: t, exact: true })).first().click({ timeout: 4000 }).catch(() => console.log(n, 'no button', t)); await p.waitForTimeout(3000); }
  await p.mouse.move(640, 600); if (down) { await p.mouse.wheel(0, down); await p.waitForTimeout(1200); }
  const png = (await p.screenshot({ clip: { x: 0, y: BAR, width: wide, height: phone ? 480 : high } })).toString('base64');
  const webp = await p.evaluate(async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); const k = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }); k.getContext('2d').drawImage(i, 0, 0); return k.toDataURL('image/webp', 0.84).split(',')[1]; }, png);
  writeFileSync(join(out, `${n}.png`), Buffer.from(png, 'base64')); writeFileSync(join(out, `${n}.webp`), Buffer.from(webp, 'base64')); console.log(n, new URL(p.url()).pathname);
}));
await b.close();
