/** roamplug.app/routes, /routes/<name> and /sitemap.xml, always from what's published now. The host keeps each answer for ten minutes. */
import { answer, loader } from '../site/routes.mjs';
let kept = null, at = 0;
async function load() {
  if (kept && Date.now() - at < 300_000) return kept;
  // When the server can't answer, the last good list is better than none. It's asked again in half a minute.
  try { kept = await loader(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_PUBLISHABLE_KEY)(); at = Date.now(); } catch (e) { if (!kept) throw e; console.error('routes, kept the last list:', e.message); at = Date.now() - 270_000; }
  return kept;
}
export default async function handler(req, res) {
  const url = new URL(req.url, 'https://roamplug.app'), page = req.query?.page ?? url.searchParams.get('page');
  const r = await answer(typeof page === 'string' ? `/${page}` : url.pathname, load);
  res.statusCode = r.status; res.setHeader('content-type', r.type); res.setHeader('cache-control', r.cache); res.end(req.method === 'HEAD' ? undefined : r.body);
}
