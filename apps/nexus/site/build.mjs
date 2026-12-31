// Makes the version of roamnexus.app that goes live, in apps/nexus/dist: pnpm --filter @roam/nexus build
// Everything the pages load sits in one folder named after its contents, so browsers can keep it for good and never mix two versions.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { PAGES, SITE, notFound } from './pages.mjs';

const here = fileURLToPath(new URL('.', import.meta.url)), out = join(here, '../dist'), three = join(dirname(createRequire(import.meta.url).resolve('three')), '..');
const UNPACK = '/three/examples/jsm/libs/draco/gltf/', IMPORTS = /<script type="importmap">.*?<\/script>/;
const swap = (text, from, to, where) => { if (!text.includes(from)) throw new Error(`${where} no longer holds ${from}`); return text.replaceAll(from, to); };

/** name in the folder → its contents */
const files = new Map();
const { outputFiles } = await build({ entryPoints: ['home.js', 'page.js', 'nexus.css'].map((f) => join(here, f)), outdir: here, bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: true, write: false, external: ['*.woff2'], chunkNames: '[name]-[hash]', legalComments: 'none' });
for (const f of outputFiles) files.set(f.path.slice(here.length).replaceAll('\\', '/'), Buffer.from(f.contents));
for (const f of readdirSync(here, { recursive: true }).map((f) => f.replaceAll('\\', '/'))) if (/\.(webp|svg|png|woff2|glb)$/.test(f)) files.set(f, readFileSync(join(here, f)));
for (const f of readdirSync(join(three, 'examples/jsm/libs/draco/gltf'))) if (/^draco_(decoder|wasm)/.test(f)) files.set(`draco/${f}`, readFileSync(join(three, 'examples/jsm/libs/draco/gltf', f)));

const hash = createHash('sha256'); for (const name of [...files.keys()].sort()) hash.update(name).update(files.get(name));
const base = `/s/${hash.digest('hex').slice(0, 12)}/`;
const loader = [...files].filter(([n, v]) => n.endsWith('.js') && v.includes(UNPACK)); if (loader.length !== 1) throw new Error('The 3D file reader was not found in the code');
files.set(loader[0][0], Buffer.from(swap(loader[0][1].toString(), UNPACK, `${base}draco/`, loader[0][0])));

rmSync(out, { recursive: true, force: true });
const save = (name, body) => { const to = join(out, name); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, body); };
for (const [name, body] of files) save(base.slice(1) + name, body);
cpSync(join(here, 'share'), join(out, 'share'), { recursive: true });

/** Share pictures keep a plain address: other apps remember it. */
const html = (page, path) => { if (!IMPORTS.test(page)) throw new Error(`${path} has no import list to take out`); return page.replace(`${IMPORTS.exec(page)[0]}`, '').replaceAll('/s/share/', '/share/').replaceAll('"/s/', `"${base}`); };
const all = { ...PAGES, '/404': notFound };
for (const [path, page] of Object.entries(all)) save(`${path === '/' ? 'index' : path.slice(1)}.html`, html(page(), path));
save('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
save('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(PAGES).map((p) => `<url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`);

/** Nothing goes out pointing at a page, a place on a page or a file that isn't there. */
const broken = [];
for (const path of Object.keys(all)) {
  const page = readFileSync(join(out, `${path === '/' ? 'index' : path.slice(1)}.html`), 'utf8');
  for (const [, to] of page.matchAll(/ (?:href|src|srcset|content)="((?:\/|#(?![0-9a-f]{6}")|https:\/\/roamnexus\.app)[^"]*)"/g)) {
    const [at, spot] = to.replace(SITE, '').split('#'), target = at || (to.startsWith('#') ? path : '/');
    if (all[target]) { if (spot && !new RegExp(`id="${spot}"`).test(all[target]())) broken.push(`${path} → ${to}`); } else if (!existsSync(join(out, target))) broken.push(`${path} → ${to}`);
  }
}
if (broken.length) throw new Error(`Broken links:\n${broken.join('\n')}`);
const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(`${Object.keys(PAGES).length} pages in apps/nexus/dist, files in ${base} (${kb([...files.values()].reduce((n, f) => n + f.length, 0))} in all, code ${kb([...files].filter(([n]) => /^[^/]*\.js$/.test(n)).reduce((n, [, f]) => n + f.length, 0))})`);
