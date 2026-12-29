/**
 * What roamplug.app serves: the website, and Admin at /admin. Roam Plug itself is only in the phone apps (vite.phone.config.ts);
 * the default config still builds it for the test copy and localhost. See docs/plans/plug-website.md §9.
 *   pnpm --filter @roam/plug build:web && pnpm --filter @roam/plug preview:web
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { QRCodeSVG } from 'qrcode.react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defineConfig, loadEnv, mergeConfig, type Plugin, type UserConfig } from 'vite';
import { get, help, home, notFound, open, partners, password, SITE } from './site/pages.mjs';
import { answer, loader } from './site/routes.mjs';
import { plugConfig } from './vite.config';

const here = path.dirname(fileURLToPath(import.meta.url)), site = (f: string) => path.join(here, 'site', f);
const code = () => renderToStaticMarkup(createElement(QRCodeSVG, { value: `${SITE}/get`, size: 220, fgColor: '#0c1630', title: 'Scan to get Roam Plug' }));
const PAGES: Record<string, () => string> = {
  'index.html': home, 'partners/index.html': partners, 'get/index.html': () => get(code()), 'help/index.html': help,
  'open/index.html': () => open(code()), 'password/index.html': password, '404.html': notFound,
};
// /open, /password and /admin say "noindex" themselves, which a search engine can only read if it may look.
const ROBOTS = `User-agent: *\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`;
/** Lets Android open /open/… links in the app without asking. The print is Google Play's own for co.roam.plug, not the upload key's. */
const APP_LINKS = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'co.roam.plug', sha256_cert_fingerprints: ['DD:F0:B1:CE:36:9F:01:4A:14:02:F3:97:10:74:00:65:1F:F0:48:5F:9A:B4:71:AD:2D:3D:20:79:74:E3:CF:57'] } }];

/** Writes the pages, the style sheet, the pictures and the first script beside what vite builds. */
function pages(): Plugin {
  return {
    name: 'plug-website',
    generateBundle() {
      const put = (fileName: string, source: string | Uint8Array) => { this.emitFile({ type: 'asset', fileName, source }); };
      for (const [name, make] of Object.entries(PAGES)) put(name, make());
      put('robots.txt', ROBOTS); put('.well-known/assetlinks.json', JSON.stringify(APP_LINKS, null, 2)); put('s/site.css', readFileSync(site('site.css'), 'utf8')); put('s/first.js', readFileSync(site('first.js'), 'utf8'));
      for (const f of readdirSync(site('pictures'))) if (/\.(webp|jpg)$/.test(f)) put(`s/${f}`, readFileSync(site(`pictures/${f}`)));
    },
  };
}
/** The preview answers as the host does: vercel.json's headers and addresses, and a real "not found". */
function likeTheHost(env: Record<string, string>): Plugin {
  return {
    name: 'plug-website-host',
    configurePreviewServer(server) {
      const base = env.VITE_SUPABASE_URL, rules = JSON.parse(readFileSync(path.join(here, 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
      server.middlewares.use((req, res, next) => {
        const [at, search] = (req.url ?? '/').split('?'), dist = path.resolve(here, server.config.build.outDir);
        for (const r of rules.headers) if (new RegExp(`^${r.source}$`).test(at)) for (const h of r.headers) res.setHeader(h.key, h.value.replaceAll('https://*.supabase.co', new URL(base).origin));
        const file = (f: string, status = 200) => { res.statusCode = status; res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(readFileSync(path.join(dist, f))); };
        if (at.length > 1 && at.endsWith('/')) { res.statusCode = 308; res.setHeader('location', at.slice(0, -1).replace(/^\/+/, '/') + (search ? `?${search}` : '')); return void res.end(); }
        if (at === '/routes' || at.startsWith('/routes/') || at === '/sitemap.xml') {
          // PLUG_ROUTES_FILE: a saved answer, to look at the pages before the server has the new address.
          const saved = process.env.PLUG_ROUTES_FILE, load = saved ? async () => JSON.parse(readFileSync(saved, 'utf8')) as unknown : loader(base, env.VITE_SUPABASE_PUBLISHABLE_KEY);
          return void answer(at, load).then((r) => { res.statusCode = r.status; res.setHeader('content-type', r.type); res.setHeader('cache-control', r.cache); res.end(r.body); }, next);
        }
        if (at === '/admin' || at.startsWith('/admin/')) return file('admin.html');
        if (at === '/open' || at.startsWith('/open/')) return file('open/index.html');
        const page = `${at.slice(1)}${at === '/' ? '' : '/'}index.html`; if (page in PAGES) return file(page);
        if (/\.\w+$/.test(at)) { try { readFileSync(path.join(dist, path.normalize(decodeURIComponent(at)))); return next(); } catch { /* not a file of ours */ } }
        return file('404.html', 404);
      });
    },
  };
}

export default defineConfig((run) => {
  const env = { ...loadEnv(run.mode, path.resolve(here, '../fleet'), 'VITE_'), ...loadEnv(run.mode, here, 'VITE_') };
  // Admin and the website only: the app's own page is taken out of the list.
  const app = (plugConfig(false) as (r: typeof run) => UserConfig)(run); app.build!.rollupOptions = {};
  return mergeConfig(app, {
    plugins: [likeTheHost(env), pages()],
    build: {
      outDir: 'dist', chunkSizeWarningLimit: 900,
      rollupOptions: {
        input: { admin: path.join(here, 'admin.html'), site: site('site.js'), password: site('password.js') },
        output: { entryFileNames: (c: { name: string }) => (c.name === 'site' || c.name === 'password' ? 's/[name].js' : 'assets/[name]-[hash].js') },
      },
    },
  });
});
