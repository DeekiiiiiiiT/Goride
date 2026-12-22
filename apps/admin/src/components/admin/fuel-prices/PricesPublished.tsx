// Prices › Published (plan §5.5). Look: Stitch "Fuel control room" prices_published (desktop table, phone cards).
// Filters live in the address (grade, conf, outdated, q, p) so a refresh or a shared link keeps them.
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Search, SlidersHorizontal, X } from "lucide-react";
import { ListSkeleton, LoadError, MoreMenu, NoMatch, SheetLayer, gradeLabel } from "../fuel-kit/FuelKit";
import { CONFIDENCE_WORD, GRADE_CHOICES, day, exportPublished, jmd, usePublished, type PublishedFilters, type PublishedRow } from "./pricesApi";
import "./pricesTabs.css";
import { PublishedPriceSheet } from "./PublishedPriceSheet";

const PAGE_SIZE = 25;
const EMPTY: PublishedFilters = { grade: "", confidence: "", outdated: true, q: "", page: 1 };
const GRADES = GRADE_CHOICES.filter((g) => g.v !== "unknown");
const CONF_CHOICES = [
  { v: "", l: "All" },
  { v: "high", l: "High" },
  { v: "medium", l: "Medium" },
  { v: "low", l: "Low" },
];
const URL_KEYS = ["grade", "conf", "outdated", "q", "p"];

function readUrl(): PublishedFilters {
  const q = new URLSearchParams(window.location.search);
  const grade = q.get("grade") || "";
  const conf = q.get("conf") || "";
  return {
    grade: GRADES.some((g) => g.v === grade) ? grade : "",
    confidence: CONF_CHOICES.some((c) => c.v === conf) ? conf : "",
    outdated: q.get("outdated") !== "0",
    q: q.get("q") || "",
    page: Math.max(1, Number(q.get("p")) || 1),
  };
}

function writeUrl(f: PublishedFilters | null) {
  const url = new URL(window.location.href);
  const q = url.searchParams;
  const set = (k: string, v: string | null) => (v ? q.set(k, v) : q.delete(k));
  if (!f) URL_KEYS.forEach((k) => q.delete(k));
  else {
    set("grade", f.grade);
    set("conf", f.confidence);
    set("outdated", f.outdated ? null : "0");
    set("q", f.q);
    set("p", f.page > 1 ? String(f.page) : null);
  }
  window.history.replaceState(window.history.state, "", `${url.pathname}?${q.toString()}${url.hash}`);
}

