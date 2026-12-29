/**
 * Two kinds of picture that need a running app:
 *   node apps/plug/site/take-app-picture.mjs app http://localhost:3016     the real Go page in Spanish Town, signed out, with today's published fares
 *   node apps/plug/site/take-app-picture.mjs share http://localhost:3002   what WhatsApp and others show beside a link, from the built website
 */
import { writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('@playwright/test'), [,, what, base] = process.argv, out = (n) => fileURLToPath(new URL(`pictures/${n}`, import.meta.url));
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
if (what === 'app') {
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 17.9945, longitude: -76.9578 } }), p = await c.newPage();
  await p.addInitScript(() => localStorage.setItem('plug-agreed', 'true')); await p.goto(`${base}/#/go`); await p.waitForTimeout(6000); console.log(p.url(), (await p.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
  const png = (await p.screenshot()).toString('base64'), webp = await p.evaluate(async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); const k = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }); k.getContext('2d').drawImage(i, 0, 0); return k.toDataURL('image/webp', 0.86).split(',')[1]; }, png);
  writeFileSync(out('app-go.webp'), Buffer.from(webp, 'base64'));
} else {
  for (const [name, path] of [['home', '/'], ['partners', '/partners'], ['get', '/get'], ['help', '/help'], ['routes', '/routes']]) {
    const p = await b.newPage({ viewport: { width: 1200, height: 630 } }); await p.goto(base + path); await p.waitForLoadState('networkidle'); if (name === 'home') await p.waitForSelector('#road.on', { timeout: 60000 });
    await p.addStyleTag({ content: '.acts, .soon, .scan, .find, header nav, header .btn, .line, .say p { display: none !important; } .hero { min-height: 630px !important; padding: 90px 0 0 !important; align-items: center !important; } .hero.tall { padding-top: 60px !important; } .phone { width: 300px !important; height: 510px !important; } h1 { font-size: 66px !important; } html { overflow: hidden; } .light { display: none !important; }' });
    await p.waitForTimeout(1500); writeFileSync(out(`share-${name}.jpg`), await p.screenshot({ type: 'jpeg', quality: 82 })); await p.close();
  }
}
await b.close();
