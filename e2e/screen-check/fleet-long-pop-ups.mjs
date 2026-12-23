// Pop-ups that scroll as a whole, with their buttons stuck to the bottom. The screen checker flags the fields that
// start below the buttons; this proves each one can be scrolled into reach. Test copy only, nothing is saved.
//   node e2e/screen-check/fleet-long-pop-ups.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { shotsOf } from './fleetShots.mjs';
const { chromium } = createRequire(import.meta.url)('@playwright/test');
const slot = process.env.TESTCOPY_SLOT || 'a';
const baseURL = `http://127.0.0.1:${{ a: 5181, b: 5191, c: 5201 }[slot]}`;
const logins = JSON.parse(readFileSync(`${process.env.USERPROFILE}/.roam-testcopy/logins${slot === 'a' ? '' : `-${slot}`}.json`, 'utf8')).accounts;
const WANT = { fuel: ['driver-claim', 'split', 'add-card', 'edit-card', 'known-fill'], vehicles: ['log-fuel'] };
const browser = await chromium.launch();
const first = await browser.newContext({ baseURL });
const p0 = await first.newPage();
await p0.goto('/login');
await p0.fill('#email', 'testfleet-owner@local.test');
await p0.fill('#password', logins.fleetOwner.password);
await p0.getByRole('button', { name: 'Sign in' }).click();
await p0.locator('#password').waitFor({ state: 'detached', timeout: 45_000 });
await p0.waitForTimeout(2500);
const storageState = await first.storageState();
const jobs = [];
for (const [section, keys] of Object.entries(WANT)) for (const s of await shotsOf(section)) if (keys.includes(s.key.replace(/_loaded$/, ''))) jobs.push([section, s]);
let bad = 0;
await Promise.all(jobs.map(async ([section, s]) => {
  const c = await browser.newContext({ baseURL, storageState, viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  const p = await c.newPage();
  p.setDefaultTimeout(20_000);
  try {
    await s.go(p);
    // The phone's own three buttons take 48px at the bottom.
    await p.evaluate(() => document.documentElement.style.setProperty('--android-safe-b', '48px'));
    await p.waitForTimeout(6000); // messages at the top fade first
    const out = await p.evaluate(() => {
      const d = [...document.querySelectorAll('[role=dialog]')].filter((e) => e.getBoundingClientRect().height > 1).pop();
      const list = [...d.querySelectorAll('button, input:not([type=hidden]):not([type=file]), textarea, select, [role=combobox]')].filter((e) => e.getBoundingClientRect().height > 8 && getComputedStyle(e).opacity !== '0');
      return { n: list.length, stuck: list.filter((e) => {
        e.scrollIntoView({ block: 'center' });
        const r = e.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !(top && (e.contains(top) || top.contains(e))) || r.bottom > innerHeight - 47;
      }).map((e) => (e.ariaLabel || e.innerText || e.placeholder || e.id || e.name || e.outerHTML).slice(0, 160)) };
    });
    if (out.stuck.length) bad++;
    console.log(`${out.stuck.length ? 'FAIL' : 'ok  '} ${section}-${s.key}: ${out.n - out.stuck.length} of ${out.n} can be reached`, out.stuck.join(' | '));
  } catch (e) { bad++; console.log(`FAIL ${section}-${s.key}: ${e.message.split('\n')[0]}`); }
  await c.close();
}));
await browser.close();
process.exitCode = bad ? 1 : 0;
