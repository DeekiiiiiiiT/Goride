/** The website's pages without a browser: addresses, escaping, and what each address answers. The browser's side: e2e/website-pages.spec.ts. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as pages from './pages.mjs';
import { answer, toRoutes } from './routes.mjs';
import handler from '../api/routes.mjs';

const line = [[18.1, -76.9], [18, -76.8]];
const bus = (o = {}) => ({ id: 'aaaa1111-0000.ab', number: '21', kind: 'city', from: 'Spanish Town', to: 'Half Way Tree', loop: false, currency: 'JMD', fare: 100, card: false, line, ...o });
const taxi = (o = {}) => ({ id: 'bbbb2222-0000.ab', kind: 'Taxi', from: 'Spanish Town', to: 'Magil Palms', currency: 'JMD', fare: 250, line, ...o });
const ask = (path: string, data: unknown = { buses: [bus()], taxis: [taxi()] }) => answer(path, async () => data);

describe('route addresses', () => {
  it('reads like the route, and never clashes', () => {
    const slugs = toRoutes({ buses: [bus(), bus({ id: 'cccc3333-0000.ab' }), bus({ number: '53Ex', from: 'Above Rocks', to: 'Victoria Parade (Downtown)' }), bus({ number: '7', from: 'Santa Cruz', to: 'Santa Cruz', loop: true })], taxis: [taxi()] }).map((r) => r.slug);
    expect(slugs).toEqual(['21-spanish-town-to-half-way-tree-aaaa1111', '21-spanish-town-to-half-way-tree-cccc3333', '53ex-above-rocks-to-victoria-parade-downtown', '7-santa-cruz-and-back', 'taxi-spanish-town-to-magil-palms']);
  });
  it('leaves out a route with no ends, and takes an empty answer', () => { expect(toRoutes({ buses: [bus({ to: '' })] })).toEqual([]); expect(toRoutes(null)).toEqual([]); });
});
describe('what each address answers', () => {
  it('the list, one route, the map for search engines', async () => {
    const all = await ask('/routes'); expect([all.status, all.cache.includes('s-maxage')]).toEqual([200, true]); expect(all.body).toContain('href="/routes/21-spanish-town-to-half-way-tree"');
    const one = await ask('/routes/21-spanish-town-to-half-way-tree'); expect(one.status).toBe(200); expect(one.body).toContain('<title>21 bus: Spanish Town to Half Way Tree | Roam Plug</title>'); expect(one.body).toContain('J$100'); expect(one.body).toContain('<svg class="shape"');
    const map = await ask('/sitemap.xml'); expect(map.body).toContain('<loc>https://roamplug.app/routes/taxi-spanish-town-to-magil-palms</loc>'); expect(map.body).not.toMatch(/open|password|admin/);
  });
  it('a route that is gone is a real "not found"', async () => { const r = await ask('/routes/99-nowhere'); expect(r.status).toBe(404); expect(r.body).toContain("isn't on the map"); });
  it('says so when the server is down, and keeps nothing', async () => {
    const down = () => Promise.reject(new Error('down'));
    const r = await answer('/routes', down); expect([r.status, r.cache]).toEqual([503, 'no-store']); expect(r.body).toContain("Couldn't load the routes");
    const map = await answer('/sitemap.xml', down); expect([map.status, map.cache, map.body.includes('/partners'), map.body.includes('/routes')]).toEqual([200, 'no-store', true, false]);
  });
  it('words for each kind', async () => {
    expect((await ask('/routes/taxi-spanish-town-to-magil-palms')).body).toContain('Usual fare');
    expect((await ask('/routes/21-spanish-town-to-half-way-tree', { buses: [bus({ kind: 'premium', card: true, fare: 1490 })] })).body).toMatch(/J\$1,490<\/strong><span>Fare, with a SmartFare card/);
    const none = (await ask('/routes/21-spanish-town-to-half-way-tree', { buses: [bus({ fare: null, line: [] })] })).body; expect(none).not.toContain('J$'); expect(none).not.toContain('class="shape"');
  });
  it('a name can never become part of the page', async () => {
    const bad = '<img src=x onerror=alert(1)>"', r = toRoutes({ buses: [bus({ from: bad, number: '<b>1' })] })[0];
    for (const html of [pages.routes([r]), pages.route(r)]) { expect(html).not.toContain('<img src=x'); expect(html).not.toContain('<b>1'); expect(html).not.toMatch(/<\/script><img/); }
  });
});
describe('the host\'s side (api/routes.mjs)', () => {
  it('vercel.json has only patterns the host takes: no group starting with "?"', () => { const { headers, rewrites } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')); for (const { source } of [...headers, ...rewrites]) expect(source).not.toMatch(/(^|[^(])\(\?/); });
  const call = async (req: object) => { const out = { statusCode: 0, body: undefined as string | undefined, head: {} as Record<string, string>, setHeader(k: string, v: string) { this.head[k] = v; }, end(b?: string) { this.body = b; } }; await handler({ method: 'GET', ...req }, out); return out; };
  it('answers by the page the host names, or by the address, and once for many', async () => {
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co'; process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'k'; const ask = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ buses: [bus()], taxis: [] }));
    const slug = '21-spanish-town-to-half-way-tree';
    for (const req of [{ url: `/api/routes?page=routes/${slug}`, query: { page: `routes/${slug}` } }, { url: `/api/routes?page=routes%2F${slug}` }, { url: `/routes/${slug}` }]) { const r = await call(req); expect([r.statusCode, r.body?.includes('Half Way Tree')]).toEqual([200, true]); }
    expect((await call({ url: '/routes/x', query: { page: 'routes/gone' } })).statusCode).toBe(404); expect((await call({ url: '/sitemap.xml' })).head['content-type']).toContain('xml'); expect((await call({ method: 'HEAD', url: '/routes' })).body).toBeUndefined(); expect(ask).toHaveBeenCalledTimes(1);
    // An older list still answers while the server is down.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 400_000); ask.mockRejectedValue(new Error('down')); expect((await call({ url: '/routes' })).statusCode).toBe(200); expect(ask).toHaveBeenCalledTimes(2); clock.mockRestore(); ask.mockRestore();
  });
});
describe('the rules every page keeps (docs/plans/plug-website.md §7)', () => {
  const made: Record<string, string> = { home: pages.home(), partners: pages.partners(), get: pages.get('<svg></svg>'), help: pages.help(), open: pages.open('<svg></svg>'), password: pages.password(), lost: pages.notFound() };
  it.each(Object.entries(made))('%s', (_name, html) => {
    expect(html.match(/<h1/g)).toHaveLength(1); expect(html).toMatch(/<title>[^<]+<\/title>/); expect(html).toMatch(/name="description" content="[^"]+"/);
    expect(html).not.toMatch(/open in (your )?browser|app store|apps\.apple\.com|wa\.me|mailto:|not confirmed|database/i);
    expect(html.match(/play\.google\.com[^"]*"><svg/g)?.length ?? 0).toBeLessThanOrEqual(1);
    for (const [img] of html.matchAll(/<img [^>]*>/g)) expect(img).toMatch(/ alt="/);
  });
  it('open, password and not found stay out of search', () => { for (const k of ['open', 'password', 'lost']) expect(made[k]).toContain('noindex'); for (const k of ['home', 'partners', 'get', 'help']) { expect(made[k]).not.toContain('noindex'); expect(made[k]).toContain('rel="canonical"'); } });
});
