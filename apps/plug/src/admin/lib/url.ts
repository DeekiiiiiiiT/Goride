import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

/** A page's own pop-ups live in the browser's history, so Back closes them. */
export function useSheet() {
  const loc = useLocation(); const nav = useNavigate();
  return { sheet: (loc.state as { sheet?: string } | null)?.sheet ?? null, open: (sheet: string) => nav(loc.pathname + loc.search, { state: { sheet } }), close: () => {
    if (!(window.history.state?.usr as { sheet?: string } | null)?.sheet) return;
    // Filters picked in the pop-up are in this step's address: they go with it to the page underneath.
    const { pathname, search } = window.location; window.addEventListener('popstate', () => { if (window.location.pathname === pathname && window.location.search !== search) nav({ pathname: loc.pathname, search }, { replace: true }); }, { once: true });
    nav(-1);
  } };
}
/** Search words and filters live in the address: Back and Refresh keep them. */
export function useFilters() {
  const [p, setP] = useSearchParams();
  return [p, (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true, state: window.history.state?.usr }); }] as const;
}
