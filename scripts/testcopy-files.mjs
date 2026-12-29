#!/usr/bin/env node
/**
 * The test copy's own file storage (one per slot), on this computer only. Started and stopped by the test copy.
 * It answers the few storage calls the Roam Plug Partners server makes (store, look, delete) and shows the pictures to the
 * app. The live storage keys stay off, so a test photo can never reach the live one.
 *   node scripts/testcopy-files.mjs <port> <folder>
 */
import { createServer } from 'node:http';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';

const port = Number(process.argv[2]);
const folder = resolve(process.argv[3] ?? '');
if (!port || !process.argv[3]) throw new Error('Usage: testcopy-files.mjs <port> <folder>');
const TYPES = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif' };

// The checks can make it fail: POST /fail with a piece of a name ("all" for every file), POST /ok with the same to stop.
const broken = new Set();

createServer(async (req, res) => {
  const done = (status, headers = {}, body = '') => { res.writeHead(status, { 'Access-Control-Allow-Origin': '*', ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (path === '/') return done(200, {}, 'ok');
    if (req.method === 'POST' && (path === '/fail' || path === '/ok')) {
      let word = '';
      for await (const p of req) word += p;
      if (path === '/fail') broken.add(word || 'all'); else broken.delete(word || 'all');
      return done(200);
    }
    if ([...broken].some((w) => w === 'all' || path.includes(w))) return done(500);
    const file = resolve(join(folder, path));
    if (!/^\/roam-(public|private)\/[\w\-/.]+$/.test(path) || path.includes('..') || !file.startsWith(folder)) return done(400);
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
    return done(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': bytes.length, 'Cache-Control': 'no-store' }, bytes);
  } catch (e) {
    console.error(e);
    return done(500);
  }
}).listen(port, '127.0.0.1', () => console.log(`Test copy files on http://127.0.0.1:${port}`));
