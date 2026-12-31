// Shows the built site the way it is served live, with the same security settings (vercel.json): node apps/nexus/site/serve-built.mjs [port]
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../dist/', import.meta.url)), port = Number(process.argv[2] || 3050), rules = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers.map((r) => [new RegExp(`^${r.source}$`), r.headers]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
const is = (f) => existsSync(f) && statSync(f).isFile();
createServer((req, res) => {
  let path; try { path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replaceAll('\\', '/'); } catch { res.writeHead(400).end(); return; }
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  if ((path.length > 1 && path.endsWith('/')) || path.endsWith('.html')) { res.writeHead(308, { location: path.replace(/(\/index)?\.html$|\/$/, '') || '/' }).end(); return; }
  const found = [path === '/' ? 'index.html' : path, `${path}.html`].map((f) => join(root, f)).find(is), file = found ?? join(root, '404.html'), type = TYPES[extname(file)] ?? 'application/octet-stream', small = /text|svg|xml|wasm|gltf/.test(type) && /gzip/.test(req.headers['accept-encoding'] ?? ''), body = readFileSync(file);
  const headers = { 'content-type': type, 'cache-control': 'public, max-age=0, must-revalidate', ...(small ? { 'content-encoding': 'gzip' } : {}) }; for (const [at, list] of rules) if (at.test(path)) for (const h of list) headers[h.key.toLowerCase()] = h.value;
  res.writeHead(found ? 200 : 404, headers).end(small ? gzipSync(body) : body);
}).listen(port, () => console.log(`http://localhost:${port}`));
