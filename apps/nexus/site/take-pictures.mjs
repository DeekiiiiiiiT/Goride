// Takes the site's own still pictures from its 3D: node apps/nexus/site/take-pictures.mjs [link] [still | still-fleet | still-driver | still-plug | van-top | taxi-top | arrow-top]
import { createRequire } from 'node:module'; import { writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('@playwright/test'), link = process.argv[2] || 'http://localhost:3050', only = process.argv[3], out = (n) => fileURLToPath(new URL(`${n}.webp`, import.meta.url)), save = (n, d) => writeFileSync(out(n), Buffer.from(d.split(',')[1], 'base64'));
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [name, path] of [['still', '/'], ['still-fleet', '/fleet'], ['still-driver', '/driver'], ['still-plug', '/plug']]) if (!only || only === name) for (const [shape, w, h, s] of [['', 1440, 900, 1.3], ['-phone', 430, 900, 1.6]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: s }); await p.goto(link + path); await p.waitForFunction(() => window.nexus?.ready, null, { timeout: 40000 });
  save(name + shape, await p.evaluate(() => { nexus.jump(0); return document.querySelector('canvas').toDataURL('image/webp', 0.82); })); await p.close();
}
// What goes along the road on a product's page, from straight above.
for (const top of ['van', 'taxi', 'arrow']) if (!only || only === `${top}-top`) { const p = await b.newPage(); await p.goto(`${link}/fleet`); save(`${top}-top`, await p.evaluate(async (top) => {
  const THREE = await import('three'), { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'), M = await import('/s/models.js'), { arrow } = await import('/s/travellers.js'); await M.load(['van', 'car']);
  const made = { van: () => M.traveller('van', { paint: '#ffb21c', accent: '#17191f' }).near, taxi: () => M.traveller('car', { paint: '#ffb914' }, 'taxi').near, arrow }[top](), g = made.near ?? made, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), s = new THREE.Scene(), box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), d = box.getSize(new THREE.Vector3()), W = d.x * 1.04, L = d.z * 1.04;
  r.setSize(180, Math.round((180 * L) / W), false); r.toneMapping = THREE.NeutralToneMapping; s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; s.environmentIntensity = 0.6; const sun = new THREE.DirectionalLight('#fff', 1.7); sun.position.set(-6, 12, 3); s.add(sun, g);
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, L / 2, -L / 2, 0.1, 50); cam.position.set(c.x, 20, c.z); cam.up.set(0, 0, -1); cam.lookAt(c); r.render(s, cam); return r.domElement.toDataURL('image/webp', 0.9);
}, top)); await p.close(); }
await b.close();
