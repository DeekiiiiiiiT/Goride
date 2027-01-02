#!/usr/bin/env node
/**
 * The test copy's own file storage (one per slot), on this computer only. Started and stopped by the test copy.
 * It answers the few storage calls the Roam Plug Partners server makes (store, look, delete) and shows the pictures to the
 * app. The live storage keys stay off, so a test photo can never reach the live one.
 *   node scripts/testcopy-files.mjs <port> <folder>
 */
import { createServer } from 'node:http';
import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { standInReader } from './testcopy-reader.mjs';

const port = Number(process.argv[2]);
const folder = resolve(process.argv[3] ?? '');
if (!port || !process.argv[3]) throw new Error('Usage: testcopy-files.mjs <port> <folder>');
const TYPES = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.pdf': 'application/pdf' };

// The checks can make it fail: POST /fail with a piece of a name ("all" for every file), POST /ok with the same to stop.
const broken = new Set();
/** The map background's files are the same for every slot: scripts/street-map-refresh.mjs puts them here. */
const MAPS = join(homedir(), '.roam-testcopy', 'maps');

/** As the live storage answers: the asked-for piece of a map file, kept by the phone because a file never changes. */
async function piece(file, range, done) {
  const size = (await stat(file).catch(() => null))?.size;
  if (!size) return done(404);
  if (file.endsWith('.json')) return done(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' }, await readFile(file));
  const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
  if (from === undefined || Number(from) >= size) return done(416);
  const start = Number(from), end = Math.min(Number(to), size - 1), bytes = Buffer.alloc(end - start + 1), f = await open(file);
  try { await f.read(bytes, 0, bytes.length, start); } finally { await f.close(); }
  return done(206, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Cache-Control': 'public, max-age=31536000, immutable', ETag: `"${size}"` }, bytes);
}

createServer(async (req, res) => {
  const done = (status, headers = {}, body = '') => { res.writeHead(status, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'range, content-type', 'Access-Control-Allow-Methods': 'GET, HEAD, PUT', ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (path === '/') return done(200, {}, 'ok');
    if (req.method === 'POST' && (path === '/fail' || path === '/ok')) {
      let word = '';
      for await (const p of req) word += p;
      if (path === '/fail') broken.add(word || 'all'); else broken.delete(word || 'all');
      return done(200);
    }
    if (path.startsWith('/reader/')) {
      const parts = [];
      for await (const p of req) parts.push(p);
      const [status, answer] = broken.has('reader') ? [503, {}] : standInReader(req.method, path, Buffer.concat(parts).toString('utf8'));
      return done(status, { 'Content-Type': 'application/json' }, JSON.stringify(answer));
    }
    if ([...broken].some((w) => w === 'all' || path.includes(w))) return done(500);
    const file = resolve(join(folder, path));
    if (!/^\/roam-(public|private)\/[\w\-/.]+$/.test(path) || path.includes('..') || !file.startsWith(folder)) return done(400);
    if (req.method === 'OPTIONS') return done(204);
    const map = /^\/roam-public\/maps\/([\w-]+\.(?:pmtiles|json))$/.exec(path)?.[1];
    if (map && req.method === 'GET') return piece(join(MAPS, map), req.headers.range, done);
    if (req.method === 'PUT') {
      const parts = [];
      for await (const p of req) parts.push(p);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, Buffer.concat(parts));
      return done(200);
    }
    if (req.method === 'DELETE') { await rm(file, { force: true }); return done(204); }
    if (req.method !== 'GET' && req.method !== 'HEAD') return done(405);
    const bytes = await readFile(file).catch(() => null);
    if (!bytes) return done(404);
    const type = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' };
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '') ?? [];
    if (from === undefined) return done(200, { ...type, 'Content-Length': bytes.length }, bytes);
    if (Number(from) >= bytes.length) return done(416);
    const part = bytes.subarray(Number(from), Number(to) + 1);
    return done(206, { ...type, 'Content-Length': part.length, 'Content-Range': `bytes ${from}-${Number(from) + part.length - 1}/${bytes.length}` }, part);
  } catch (e) {
    console.error(e);
    return done(500);
  }
}).listen(port, '127.0.0.1', () => console.log(`Test copy files on http://127.0.0.1:${port}`));
