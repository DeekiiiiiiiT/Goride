// Shows the Roam Nexus sample while it is being designed: node apps/nexus/site/sample-server.mjs [port] [folder holding three]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const plug = join(here, '../../plug/site');
const port = Number(process.argv[2] || 3050);
const three = process.argv[3] || join(here, '../../plug/node_modules/three');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };

createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replaceAll('\\', '/');
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  if (path === '/') path = '/index.html';
  const file = path.startsWith('/three/') ? join(three, path.slice(7)) : path.startsWith('/plug/') ? join(plug, path.slice(6)) : join(here, path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
