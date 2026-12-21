import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CloudOff, Info, RefreshCw, SearchX, SlidersHorizontal, WifiOff, X } from "lucide-react";
import { CheckSheet } from "./CheckSheet";
import { FuelTabs } from "./FuelTabs";
import { fetchStationChecks, retryReleases, type CheckWhy, type ResolveResult, type StationCheckRow } from "./stationChecksApi";
import { WHY_LABEL, WHY_ORDER, ageLabel, checkTitle, distanceLabel, jamaicaDay, releasedLine } from "./stationChecksFormat";
import "./stationChecks.css";

type Sort = "most_waiting" | "oldest";

function readUrl() {
  const q = new URLSearchParams(window.location.search);
  const why = (q.get("why") || "") as CheckWhy | "";
  return {
    why: WHY_ORDER.includes(why as CheckWhy) ? why : "",
    sort: (q.get("sort") === "oldest" ? "oldest" : "most_waiting") as Sort,
    page: Math.max(1, Number(q.get("p")) || 1),
    check: q.get("check") || null,
  };
}

function writeUrl(s: { why: string; sort: Sort; page: number; check: string | null }) {
  const url = new URL(window.location.href);
  const q = url.searchParams;
  const set = (k: string, v: string | null) => (v ? q.set(k, v) : q.delete(k));
  set("why", s.why || null);
  set("sort", s.sort === "oldest" ? "oldest" : null);
  set("p", s.page > 1 ? String(s.page) : null);
  set("check", s.check);
  window.history.replaceState(window.history.state, "", `${url.pathname}?${q.toString()}`);
}

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

const timeOnly = (ms: number) => new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", hour: "numeric", minute: "2-digit" }).format(new Date(ms));

