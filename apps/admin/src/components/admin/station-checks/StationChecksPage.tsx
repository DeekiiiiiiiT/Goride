import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Fuel, Inbox, MapPin, RefreshCw, Receipt, SlidersHorizontal, X } from "lucide-react";
import { CheckSheet, StatusPill } from "./CheckSheet";
import { fetchStationChecks, retryReleases, type CheckWhy, type ResolveResult, type StationCheckRow } from "./stationChecksApi";
import { WHY_LABEL, WHY_ORDER, ageLabel, distanceLabel, releasedLine, sinceLabel, waitingLabel } from "./stationChecksFormat";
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

export function StationChecksPage() {
  const start = useMemo(readUrl, []);
  const [why, setWhy] = useState<CheckWhy | "">(start.why);
  const [sort, setSort] = useState<Sort>(start.sort);
  const [page, setPage] = useState(start.page);
  const [open, setOpen] = useState<string | null>(start.check);
  const [filters, setFilters] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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

  return (
    <div className="fd -m-4 lg:-m-8 p-4 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-[220px]">
            <p className="text-xs font-bold uppercase tracking-wider fd-muted">Fuel</p>
            <h1 className="text-3xl font-extrabold tracking-tight">Station checks</h1>
            <p className="mt-1 text-sm fd-muted">Fills and price reports wait here until Roam checks the station. Companies only see “Roam is reviewing”.</p>
          </div>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => query.refetch()} disabled={query.isFetching} aria-label="Refresh">
            <RefreshCw size={18} className={query.isFetching ? "animate-spin" : ""} />
            <span className="max-md:hidden">Refresh</span>
          </button>
        </header>

        <section className="fd-board p-5 grid grid-cols-2 md:grid-cols-4 gap-4" aria-label="Summary">
          <Tile icon={<Inbox size={18} />} label="Open" value={d ? String(d.counts.open) : "—"} />
          <Tile icon={<Clock size={18} />} label="Oldest" value={d?.counts.oldest ? ageLabel(d.counts.oldest) : "—"} />
          <Tile icon={<Fuel size={18} />} label="Fills waiting" value={d ? String(d.counts.fills) : "—"} />
          <Tile icon={<Receipt size={18} />} label="Reports waiting" value={d ? String(d.counts.reports) : "—"} />
        </section>

        {stuck > 0 ? (
          <div role="alert" className="fd-board flex flex-wrap items-center gap-3 p-4" style={{ borderColor: "var(--fd-danger)" }}>
            <AlertTriangle size={20} style={{ color: "var(--fd-danger)" }} />
            <p className="flex-1 min-w-[200px] text-sm font-semibold">
              {stuck === 1 ? "1 fill" : `${stuck} fills`} couldn't go back to {stuck === 1 ? "its company" : "their companies"} after Roam checked the station.
            </p>
            <button type="button" className="fd-btn fd-btn-primary" onClick={() => retry.mutate()} disabled={retry.isPending}>
              <RefreshCw size={18} className={retry.isPending ? "animate-spin" : ""} /> Try again
            </button>
          </div>
        ) : null}

        {/* Desktop/tablet: chips + sort. Phone: one Filter button opening a sheet. */}
        <div className="hidden md:flex flex-wrap items-center gap-2">
          <Chips why={why} counts={d?.counts.by_why} onPick={pickWhy} />
          <label className="ml-auto flex items-center gap-2 text-sm font-semibold">
            Sort
            <select className="!w-auto" value={sort} onChange={(e) => { setSort(e.target.value as Sort); setPage(1); }}>
              <option value="most_waiting">Most waiting first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>
        <div className="md:hidden flex items-center gap-2">
          <button type="button" className="fd-btn fd-btn-secondary flex-1" onClick={() => setFilters(true)}>
            <SlidersHorizontal size={18} /> Filter{why ? ` · ${WHY_LABEL[why]}` : ""}
          </button>
          {why ? (
            <button type="button" className="fd-btn fd-btn-secondary !px-3" aria-label="Clear filter" onClick={() => pickWhy("")}>
              <X size={18} />
            </button>
          ) : null}
        </div>

        {query.isError && !d ? (
          <div className="fd-card p-6 flex items-start gap-3" role="alert">
            <AlertTriangle style={{ color: "var(--fd-danger)" }} />
            <div>
              <p className="font-semibold">{(query.error as Error).message}</p>
              <button type="button" className="fd-btn fd-btn-secondary mt-3" onClick={() => query.refetch()}>Try again</button>
            </div>
          </div>
        ) : null}
        {query.isLoading ? <ListSkeleton /> : null}
        {d && d.rows.length === 0 ? (
          <div className="fd-card p-10 text-center">
            <MapPin className="mx-auto" size={32} style={{ color: "var(--fd-success)" }} />
            <p className="mt-3 text-lg font-bold">{why ? "No checks for this filter" : "No stations to check"}</p>
            <p className="text-sm fd-muted">{why ? "Try another filter." : "Every waiting fill matched a verified station."}</p>
            {why ? <button type="button" className="fd-btn fd-btn-secondary mt-4" onClick={() => pickWhy("")}>Show all</button> : null}
          </div>
        ) : null}

        {d && d.rows.length > 0 ? (
          <ul className="space-y-3" aria-label="Open station checks">
            {d.rows.map((r) => (
              <li key={r.id}>
                <CheckRow row={r} onOpen={() => setOpen(r.id)} />
              </li>
            ))}
          </ul>
        ) : null}

        {d && pages > 1 ? (
          <nav className="flex items-center justify-center gap-3" aria-label="Pages">
            <button type="button" className="fd-btn fd-btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft size={18} /></button>
            <span className="text-sm font-semibold">Page {page} of {pages}</span>
            <button type="button" className="fd-btn fd-btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight size={18} /></button>
          </nav>
        ) : null}
      </div>

      {filters ? (
        <>
          <div className="fd-overlay" onClick={() => setFilters(false)} aria-hidden />
          <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-label="Filter station checks">
            <div className="fd-sheet-body space-y-4">
              <h2 className="text-lg font-extrabold">Filter</h2>
              <div className="flex flex-wrap gap-2">
                <Chips why={why} counts={d?.counts.by_why} onPick={(w) => { pickWhy(w); }} />
              </div>
              <label className="block text-sm font-bold">
                Sort
                <select className="mt-1" value={sort} onChange={(e) => { setSort(e.target.value as Sort); setPage(1); }}>
                  <option value="most_waiting">Most waiting first</option>
                  <option value="oldest">Oldest first</option>
                </select>
              </label>
            </div>
            <footer className="fd-sheet-foot">
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => setFilters(false)}>Show results</button>
            </footer>
          </section>
        </>
      ) : null}

      {open ? <CheckSheet id={open} onClose={() => setOpen(null)} onDone={done} /> : null}
      {toast ? <div className="fd-toast" role="status">{toast}</div> : null}
    </div>
  );
}

