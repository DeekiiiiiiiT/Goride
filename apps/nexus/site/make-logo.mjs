/**
 * Draws the flat logo from the same shape as the 3D knot (strands.js): node apps/nexus/site/make-logo.mjs, which writes logo.svg, icon.svg, icon-48.png and icon-180.png
 * logo = all six strands. icon = three strands, for the top bar and a browser tab, where six are too fine. Each strand goes over, then under, then over.
 */
import { writeFileSync } from 'node:fs';
const TAU = Math.PI * 2, C = { fleet: '#e8ecf4', rides: '#9a63ff', driver: '#10c98d', rush: '#ff6326', courier: '#ffc41f', plug: '#2a6cff' };
/** w: strand width, gap: the space beside a strand that passes over, A: how deep the loops go. The knot itself is R 5.8, A 3.9. */
export function weave(colors, { w = 1.1, gap = 0.22, R = 5.8, A = 3.9, tile, pad = 1, spin = 0 } = {}) {
  const N = colors.length, out = R + A + w / 2, f = (v) => v.toFixed(2), at = (i, a) => { const r = R + A * Math.cos(a - (i * TAU) / N); return [r * Math.cos(a + spin), r * Math.sin(a + spin)]; };
  const path = (i, from, to, n) => { let d = ''; for (let k = 0; k <= n; k++) { const p = at(i, from + ((to - from) * k) / n); d += (k ? 'L' : 'M') + p.map(f).join(' '); } return d; };
  /* going round a strand, its crossings come every half step: over and under by turns, the same way round as the 3D one */
  const over = [...Array(2 * N - 1)].map((_, k) => k - N + 1).filter(Boolean).map((k) => ({ k, over: (k > 0 ? k : k + 1) % 2 !== 0 }));
  const masks = [], lines = [];
  for (let i = 0; i < N; i++) {
    const cuts = over.filter((c) => !c.over).map(({ k }) => { const a = (i * TAU) / N + (k * TAU) / (2 * N), j = (((i + k) % N) + N) % N, reach = TAU * 0.17; return path(j, a - reach, a + reach, 16); });
    masks.push(`<mask id="m${i}" maskUnits="userSpaceOnUse" x="${-f(out)}" y="${-f(out)}" width="${f(out * 2)}" height="${f(out * 2)}"><circle r="${f(out)}" fill="#fff"/><path d="${cuts.join('')}" stroke="#000" stroke-width="${f(w + gap * 2)}" fill="none"/></mask>`);
    lines.push(`<path mask="url(#m${i})" stroke="${colors[i]}" d="${path(i, 0, TAU, 72)}Z"/>`);
  }
  const s = out * pad; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(-s)} ${f(-s)} ${f(s * 2)} ${f(s * 2)}">${masks.join('')}${tile ? `<rect x="${f(-s)}" y="${f(-s)}" width="${f(s * 2)}" height="${f(s * 2)}" rx="${f(s * (tile.round ?? 0))}" fill="${tile.fill}"/>` : ''}<g fill="none" stroke-width="${w}">${lines.join('')}</g></svg>\n`;
}
export { C };

if (process.argv[1]?.endsWith('make-logo.mjs')) {
  const to = (n) => new URL(n, import.meta.url), three = [C.courier, C.driver, C.plug], small = { w: 2.5, gap: 0.6, R: 5.6, A: 2.8 }, icon = weave(three, small);
  writeFileSync(to('logo.svg'), weave(Object.values(C))); writeFileSync(to('icon.svg'), icon);
  const { createRequire } = await import('node:module'), { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('@playwright/test'), b = await chromium.launch({ channel: 'chrome' });
  /* a phone's home screen rounds the corners itself, so that one is a full dark square */
  for (const [size, svg] of [[48, icon], [180, weave(three, { ...small, tile: { fill: '#0d1016' }, pad: 1.3 })]]) { const p = await b.newPage({ viewport: { width: size, height: size } }); await p.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:100%}</style>${svg}`); writeFileSync(to(`icon-${size}.png`), await p.screenshot({ omitBackground: true })); await p.close(); }
  await b.close();
}