export function StationChecksPage({ onNavigate }: { onNavigate?: (page: string) => void } = {}) {
  const start = useMemo(readUrl, []);
  const [why, setWhy] = useState<CheckWhy | "">(start.why);
  const [sort, setSort] = useState<Sort>(start.sort);
  const [page, setPage] = useState(start.page);
  const [open, setOpen] = useState<string | null>(start.check);
  const [filters, setFilters] = useState(false);
  const [tip, setTip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const online = useOnline();

  useEffect(() => writeUrl({ why, sort, page, check: open }), [why, sort, page, open]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const query = useQuery({
    queryKey: ["station-checks", why, sort, page],
    queryFn: () => fetchStationChecks({ why, sort, page }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const d = query.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  // Closing the last check on the last page (or an old ?page= link) lands past the end: go to the last real page.
  useEffect(() => {
    if (d && !query.isPlaceholderData && page > pages) setPage(pages);
  }, [d, query.isPlaceholderData, page, pages]);

  const done = useCallback((r: ResolveResult) => {
    setOpen(null);
    setToast(releasedLine(r.fills, r.reports));
  }, []);

  // Fills Roam closed but that failed 8 times to go back to their company: one "Try again" for all.
  const retry = useMutation({
    networkMode: "always",
    mutationFn: retryReleases,
    onSuccess: (r) => {
      setToast(r.retried === 1 ? "Trying again for 1 fill." : `Trying again for ${r.retried} fills.`);
      void query.refetch();
    },
    onError: (e) => setToast(e instanceof Error ? e.message : "Couldn't try again. Nothing was changed."),
  });
  const stuck = d?.counts.stuck ?? 0;

  const pickWhy = (w: CheckWhy | "") => {
    setWhy(w);
    setPage(1);
  };
  const pickSort = (s: Sort) => {
    setSort(s);
    setPage(1);
  };

  const c = d?.counts;
  const top = Math.max(1, c?.open ?? 0, c?.fills ?? 0, c?.reports ?? 0);
  const oldestDays = c?.oldest ? (Date.now() - new Date(c.oldest).getTime()) / 86_400_000 : 0;
  const allCount = WHY_ORDER.reduce((n, w) => n + (c?.by_why?.[w] ?? 0), 0);
  const shownCount = why ? (c?.by_why?.[why] ?? 0) : allCount;

  return (
    <div className="fd fd-canvas -m-4 lg:-m-8 p-4 lg:p-8">
      <div className="fd-content mx-auto max-w-[1180px] space-y-5">
        {!online ? (
          <div className="fd-offline" role="status">
            <WifiOff size={18} aria-hidden />
            <p className="flex-1 text-sm font-semibold">
              You're offline{query.dataUpdatedAt ? ` · showing ${timeOnly(query.dataUpdatedAt)}` : ""}
            </p>
            <button type="button" className="fd-btn fd-btn-ghost !min-h-[36px] !px-4" onClick={() => query.refetch()}>
              Retry
            </button>
          </div>
        ) : null}

        <section className="fd-board" aria-label="Summary">
          <div className="fd-board-grid" aria-hidden />
          <div className="fd-board-glow" aria-hidden />
          <div className="relative z-10 flex flex-col gap-5 p-5 md:p-6">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <nav className="fd-crumbs" aria-label="Breadcrumb">
                  <button type="button" onClick={() => onNavigate?.("fuel-home")}>Fuel</button>
                  <ChevronRight size={14} aria-hidden />
                  <span aria-current="page">Station checks</span>
                </nav>
                <div className="mt-1 flex items-center gap-2">
                  <h1 className="text-3xl md:text-[34px] font-extrabold tracking-tight">Station checks</h1>
                  <button type="button" className="fd-info" aria-label="About station checks" aria-expanded={tip} onClick={() => setTip((v) => !v)}>
                    <Info size={16} />
                  </button>
                </div>
                {tip ? <p className="mt-2 max-w-xl text-sm fd-board-muted">Fills and price reports wait here until Roam checks the station. Companies only see “Roam is reviewing”.</p> : null}
              </div>
              <button type="button" className="fd-board-btn" onClick={() => query.refetch()} disabled={query.isFetching} aria-label="Refresh">
                <RefreshCw size={18} className={query.isFetching ? "animate-spin" : ""} />
              </button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-6">
              <Meter label="Open checks" value={c ? String(c.open) : "—"} fill={c ? c.open / top : 0} colour="#fbbf24" />
              <Meter label="Oldest" value={c?.oldest ? ageLabel(c.oldest) : "—"} fill={Math.min(1, oldestDays / 7)} colour="#fb7185" />
              <Meter label="Fills waiting" value={c ? String(c.fills) : "—"} fill={c ? c.fills / top : 0} colour="#2dd4bf" />
              <Meter label="Price reports waiting" value={c ? String(c.reports) : "—"} fill={c ? c.reports / top : 0} colour="#34d399" />
            </div>
          </div>
        </section>

        <FuelTabs current="fuel-station-checks" counts={c ? { "fuel-station-checks": c.open } : undefined} onNavigate={onNavigate} />

        {stuck > 0 ? (
          <div role="alert" className="fd-alert">
            <AlertTriangle size={20} aria-hidden />
            <p className="flex-1 min-w-[200px] text-sm font-semibold">
              {stuck === 1 ? "1 fill" : `${stuck} fills`} couldn't go back to {stuck === 1 ? "its company" : "their companies"} after Roam checked the station.
            </p>
            <button type="button" className="fd-btn fd-btn-primary" onClick={() => retry.mutate()} disabled={retry.isPending}>
              <RefreshCw size={18} className={retry.isPending ? "animate-spin" : ""} /> Try again
            </button>
          </div>
        ) : null}

        {/* Desktop/tablet: chips + sort in one glass bar. Phone: sort + one Filter button opening a sheet. */}
        <div className="fd-glass hidden md:flex items-center gap-4 rounded-2xl px-4 py-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <Chips why={why} counts={c?.by_why} all={allCount} onPick={pickWhy} />
          </div>
          <SortSelect sort={sort} onPick={pickSort} />
        </div>
        <div className="md:hidden flex items-center gap-2">
          <SortSelect sort={sort} onPick={pickSort} />
          {why ? (
            <button type="button" className="fd-chip !flex-1 min-w-0" aria-pressed="true" aria-label="Clear filter" onClick={() => pickWhy("")}>
              <span className="truncate">{WHY_LABEL[why]}</span> <X size={16} aria-hidden />
            </button>
          ) : (
            <span className="flex-1" />
          )}
          <button type="button" className="fd-icon-btn" aria-label={why ? `Filter · ${WHY_LABEL[why]}` : "Filter"} onClick={() => setFilters(true)}>
            <SlidersHorizontal size={20} />
          </button>
        </div>

        {query.isError && !d ? (
          <StateCard tone="danger" icon={<CloudOff size={28} />} title="Couldn't load station checks" text={(query.error as Error).message === "Couldn't load station checks" ? "Nothing was changed." : (query.error as Error).message}>
            <button type="button" className="fd-btn fd-btn-primary w-full max-w-sm" onClick={() => query.refetch()}>
              Try again
            </button>
          </StateCard>
        ) : null}
        {query.isLoading ? <ListSkeleton /> : null}
        {d && d.rows.length === 0 ? (
          why ? (
            <StateCard tone="muted" icon={<SearchX size={28} />} title="No checks match" text={`Nothing open for “${WHY_LABEL[why]}”.`}>
              <button type="button" className="fd-btn fd-btn-secondary w-full max-w-sm" onClick={() => pickWhy("")}>
                Reset filters
              </button>
            </StateCard>
          ) : (
            <StateCard tone="success" icon={<Check size={30} />} title="All clear" text="No stations to check." />
          )
        ) : null}

        {d && d.rows.length > 0 ? (
          <ul className="space-y-2" aria-label="Open station checks">
            {d.rows.map((r) => (
              <li key={r.id}>
                <CheckRow row={r} onOpen={() => setOpen(r.id)} />
              </li>
            ))}
          </ul>
        ) : null}

        {d && pages > 1 ? (
          <nav className="flex items-center justify-center gap-3" aria-label="Pages">
            <button type="button" className="fd-icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
              <ChevronLeft size={18} />
            </button>
            <span className="text-sm font-semibold">
              Page {page} of {pages}
            </span>
            <button type="button" className="fd-icon-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page">
              <ChevronRight size={18} />
            </button>
          </nav>
        ) : null}
      </div>

      {filters ? (
        <>
          <div className="fd-overlay" onClick={() => setFilters(false)} aria-hidden />
          <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-labelledby="fd-filter-title">
            <div className="fd-grabber" aria-hidden />
            <header className="flex items-center gap-3 px-6 pt-4 max-md:px-4">
              <h2 id="fd-filter-title" className="flex-1 text-2xl font-extrabold">
                Filters
              </h2>
              <button type="button" className="fd-icon-btn" aria-label="Close" onClick={() => setFilters(false)}>
                <X size={20} />
              </button>
            </header>
            <div className="fd-sheet-body space-y-5">
              <fieldset>
                <legend className="fd-label mb-2">Why</legend>
                <div className="flex flex-wrap gap-2">
                  <Chips why={why} counts={c?.by_why} all={allCount} onPick={pickWhy} />
                </div>
              </fieldset>
              <fieldset>
                <legend className="fd-label mb-2">Order</legend>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="fd-chip" aria-pressed={sort === "most_waiting"} onClick={() => pickSort("most_waiting")}>
                    Most waiting first
                  </button>
                  <button type="button" className="fd-chip" aria-pressed={sort === "oldest"} onClick={() => pickSort("oldest")}>
                    Oldest first
                  </button>
                </div>
              </fieldset>
            </div>
            <footer className="fd-sheet-foot">
              <button
                type="button"
                className="fd-btn fd-btn-secondary"
                onClick={() => {
                  pickWhy("");
                  pickSort("most_waiting");
                }}
              >
                Reset
              </button>
              <button type="button" className="fd-btn fd-btn-primary !flex-[2]" onClick={() => setFilters(false)}>
                Show {shownCount === 1 ? "1 check" : `${shownCount} checks`}
              </button>
            </footer>
          </section>
        </>
      ) : null}

      {open ? <CheckSheet id={open} onClose={() => setOpen(null)} onDone={done} onNavigate={onNavigate} /> : null}
      {toast ? (
        <div className="fd-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function Meter({ label, value, fill, colour }: { label: string; value: string; fill: number; colour: string }) {
  return (
    <div className="fd-meter">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="fd-num text-[26px] md:text-[30px] font-extrabold tabular-nums leading-tight">{value}</span>
        <span className="text-sm fd-board-muted">{label}</span>
      </div>
      <div className="fd-meter-track" aria-hidden>
        <div style={{ width: `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`, background: colour }} />
      </div>
    </div>
  );
}

function SortSelect({ sort, onPick }: { sort: Sort; onPick: (s: Sort) => void }) {
  return (
    <select className="fd-select-pill" aria-label="Sort" value={sort} onChange={(e) => onPick(e.target.value as Sort)}>
      <option value="most_waiting">Most waiting first</option>
      <option value="oldest">Oldest first</option>
    </select>
  );
}

function Chips({ why, counts, all, onPick }: { why: CheckWhy | ""; counts?: Partial<Record<CheckWhy, number>>; all: number; onPick: (w: CheckWhy | "") => void }) {
  return (
    <>
      <button type="button" className="fd-chip" aria-pressed={why === ""} onClick={() => onPick("")}>
        All{all ? <span className="fd-chip-n">{all}</span> : null}
      </button>
      {WHY_ORDER.map((w) => (
        <button key={w} type="button" className="fd-chip" aria-pressed={why === w} onClick={() => onPick(w)}>
          {WHY_LABEL[w]}
          {counts?.[w] ? <span className="fd-chip-n">{counts[w]}</span> : null}
        </button>
      ))}
    </>
  );
}

function rowPlace(row: StationCheckRow): string {
  if (row.place_name) return [row.place_address, row.place_parish].filter(Boolean).join(", ") || "No address yet";
  if (row.nearest_name) return [row.nearest_address, row.nearest_parish].filter(Boolean).join(", ") || `${distanceLabel(row.nearest_m)} from ${row.nearest_name}`;
  if (row.lat == null) return "No GPS spot";
  return "No station within 1 km";
}

function CheckRow({ row, onOpen }: { row: StationCheckRow; onOpen: () => void }) {
  return (
    <button type="button" className="fd-row" onClick={onOpen}>
      <span className="fd-dot max-md:hidden" data-why={row.why} aria-hidden />
      <MiniMap why={row.why} seed={row.id} hasSpot={row.lat != null} />
      <span className="flex-1 min-w-0 flex flex-col gap-1">
        <span className="fd-row-title truncate">{checkTitle(row)}</span>
        <span className="text-sm fd-muted truncate">{rowPlace(row)}</span>
        <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="fd-pill fd-pill-why" data-why={row.why}>
            {WHY_LABEL[row.why]}
            {row.nearest_m != null && row.why !== "no_station" ? ` · ${distanceLabel(row.nearest_m)}` : ""}
          </span>
          {row.fills ? <span className="fd-pill fd-pill-count">{row.fills === 1 ? "1 fill" : `${row.fills} fills`}</span> : null}
          {row.reports ? <span className="fd-pill fd-pill-count">{row.reports === 1 ? "1 price report" : `${row.reports} price reports`}</span> : null}
          {row.pins ? <span className="fd-pill fd-pill-count">{row.pins === 1 ? "1 pin" : `${row.pins} pins`}</span> : null}
          {row.accuracy_m != null ? <span className="fd-pill fd-pill-plain">GPS ± {Math.round(row.accuracy_m)} m</span> : null}
          {row.hand_review ? <span className="fd-pill fd-pill-pending">Hand review</span> : null}
        </span>
        <span className="md:hidden text-xs fd-muted">First seen {jamaicaDay(row.first_seen)}</span>
      </span>
      <span className="flex items-center gap-3 shrink-0">
        <span className="text-right max-md:hidden">
          <span className="block text-xs fd-muted">First seen</span>
          <span className="block text-sm font-semibold tabular-nums">{jamaicaDay(row.first_seen)}</span>
        </span>
        <span className="fd-chevron" aria-hidden>
          <ChevronRight size={20} />
        </span>
      </span>
    </button>
  );
}

/** A small drawn map (no tiles, no network): roads plus the spot, placed from the check id so rows look different. */
function MiniMap({ why, seed, hasSpot }: { why: CheckWhy; seed: string; hasSpot: boolean }) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const x = 30 + (h % 40);
  const y = 30 + ((h >> 8) % 40);
  return (
    <span className="fd-minimap" aria-hidden>
      <span className="fd-road fd-road-1" />
      <span className="fd-road fd-road-2" />
      <span className="fd-road fd-road-3" />
      {hasSpot ? <span className="fd-minipin" data-why={why} style={{ left: `${x}%`, top: `${y}%` }} /> : <span className="fd-minimap-none">?</span>}
    </span>
  );
}

function StateCard({ tone, icon, title, text, children }: { tone: "success" | "danger" | "muted"; icon: React.ReactNode; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="fd-state" role={tone === "danger" ? "alert" : undefined}>
      <span className="fd-state-icon" data-tone={tone}>
        {icon}
      </span>
      <p className="text-2xl font-extrabold fd-heading">{title}</p>
      <p className="fd-muted">{text}</p>
      {children ? <div className="mt-2 flex w-full justify-center">{children}</div> : null}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2" aria-label="Loading station checks">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="fd-glass rounded-2xl p-4 flex items-center gap-4 animate-pulse">
          <div className="h-[72px] w-[96px] rounded-xl max-md:hidden" style={{ background: "var(--fd-raised)" }} />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-1/2 rounded-full" style={{ background: "var(--fd-raised)" }} />
            <div className="h-3 w-1/3 rounded-full" style={{ background: "var(--fd-raised)" }} />
            <div className="h-3 w-1/4 rounded-full" style={{ background: "var(--fd-raised)" }} />
          </div>
          <div className="h-10 w-10 rounded-full" style={{ background: "var(--fd-raised)" }} />
        </div>
      ))}
    </div>
  );
}