function Tile({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div>
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-80">{icon}{label}</p>
      <p className="fd-num mt-1 text-3xl font-extrabold tabular-nums">{value}</p>
    </div>
  );
}

function Chips({ why, counts, onPick }: { why: CheckWhy | ""; counts?: Partial<Record<CheckWhy, number>>; onPick: (w: CheckWhy | "") => void }) {
  return (
    <>
      <button type="button" className="fd-chip" aria-pressed={why === ""} onClick={() => onPick("")}>All</button>
      {WHY_ORDER.map((w) => (
        <button key={w} type="button" className="fd-chip" aria-pressed={why === w} onClick={() => onPick(w)}>
          {WHY_LABEL[w]}{counts?.[w] ? ` · ${counts[w]}` : ""}
        </button>
      ))}
    </>
  );
}

function CheckRow({ row, onOpen }: { row: StationCheckRow; onOpen: () => void }) {
  const title = row.place_name || (row.nearest_name ? `Near ${row.nearest_name}` : row.lat != null ? `${row.lat.toFixed(4)}, ${row.lng?.toFixed(4)}` : "No location");
  return (
    <button type="button" className="fd-row p-4 flex flex-col md:flex-row md:items-center gap-3" onClick={onOpen}>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="fd-pill fd-pill-why">{WHY_LABEL[row.why]}</span>
          {row.hand_review ? <span className="fd-pill fd-pill-pending">Hand review</span> : null}
        </div>
        <p className="mt-1 font-bold truncate">{title}</p>
        <p className="text-sm fd-muted truncate">
          {row.nearest_name ? (
            <>
              Nearest: {row.nearest_name} · {distanceLabel(row.nearest_m)} <StatusPill status={row.nearest_status} />
            </>
          ) : (
            "No station within 1 km"
          )}
        </p>
      </div>
      <div className="grid grid-cols-3 md:flex md:items-center gap-3 md:gap-6 text-sm">
        <Stat label="Waiting" value={waitingLabel(row.fills, row.reports, row.pins)} />
        <Stat label="First seen" value={sinceLabel(row.first_seen)} />
        <Stat label="GPS" value={row.accuracy_m != null ? `± ${Math.round(row.accuracy_m)} m` : "—"} />
      </div>
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs fd-muted">{label}</p>
      <p className="font-semibold truncate">{value}</p>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3 animate-pulse" aria-label="Loading station checks">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-24 rounded-2xl" style={{ background: "var(--fd-raised)" }} />
      ))}
    </div>
  );
}
