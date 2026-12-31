// Takes the picture that shows when someone sends a link, one for each page: node apps/nexus/site/take-share-pictures.mjs [link] [one page's name]
import { createRequire } from 'node:module'; import { mkdirSync, writeFileSync } from 'node:fs';
import { PAGES } from './pages.mjs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('@playwright/test'), link = process.argv[2] || 'http://localhost:3050', only = process.argv[3];
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }), to = new URL('share/', import.meta.url); mkdirSync(to, { recursive: true });
/** The words are big enough to read in a chat. Pages with no knot of their own borrow the main page's. */
const STYLE = `header > :not(.name), footer, .acts, .btn, #hint, main section > div > a { display: none !important; } header { background: none !important; height: 120px !important; padding-left: 64px !important; } .name { font-size: 34px !important; gap: 16px !important; } .name img { width: 48px; height: 48px; } main { pointer-events: none; }
main section:first-child > div { width: 560px !important; max-width: 560px !important; margin: 0 !important; } main section:first-child { padding: 120px 0 40px 64px !important; height: 630px !important; min-height: 0 !important; display: flex !important; align-items: center !important; } h1 { font-size: 78px !important; } main section:first-child p { font-size: 30px !important; line-height: 1.35 !important; max-width: 17em !important; } .tag { font-size: 24px !important; min-height: 54px !important; padding: 0 26px !important; }`;
await Promise.all([0, 1, 2].map(async (lane) => { for (const [i, path] of Object.keys(PAGES).entries()) {
  const name = path.slice(1) || 'home'; if (i % 3 !== lane || (only && only !== name)) continue;
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' }); await p.goto(link + path); const own = await p.evaluate(() => ({ stage: Boolean(document.getElementById('stage')), title: document.title.split(' | ')[0], about: document.querySelector('meta[name=description]').content }));
  if (!own.stage) { await p.goto(link); await p.evaluate(({ title, about }) => { document.querySelector('h1').textContent = title; document.querySelector('main p').textContent = about; }, own); }
  await p.waitForFunction(() => window.nexus?.ready, null, { timeout: 40000 }); await p.addStyleTag({ content: STYLE + (own.stage && !['home', 'about', 'business'].includes(name) ? '' : ' main section:first-child > div { width: 465px !important; } h1 { font-size: 63px !important; } main section:first-child p { font-size: 28px !important; }') }); await p.evaluate((s) => { dispatchEvent(new Event('resize')); nexus.jump(0, s); }, name === 'rides' ? 2.4 : 0); await p.waitForTimeout(900);
  writeFileSync(new URL(`${name}.jpg`, to), await p.screenshot({ type: 'jpeg', quality: 84 })); await p.close();
} }));
await b.close();