export function PricesPublished({ onOpenStation, onToast }: { onOpenStation: (placeId: string) => void; onToast: (m: string) => void }) {
  const start = useMemo(readUrl, []);
  const [filters, setFilters] = useState<PublishedFilters>(start);
  const [search, setSearch] = useState(start.q);
  const [open, setOpen] = useState<{ place: string; grade: string } | null>(null);
  const [sheet, setSheet] = useState(false);
  const list = usePublished(filters);
  const d = list.data;
  const rows = d?.items ?? [];
  const pageSize = d?.pageSize || PAGE_SIZE;
  const pages = d ? Math.max(1, Math.ceil((Number(d.total) || 0) / pageSize)) : 1;

  useEffect(() => writeUrl(filters), [filters]);
  useEffect(() => () => writeUrl(null), []);
  useEffect(() => {
    if (search.trim() === filters.q) return;
    const t = setTimeout(() => setFilters((f) => ({ ...f, q: search.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search, filters.q]);
  useEffect(() => {
    if (d && !list.isPlaceholderData && filters.page > pages) setFilters((f) => ({ ...f, page: pages }));
  }, [d, list.isPlaceholderData, filters.page, pages]);

  const update = (patch: Partial<PublishedFilters>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const reset = () => {
    setSearch("");
    setFilters(EMPTY);
  };
  const activeOnPhone = (filters.confidence ? 1 : 0) + (filters.outdated ? 0 : 1);
  const doExport = () => exportPublished(filters).catch((e: unknown) => onToast(e instanceof Error ? e.message : "Couldn't export. Nothing was changed."));

  const confSelect = (
    <label className="fd-pillselect" data-on={filters.confidence ? true : undefined}>
      <select value={filters.confidence} onChange={(e) => update({ confidence: e.target.value })} aria-label="Confidence">
        {CONF_CHOICES.map((c) => (
          <option key={c.v || "all"} value={c.v}>
            Confidence: {c.l}
          </option>
        ))}
      </select>
      <span aria-hidden>Confidence: {CONF_CHOICES.find((c) => c.v === filters.confidence)?.l ?? "All"}</span>
    </label>
  );
  const outdatedSwitch = (
    <button type="button" role="switch" aria-checked={filters.outdated} className="pt-switch" onClick={() => update({ outdated: !filters.outdated })}>
      <span className="pt-switch-track" aria-hidden />
      Show outdated
    </button>
  );

  return (
    <div className="space-y-4">
      <section className="fd-card fd-panel !p-4 md:!p-5 space-y-3 relative z-20" aria-label="Search and filters">
        <div className="flex flex-wrap items-center gap-3">
          <div className="pt-chips flex-1 min-w-0" role="group" aria-label="Grade">
            {GRADES.map((g) => (
              <button key={g.v || "all"} type="button" className="fd-chip" aria-pressed={filters.grade === g.v} onClick={() => update({ grade: g.v })}>
                {g.l}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 max-md:hidden">
            {confSelect}
            {outdatedSwitch}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="fd-search flex-1">
            <Search size={20} aria-hidden />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, brand or road" aria-label="Search published prices" />
            {search ? (
              <button type="button" className="fd-icon-btn !h-9 !w-9" aria-label="Clear search" onClick={() => setSearch("")}>
                <X size={16} />
              </button>
            ) : null}
          </label>
          <button type="button" className="fd-btn fd-btn-secondary max-md:hidden" onClick={() => void doExport()}>
            <Download size={18} aria-hidden /> Export CSV
          </button>
          <button type="button" className="fd-icon-btn md:hidden relative" aria-label="Filters" onClick={() => setSheet(true)}>
            <SlidersHorizontal size={20} />
            {activeOnPhone ? <span className="fd-dot-n">{activeOnPhone}</span> : null}
          </button>
          <div className="md:hidden">
            <MoreMenu items={[{ label: "Export CSV", onPick: () => void doExport() }]} />
          </div>
        </div>
      </section>

      {list.isError && !d ? (
        <LoadError what="published prices" onRetry={() => void list.refetch()} busy={list.isFetching} />
      ) : !d ? (
        <ListSkeleton label="Loading published prices" rows={5} />
      ) : rows.length === 0 ? (
        <NoMatch onReset={reset} what="published prices" />
      ) : (
        <>
          <section className="fd-card fd-panel !p-3 md:!p-5 max-lg:!bg-transparent max-lg:!border-0 max-lg:!shadow-none max-lg:!p-0" aria-label="Published prices">
            {list.isError ? (
              <p role="alert" className="mb-3 text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
                Couldn't refresh. Showing the last list.
              </p>
            ) : null}
            <div className="pt-pub-head" aria-hidden>
              <span>Station</span>
              <span>Parish</span>
              <span>Grade</span>
              <span>Price</span>
              <span>Confidence</span>
              <span>Reports</span>
              <span>Valid until</span>
              <span>State</span>
            </div>
            <ul className="pt-pub-list">
              {rows.map((r) => (
                <li key={`${r.place_id}-${r.grade}`}>
                  <PublishedRowButton r={r} onOpen={() => setOpen({ place: r.place_id, grade: r.grade })} />
                </li>
              ))}
            </ul>
          </section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm fd-muted">
              {(filters.page - 1) * pageSize + 1}–{(filters.page - 1) * pageSize + rows.length} of {d.total}
            </span>
            <div className="flex gap-2">
              <button type="button" className="fd-btn fd-btn-secondary" disabled={filters.page <= 1} onClick={() => update({ page: filters.page - 1 })}>
                <ChevronLeft size={18} /> Previous
              </button>
              <button type="button" className="fd-btn fd-btn-secondary" disabled={filters.page >= pages} onClick={() => update({ page: filters.page + 1 })}>
                Next <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </>
      )}

      <SheetLayer>
        {open ? <PublishedPriceSheet placeId={open.place} grade={open.grade} onClose={() => setOpen(null)} onOpenStation={onOpenStation} /> : null}
        {sheet ? (
          <FilterSheet
            filters={filters}
            onClose={() => setSheet(false)}
            onApply={(patch) => {
              update(patch);
              setSheet(false);
            }}
          />
        ) : null}
      </SheetLayer>
    </div>
  );
}

function StatePill({ r }: { r: PublishedRow }) {
  return r.outdated || !r.live ? (
    <span className="fd-pill pt-pill" data-tone="outdated">
      Outdated
    </span>
  ) : (
    <span className="fd-pill pt-pill" data-tone="live">
      Live
    </span>
  );
}

function ConfPill({ c }: { c: string | null }) {
  if (!c) return <span className="fd-muted">—</span>;
  return (
    <span className="fd-pill pt-pill" data-tone={c}>
      {CONFIDENCE_WORD[c] ?? c}
    </span>
  );
}

function PublishedRowButton({ r, onOpen }: { r: PublishedRow; onOpen: () => void }) {
  const reports = r.report_count ?? 0;
  return (
    <button type="button" className="pt-pub-row" data-outdated={r.outdated || !r.live || undefined} onClick={onOpen} aria-label={`${r.place_name}, ${gradeLabel(r.grade)}, ${jmd(r.price_per_litre)}`}>
      {/* Desktop: columns */}
      <span className="pt-pub-cols">
        <span className="min-w-0">
          <span className="block truncate text-[17px] font-semibold">{r.place_name}</span>
          {r.brand_name ? <span className="block truncate text-sm fd-muted">{r.brand_name}</span> : null}
        </span>
        <span className="fd-muted">{r.parish_name ?? "—"}</span>
        <span>{gradeLabel(r.grade)}</span>
        <span className="fd-num font-semibold tabular-nums text-[17px]">{jmd(r.price_per_litre)}</span>
        <span>
          <ConfPill c={r.confidence} />
        </span>
        <span className="tabular-nums">{r.report_count ?? "—"}</span>
        <span>{day(r.valid_until)}</span>
        <span>
          <StatePill r={r} />
        </span>
      </span>
      {/* Phone and tablet: a card */}
      <span className="pt-pub-card">
        <span className="block text-[17px] font-semibold leading-snug">
          {r.place_name}
          {r.parish_name ? <span className="font-normal fd-muted"> · {r.parish_name}</span> : null}
        </span>
        <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="pt-bigprice">{jmd(r.price_per_litre)}</span>
          {r.valid_until ? <span className="text-sm fd-muted">Until {day(r.valid_until)}</span> : null}
        </span>
        <span className="mt-2 flex flex-wrap gap-1.5">
          <StatePill r={r} />
          {r.confidence ? <ConfPill c={r.confidence} /> : null}
          <span className="fd-pill pt-pill" data-tone="plain">
            {gradeLabel(r.grade)}
          </span>
          <span className="fd-pill pt-pill" data-tone="plain">
            {reports} {reports === 1 ? "report" : "reports"}
          </span>
        </span>
      </span>
    </button>
  );
}

/** Phone: confidence and "Show outdated" in one bottom sheet. */
function FilterSheet({ filters, onClose, onApply }: { filters: PublishedFilters; onClose: () => void; onApply: (patch: Partial<PublishedFilters>) => void }) {
  const [confidence, setConfidence] = useState(filters.confidence);
  const [outdated, setOutdated] = useState(filters.outdated);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fd-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-label="Filters">
        <div className="fd-grabber md:hidden" aria-hidden />
        <div className="fd-sheet-head">
          <h2 className="flex-1 text-2xl font-extrabold fd-heading">Filters</h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="fd-sheet-body space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-lg font-bold">Confidence</legend>
            <div className="flex flex-wrap gap-2">
              {CONF_CHOICES.map((c) => (
                <button key={c.v || "all"} type="button" className="fd-chip" aria-pressed={confidence === c.v} onClick={() => setConfidence(c.v)}>
                  {c.l}
                </button>
              ))}
            </div>
          </fieldset>
          <button type="button" role="switch" aria-checked={outdated} className="pt-switch w-full justify-between !px-0" onClick={() => setOutdated((v) => !v)}>
            <span className="text-lg font-bold">Show outdated</span>
            <span className="pt-switch-track" aria-hidden />
          </button>
        </div>
        <div className="fd-sheet-foot">
          <button
            type="button"
            className="fd-btn fd-btn-secondary"
            onClick={() => {
              setConfidence("");
              setOutdated(true);
            }}
          >
            Reset
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => onApply({ confidence, outdated })}>
            Show prices
          </button>
        </div>
      </div>
    </div>
  );
}
