/**
 * Photographs the 3D town for the pages that don't load it: pictures/<scene>-wide.webp and -tall.webp.
 *   node apps/plug/site/sample-server.mjs 3002     (in another window)
 *   node apps/plug/site/take-pictures.mjs [scene…]
 */
import { existsSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('@playwright/test');
/** at: how far along the drive (0 to 6) · c: where the camera stands, l: what it looks at (along the road, metres to the right, up) · lean: which side the scene sits on · d: night 0, sunrise 1 */
const SCENES = {
  partners: { noPhone: true, wide: { at: 5, c: [588, -1, 3.8], l: [605, 16, 3.9], lean: 0.9, d: 0.26 }, tall: { at: 5, c: [588, 0, 4.4], l: [605, 16, 3.8], lean: 0, d: 0.26 } },
  get: { noPhone: true, wide: { at: 6, c: [640, 0, 9], l: [760, 0, 12], lean: 0, d: 0.86 }, tall: { at: 6, c: [640, 0, 9], l: [760, 0, 12], lean: 0, d: 0.86 } },
  help: { noPhone: true, wide: { at: 3, c: [355, 5.6, 2.2], l: [371, 13.4, 1.9], lean: 0.85, d: 0.12 }, tall: { at: 3, c: [352, 5, 2.6], l: [371, 13.2, 1.5], lean: 0, d: 0.12 } },
  routes: { wide: { at: 1, c: [124, -1.6, 3.2], l: [148, 6.6, 2.7], lean: 0.95, d: 0.03 }, tall: { at: 1, c: [121, -1.6, 3.6], l: [148, 5.6, 2], lean: 0, d: 0.03 } },
  lost: { end: 742, wide: { at: 6, c: [702, -13, 19], l: [742, 6, 11], lean: 0.5, d: 0.5 }, tall: { at: 6, c: [700, -10, 21], l: [742, 2, 8], lean: 0, d: 0.5 } },
};
const only = process.argv.slice(2), out = (n) => fileURLToPath(new URL(`pictures/${n}.webp`, import.meta.url)), port = process.env.PORT || 3002;
const EDGES = new URL('pictures/edges.mjs', import.meta.url), edges = existsSync(EDGES) ? (await import(EDGES.href)).default : {};
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [name, s] of Object.entries(SCENES)) { if (only.length && !only.includes(name)) continue;
  for (const [shape, width, height] of [['wide', 1920, 1000], ['tall', 860, 900]]) {
    const p = await b.newPage({ viewport: { width, height } }); await p.goto(`http://localhost:${port}/photo.html${s.end ? `?end=${s.end}` : ''}`); await p.waitForFunction('window.ok', null, { timeout: 60000 });
    await p.evaluate((o) => road.aim(o), { ...s[shape], noPhone: s.noPhone }); await p.waitForTimeout(500); await p.evaluate((o) => road.aim(o), { ...s[shape], noPhone: s.noPhone });
    (edges[name] ??= {})[shape] = await p.evaluate(() => road.edges());
    const png = (await p.screenshot()).toString('base64');
    const webp = await p.evaluate(async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }); c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.8).split(',')[1]; }, png);
    const f = Buffer.from(webp, 'base64'); writeFileSync(out(`${name}-${shape}`), f); console.log(name, shape, `${Math.round(f.length / 1024)} KB`); await p.close();
  } }
await b.close();
writeFileSync(EDGES, `/** Written by take-pictures.mjs: the road's two lines of light in each picture, wide (1920 x 1000) and tall (860 x 900). */\nexport default ${JSON.stringify(edges, null, 1)};\n`);
