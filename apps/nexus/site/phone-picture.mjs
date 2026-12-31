/**
 * Makes phone pictures ready for the site (786 x 1560, webp): node apps/nexus/site/phone-picture.mjs taken.png=driver-trip ...
 * Driver's are taken with take-driver-pictures.mjs. Plug's with scripts/plug-store-pictures.pics.ts and PLUG_PICS_OUT: 2 = plug-route, 3 = plug-near, 5 = plug-vehicle, 6 = plug-help.
 */
import { createRequire } from 'node:module'; import { readFileSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('@playwright/test'), b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage();
for (const a of process.argv.slice(2)) { const [from, name] = a.split('='), webp = await p.evaluate(async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); const k = Object.assign(document.createElement('canvas'), { width: 786, height: 1560 }), g = k.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, 786, 1560); return k.toDataURL('image/webp', 0.86).split(',')[1]; }, readFileSync(from).toString('base64')); writeFileSync(new URL(`app/${name}.webp`, import.meta.url), Buffer.from(webp, 'base64')); }
await b.close();
