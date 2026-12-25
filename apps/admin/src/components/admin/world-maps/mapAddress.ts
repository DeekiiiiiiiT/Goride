const LEVEL: Record<string, string> = { "world-parishes": "1", "world-towns": "2", "world-communities": "3" };

/** Old map pages (Parishes, Towns, Communities, Data quality) now live inside the one Map page. */
export function mapAddress(page: string, params: Record<string, string> = {}): { page: string; params: Record<string, string> } | null {
  if (page === "world-quality") return { page: "world-jamaica", params: { view: "checks" } };
  const level = LEVEL[page];
  if (!level) return null;
  if (params.area) return { page: "world-jamaica", params: { edit: params.area } };
  return { page: "world-jamaica", params: { view: "list", level, ...(params.drafts === "1" ? { draft: "1" } : {}) } };
}

/** Rewrites an old bookmark before the page opens. */
export function repairMapAddress(): void {
  const url = new URL(window.location.href);
  const next = mapAddress(url.searchParams.get("page") || "", Object.fromEntries(url.searchParams));
  if (next) window.history.replaceState(window.history.state, "", `${url.pathname}?${new URLSearchParams({ page: next.page, ...next.params })}`);
}
