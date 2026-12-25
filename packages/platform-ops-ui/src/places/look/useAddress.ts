import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Filters and the open item live in the page address, so Back, Refresh and a shared link work.
 * `openKey` is the item: opening one can be undone with Back. Changing a filter goes back to page 1 when there is a "p".
 */
export function useAddress(empty: Record<string, string>, openKey: string) {
  const start = useRef(empty).current;
  const read = () => { const params = new URLSearchParams(window.location.search); return Object.fromEntries(Object.entries(start).map(([key, value]) => [key, params.get(key) || value])); };
  const [filters, setFilters] = useState(read);
  const now = useRef(filters);
  now.current = filters;
  const opened = useRef(false);
  useEffect(() => {
    const back = () => { opened.current = false; setFilters(read()); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const go = useCallback((partial: Record<string, string>, push = false) => {
    const next = { ...now.current, ...partial };
    if ("p" in start && !("p" in partial) && !(openKey in partial)) next.p = start.p;
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(next)) if (value && value !== start[key]) url.searchParams.set(key, value); else url.searchParams.delete(key);
    window.history[push ? "pushState" : "replaceState"](window.history.state, "", `${url.pathname}${url.search}`);
    now.current = next;
    if (openKey in partial && !partial[openKey]) opened.current = false;
    setFilters(next);
  }, [openKey, start]);
  const open = useCallback((id: string) => { const first = !now.current[openKey]; go({ [openKey]: id }, first); if (first) opened.current = true; }, [go, openKey]);
  const close = useCallback(() => { if (opened.current) { opened.current = false; window.history.back(); } else go({ [openKey]: "" }); }, [go, openKey]);
  return { filters, go, open, close };
}
