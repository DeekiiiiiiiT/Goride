/**
 * Shrinks the photographed surfaces for the 3D scene into pictures/n-*.webp, and builds leafy twigs from photographed leaves.
 *   node apps/plug/site/make-nature.mjs <folder with the downloads>
 * All are CC0 (free for any use, no credit needed). From polyhaven.com, 1K JPG: asphalt_02 (diff, nor_gl), bark_brown_02 (diff, nor_gl),
 * aerial_grass_rock (diff, nor_gl), aerial_rocks_02 (diff, nor_gl). From ambientcg.com: LeafSet022_1K-JPG.zip, unpacked in `leaf`.
 */
import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('@playwright/test'), from = process.argv[2];
const src = (f) => `data:image/jpeg;base64,${readFileSync(join(from, f)).toString('base64')}`, out = (n, d) => { const b = Buffer.from(d.split(',')[1], 'base64'); writeFileSync(fileURLToPath(new URL(`pictures/n-${n}.webp`, import.meta.url)), b); console.log(n, `${Math.round(b.length / 1024)} KB`); };
const b = await chromium.launch(), p = await b.newPage();
const shrink = (f, size, q, grey) => p.evaluate(async ([s, size, q, grey]) => { const i = new Image(); i.src = s; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: size, height: size }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; if (grey) x.filter = 'grayscale(1)'; x.drawImage(i, 0, 0, size, size); return c.toDataURL('image/webp', q); }, [src(f), size, q, grey]);
for (const [n, f, size, q, grey] of [['asphalt', 'asphalt_02_diff', 1024, 0.42, true], ['asphalt-n', 'asphalt_02_nor_gl', 512, 0.8], ['bark', 'bark_brown_02_diff', 512, 0.75], ['bark-n', 'bark_brown_02_nor_gl', 512, 0.8], ['grass', 'aerial_grass_rock_diff', 768, 0.7], ['grass-n', 'aerial_grass_rock_nor_gl', 512, 0.75], ['rock', 'aerial_rocks_02_diff', 1024, 0.5], ['rock-n', 'aerial_rocks_02_nor_gl', 512, 0.75]]) out(n, await shrink(`${f}_1k.jpg`, size, q, grey));
// Four twigs on one sheet, each with its stem at the bottom middle. Colour and outline are kept apart, so edges never go dark.
const [col, cut] = await p.evaluate(async ([c0, a0]) => {
  const load = async (s) => { const i = new Image(); i.src = s; await i.decode(); return i; }, make = (w, h = w) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); return [c, c.getContext('2d')]; };
  const C = await load(c0), A = await load(a0), W = C.width, [m, mx] = make(W); mx.drawImage(C, 0, 0); const d = mx.getImageData(0, 0, W, W), [q, qx] = make(W); qx.drawImage(A, 0, 0); const e = qx.getImageData(0, 0, W, W); for (let i = 0; i < d.data.length; i += 4) d.data[i + 3] = e.data[i]; mx.putImageData(d, 0, 0);
  let s = 77; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const leaves = [[0.41, 0.03, 0.2, 0.44], [0.73, 0.04, 0.2, 0.42], [0.41, 0.52, 0.2, 0.45], [0.71, 0.51, 0.21, 0.45], [0.1, 0.03, 0.19, 0.43]].map(([x, y, w, h]) => { const [c, k] = make(w * W, h * W); k.drawImage(m, x * W, y * W, w * W, h * W, 0, 0, w * W, h * W); return c; });
  const N = 1024, H = N / 2, [t, x] = make(N);
  for (let v = 0; v < 4; v++) { x.save(); x.translate((v % 2) * H + H / 2, (v >> 1) * H + H); x.beginPath(); x.rect(-H / 2 + 3, -H + 3, H - 6, H - 3); x.clip();
    const bend = (r() - 0.5) * 90, L = H * 0.61, at = (u) => [bend * u * u, -L * u]; const twig = (a, b, w0, w1) => { x.strokeStyle = '#5a4632'; x.lineCap = 'round'; for (let i = 0; i < 14; i++) { const u = a + (b - a) * i / 14, z = a + (b - a) * (i + 1) / 14; x.lineWidth = w0 + (w1 - w0) * i / 14; x.beginPath(); x.moveTo(...at(u)); x.lineTo(...at(z)); x.stroke(); } };
    twig(0, 1, 9, 3); const list = []; for (let i = 0; i < 15; i++) { const u = 0.1 + 0.9 * i / 14; list.push([u, (i % 2 ? 1 : -1) * (1.15 - u * 0.75 + (r() - 0.5) * 0.35), 0.82 + r() * 0.36]); } list.push([1, 0.05, 1.1]);
    for (const [u, turn, k] of list) { const [a, c] = at(u), f = leaves[r() < 0.1 ? 4 : Math.floor(r() * 4)], h = H * 0.31 * k, w = h * f.width / f.height * (0.55 + r() * 0.5); x.save(); x.translate(a, c); x.rotate(turn); x.filter = `saturate(${0.72 + r() * 0.2}) hue-rotate(${-6 + r() * 12}deg) brightness(${0.66 + r() * 0.42})`; x.shadowColor = 'rgba(8,16,4,.55)'; x.shadowBlur = 7; x.shadowOffsetY = 3; x.drawImage(f, -w / 2, -h, w, h); x.restore(); } x.restore(); }
  const D = x.getImageData(0, 0, N, N), [ac, ax] = make(N), O = ax.createImageData(N, N); for (let i = 0; i < D.data.length; i += 4) { const z = D.data[i + 3], y = Math.max(0, Math.min(255, (z - 120) * 1.9)); O.data[i] = O.data[i + 1] = O.data[i + 2] = y; O.data[i + 3] = 255; } ax.putImageData(O, 0, 0);
  const [cc, cx] = make(N); cx.fillStyle = '#3c5a24'; cx.fillRect(0, 0, N, N); for (const bl of [16, 6, 2]) { cx.filter = `blur(${bl}px)`; cx.drawImage(t, 0, 0); } cx.filter = 'none'; cx.drawImage(t, 0, 0);
  return [cc.toDataURL('image/webp', 0.78), ac.toDataURL('image/webp', 0.7)];
}, [src('leaf/LeafSet022_1K-JPG_Color.jpg'), src('leaf/LeafSet022_1K-JPG_Opacity.jpg')]); out('leaves', col); out('leaves-a', cut); await b.close();
