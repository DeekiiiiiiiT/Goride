/**
 * Photographs the built website for shared links: pictures/share-<page>.jpg, 1200 x 630, with only the title over the scene.
 *   node apps/plug/site/take-share.mjs [port of the built website, 3002]     then build again
 */
import { writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('@playwright/test'), port = process.argv[2] || 3002;
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [n, path] of [['home', '/'], ['get', '/get'], ['help', '/help'], ['partners', '/partners'], ['routes', '/routes']]) {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } }); await p.goto(`http://localhost:${port}${path}`);
  if (n === 'home') { await p.waitForFunction(() => document.querySelector('#road').classList.contains('on'), null, { timeout: 60000 }); await p.waitForTimeout(2500); }
  await p.addStyleTag({ content: '.line, header nav, header .btn, header button, main .acts, main .btn, main .soon, main .scan, main form { visibility: hidden !important } .hero.hero { min-height: 100vh; padding: 60px 0 0 } .hero .scan, .hero .acts, .hero .soon, .hero form { display: none !important }' });
  await p.waitForTimeout(700); writeFileSync(fileURLToPath(new URL(`pictures/share-${n}.jpg`, import.meta.url)), await p.screenshot({ type: 'jpeg', quality: 84 })); await p.close();
}
await b.close();
