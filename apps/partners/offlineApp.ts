import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/** Writes `sw.js` after a build: the file that lets the app open without a connection. Screens nobody can use offline (Roam's own, stock lists) are left out. */
const NOT_KEPT = /(^|\/)(admin|loadList|stockFile|excel)-/;

export function offlineApp(): Plugin {
  return {
    name: 'partners-offline-app', apply: 'build', enforce: 'post',
    generateBundle(_o, bundle) {
      const files = Object.keys(bundle).filter((f) => /\.(js|css|wasm)$/.test(f) && !NOT_KEPT.test(f)).sort().map((f) => `/${f}`);
      const text = WORKER.replace('__FILES__', () => JSON.stringify([...files, '/icons/icon.svg', '/manifest.webmanifest']));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: text.replace('__VERSION__', () => createHash('sha256').update(text).digest('hex').slice(0, 12)) });
    },
  };
}

/** Never keeps an answer from the server or a photo: only this site's own files and its letters and icons. */
const WORKER = String.raw`const NAME = 'partners-app-__VERSION__';
const FILES = __FILES__;
const isPage = (r) => (r.headers.get('content-type') || '').includes('text/html');

async function keepLetters(cache, html) {
  for (const [, link] of html.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/g)) {
    const url = link.replace(/&amp;/g, '&'); const res = await fetch(url); if (!res.ok) continue;
    const css = await res.clone().text(); await cache.put(url, res);
    // Each alphabet has its own file; the app writes in the Latin one. The icons have no alphabet.
    const parts = css.split('/*'); const latin = parts.filter((p) => p.startsWith(' latin */')); const wanted = latin.length ? latin : parts;
    const fonts = new Set(wanted.join('').match(/https:\/\/fonts\.gstatic\.com\/[^)"']+/g) || []);
    await Promise.all([...fonts].map(async (f) => { if (!(await caches.match(f))) { const r = await fetch(f); if (r.ok) await cache.put(f, r); } }));
  }
}
async function install() {
  const cache = await caches.open(NAME);
  const page = await fetch('/', { cache: 'reload' }); if (!page.ok || !isPage(page)) throw new Error('no page');
  const html = await page.clone().text();
  // A newer version went live in between: its files aren't these, so the next visit tries again.
  for (const [, f] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) if (!FILES.includes(f)) throw new Error('another version');
  await Promise.all(FILES.map(async (f) => {
    const had = f.startsWith('/assets/') ? await caches.match(f) : null; if (had) { await cache.put(f, had); return; }
    const r = await fetch(f, { cache: 'reload' }); if (!r.ok || isPage(r)) throw new Error('missing ' + f); await cache.put(f, r);
  }));
  await cache.put('/', page);
  await keepLetters(cache, html).catch(() => undefined);
  await self.skipWaiting();
}
async function activate() {
  // The version before stays too: a page that's still open can ask for its files.
  const old = (await caches.keys()).filter((k) => k.startsWith('partners-app-') && k !== NAME);
  await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
  await self.clients.claim();
}
/** The internet first, so a new version is never held back; the kept page when there's no answer. */
async function openPage(request) {
  const kept = (await (await caches.open(NAME)).match('/')) || (await caches.match('/'));
  if (!kept) return fetch(request);
  let timer; const late = new Promise((done) => { timer = setTimeout(() => done(null), 4000); });
  try { const r = await Promise.race([fetch(request), late]); return r && r.status < 500 ? r : kept; } catch { return kept; } finally { clearTimeout(timer); }
}
async function openFile(request) {
  const kept = await caches.match(request.url); if (kept) return kept;
  const r = await fetch(request);
  // A missing file is answered with the app's page: never kept in its place.
  if (r.ok && r.type !== 'opaque' && !isPage(r)) { const copy = r.clone(); await (await caches.open(NAME)).put(request.url, copy).catch(() => undefined); }
  return r;
}
self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => e.waitUntil(activate()));
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return; const u = new URL(r.url); const mine = u.origin === self.location.origin;
  if (mine && r.mode === 'navigate') e.respondWith(openPage(r));
  else if ((mine && (u.pathname.startsWith('/assets/') || u.pathname.startsWith('/icons/') || u.pathname === '/manifest.webmanifest')) || u.host === 'fonts.gstatic.com' || u.host === 'fonts.googleapis.com') e.respondWith(openFile(r));
});
`;
