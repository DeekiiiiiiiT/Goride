// Shows roamnexus.app on this computer: node apps/nexus/site/preview.mjs [port] [folder holding three]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { watch } from 'node:fs';

const here = fileURLToPath(new URL('.', import.meta.url));
const HTML = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
/** The pages are read again after each change to them. */
let pages = import('./pages.mjs'); watch(join(here, 'pages.mjs'), () => { pages = import(`./pages.mjs?${Date.now()}`).catch((e) => { console.error(e.message); return import('./pages.mjs'); }); });
const port = Number(process.argv[2] || 3050);
const three = process.argv[3] || join(here, '../../plug/node_modules/three');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };

createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replaceAll('\\', '/');
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  const { PAGES, PLANNED, draft, notFound } = await pages;
  if (PAGES[path]) { res.writeHead(200, HTML).end(PAGES[path]()); return; }
  if (PLANNED.includes(path)) { res.writeHead(200, HTML).end(draft(path)); return; }
  const file = path.startsWith('/three/') ? join(three, path.slice(7)) : path.startsWith('/s/') ? join(here, path.slice(3)) : null;
  try {
    if (!file) throw new Error('no such page');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404, HTML).end(file ? 'Not found' : notFound()); }
}).listen(port, () => console.log(`http://localhost:${port}`));
