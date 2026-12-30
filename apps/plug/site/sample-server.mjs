// Serves photo.html for take-pictures.mjs: node apps/plug/site/sample-server.mjs [port]. Not part of the website.
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, normalize } from 'node:path'; import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url)), pub = join(here, '../public'), three = join(here, '../node_modules/three'), port = Number(process.argv[2] || 3002);
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
createServer(async (q, r) => { let p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replaceAll('\\', '/'); if (p.includes('..')) { r.writeHead(400).end(); return; } if (p === '/') p = '/photo.html';
  const f = p.startsWith('/three/') ? join(three, p.slice(7)) : p.startsWith('/icons/') ? join(pub, p) : join(here, p);
  try { const b = await readFile(f); r.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b); } catch { r.writeHead(404).end('Not found'); } }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
