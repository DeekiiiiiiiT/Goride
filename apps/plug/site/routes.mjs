/** Turns the published routes into the website's pages. Used by api/routes.mjs on the live site and by the local preview. */
import { esc, notFound, route, routes, SITE, trouble } from './pages.mjs';

const plain = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** The answer from /v1/all-routes as one list, each with its own address: "21-spanish-town-to-half-way-tree". */
export function toRoutes(data) {
  const list = [...(data?.buses ?? []).map((b) => ({ ...b, bus: true })), ...(data?.taxis ?? []).map((t) => ({ ...t, bus: false, number: '' }))].filter((r) => r.id && r.from && r.to);
  const rows = list.map((r) => ({ ...r, name: r.loop ? `${r.from}, and back round` : `${r.from} to ${r.to}`, slug: [r.bus ? plain(r.number) || 'bus' : 'taxi', plain(r.from), ...(r.loop ? ['and-back'] : ['to', plain(r.to)])].filter(Boolean).join('-') }));
  const times = new Map(); rows.forEach((r) => times.set(r.slug, (times.get(r.slug) ?? 0) + 1));
  return rows.map((r) => (times.get(r.slug) > 1 ? { ...r, slug: `${r.slug}-${plain(r.id).slice(0, 8)}` } : r));
}
const xml = (all) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/partners', '/get', '/help', ...(all.length ? ['/routes', ...all.map((r) => `/routes/${r.slug}`)] : [])].map((p) => `<url><loc>${esc(SITE + p)}</loc></url>`).join('\n')}\n</urlset>\n`;

const HTML = 'text/html; charset=utf-8', KEEP = 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400';
/** The answer for one address. `load` gives the published routes, or throws. */
export async function answer(path, load) {
  const page = path.replace(/\/+$/, '');
  let all; try { all = toRoutes(await load()); } catch (e) {
    console.error('routes:', e.message);
    // The other pages still belong in the list, but it isn't kept: the next ask tries again.
    if (page === '/sitemap.xml') return { status: 200, type: 'application/xml; charset=utf-8', cache: 'no-store', body: xml([]) };
    return { status: 503, type: HTML, cache: 'no-store', body: trouble() };
  }
  if (page === '/sitemap.xml') return { status: 200, type: 'application/xml; charset=utf-8', cache: KEEP, body: xml(all) };
  if (page === '/routes') return { status: 200, type: HTML, cache: KEEP, body: routes(all) };
  const one = page.startsWith('/routes/') ? all.find((r) => r.slug === page.slice(8)) : null;
  return one ? { status: 200, type: HTML, cache: KEEP, body: route(one) } : { status: 404, type: HTML, cache: 'public, max-age=0, s-maxage=60', body: notFound() };
}
/** Asks the server for the routes. */
export const loader = (base, key) => async () => {
  if (!base || !key) throw new Error('the server address is not set');
  const r = await fetch(`${base}/functions/v1/platform-catalog/v1/all-routes?country=JM`, { headers: { apikey: key, authorization: `Bearer ${key}`, 'x-roam-app': 'plug' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`the server answered ${r.status}`); return r.json();
};
