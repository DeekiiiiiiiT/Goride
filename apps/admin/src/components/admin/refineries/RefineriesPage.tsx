// Fuel › Refineries (plan §5.6, §14 S5). Look: Stitch "Fuel control room" refineries (desktop + phone).
// Refinery cards on the board, one main button (Enter week's prices), the syncs behind ⋯, then the
// price board, trend, products and units, sync health and weekly history. Real states only.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Factory, Plus, SquarePen } from "lucide-react";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { useAuth } from "../../auth/AuthContext";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { FuelBoard, FuelPage, ListSkeleton, LoadError, MoreMenu, OfflineBar, StateCard, Toast, useOnline } from "../fuel-kit/FuelKit";
import { PriceBoard } from "./PriceBoard";
import { ProductsUnitsTable } from "./ProductsUnitsTable";
import { EnterPricesSheet, RefineryFormSheet, SyncSheet } from "./RefinerySheets";
import { RefineryTrendChart, rangeStart, type TrendRange } from "./RefineryTrendChart";
import { SyncHealthCard } from "./SyncHealthCard";
import { WeeklyHistoryTable } from "./WeeklyHistoryTable";
import { refineriesApi, type RefineryCard } from "./refineriesApi";
import { formatSynced, formatWeek } from "./refineryFormat";
import "./refineries.css";
import { useRefineryBoard, useRefineryHistory, useRefineryList, useRefineryRuns, useRefinerySeries } from "./useRefineries";

const RANGES: TrendRange[] = ["12w", "26w", "52w", "5y", "All"];

function readQuery() {
  const params = new URLSearchParams(window.location.search);
  const range = params.get("range") || "";
  return {
    refinery: params.get("refinery") || "",
    week: params.get("week") || "",
    range: RANGES.includes(range as TrendRange) ? (range as TrendRange) : "",
    year: params.get("year") || "",
  };
}

function writeQuery(next: { refinery: string; week: string; range: string; year: string }) {
  const url = new URL(window.location.href);
  url.searchParams.set("page", "fuel-prices");
  const set = (key: string, value: string) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
  set("refinery", next.refinery);
  set("week", next.week);
  set("range", next.range);
  set("year", next.year);
  window.history.replaceState({ page: "fuel-prices" }, "", `${url.pathname}${url.search}`);
}

const FRESH_TONE: Record<string, string> = { Current: "current", Due: "due", Late: "late" };

function RefineryTile({ r, on, onPick }: { r: RefineryCard; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className="rf-card" aria-pressed={on} onClick={onPick}>
      <span className="flex flex-wrap items-center gap-2">
        <span className="rf-card-name">{r.name}</span>
        {r.is_benchmark ? (
          <span className="rf-tag" data-tone="bench">
            Benchmark
          </span>
        ) : null}
        {r.status !== "active" ? (
          <span className="rf-tag" data-tone="muted">
            {r.status === "planned" ? "Planned" : "Closed"}
          </span>
        ) : r.freshness ? (
          <span className="rf-tag" data-tone={FRESH_TONE[r.freshness]}>
            {r.freshness}
          </span>
        ) : null}
      </span>
      <span className="rf-card-line">{r.latest_week ? `Week of ${formatWeek(r.latest_week, false)}` : "No prices yet"}</span>
      <span className="rf-card-sub">{r.synced_at ? `Last sync ${formatSynced(r.synced_at)}` : r.source_kind === "manual" ? "Entered by hand" : "Not synced yet"}</span>
    </button>
  );
}

export function RefineriesPage({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const { role } = useAuth();
  const canWrite = dominionCan(role, "catalog.write");
  const client = useQueryClient();
  const online = useOnline();
  const initial = useMemo(readQuery, []);
  const list = useRefineryList();
  const [slug, setSlug] = useState(initial.refinery);
  const [week, setWeek] = useState(initial.week);
  const [range, setRange] = useState<TrendRange>((): TrendRange => (initial.range as TrendRange) || (window.matchMedia("(max-width: 767px)").matches ? "12w" : "52w"));
  const [year, setYear] = useState<number | null>(initial.year ? Number(initial.year) : null);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const [sheet, setSheet] = useState<null | "add" | "edit" | "prices" | "year" | "month" | "all">(null);
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const history$ = useRef<HTMLElement>(null);

  const refineries = list.data?.refineries ?? [];
  const selected = refineries.find((r) => r.slug === slug) ?? list.data?.benchmark ?? refineries[0];
  const activeSlug = selected?.slug ?? "";
  const board = useRefineryBoard(activeSlug, week);
  const products = board.data?.products ?? [];
  const motor = products.filter((p) => p.boardGroup === "motor").map((p) => p.code);
  const chosen = picked.length ? picked : motor;
  const seriesCodes = compare ? chosen.slice(0, 1) : chosen;
  const latest = board.data?.week ?? selected?.latest_week ?? null;
  const series = useRefinerySeries(activeSlug, seriesCodes, rangeStart(range, latest), board.data?.week ?? null, compare);
  const history = useRefineryHistory(activeSlug, year, page);
  const runs = useRefineryRuns(activeSlug);

  useEffect(() => {
    writeQuery({ refinery: slug ? activeSlug : "", week, range, year: year ? String(year) : "" });
  }, [slug, activeSlug, week, range, year]);

  function refresh() {
    for (const key of ["refineries", "refinery-board", "refinery-series", "refinery-history", "refinery-runs", "refinery-versions"]) {
      void client.invalidateQueries({ queryKey: [key] });
    }
  }

  async function sync(mode: "latest" | "year" | "month" | "all", extra?: { year?: number; month?: number }) {
    if (!activeSlug) return;
    await refineriesApi.sync(activeSlug, { mode, ...extra });
    refresh();
    setToast(mode === "all" ? "Full archive synced." : "Sync finished.");
  }

  async function syncLatest() {
    setSyncing(true);
    try {
      await sync("latest");
    } catch (e) {
      setToast(e instanceof Error && !/^Request failed/.test(e.message) ? e.message : "Couldn't sync. Nothing was changed.");
    } finally {
      setSyncing(false);
    }
  }

  function pickRefinery(next: string) {
    setSlug(next);
    setWeek("");
    setPage(1);
    setPicked([]);
    setCompare(false);
  }

  const automatic = selected?.source_kind === "petrojam_html";
  const menu = canWrite && selected
    ? [
        { label: "Edit refinery", onPick: () => setSheet("edit") },
        { label: syncing ? "Syncing…" : "Sync now", onPick: () => void syncLatest(), hidden: !automatic },
        { label: "Sync a year…", onPick: () => setSheet("year"), hidden: !automatic },
        { label: "Sync a month…", onPick: () => setSheet("month"), hidden: !automatic },
        { label: "Sync full archive…", onPick: () => setSheet("all"), hidden: !automatic },
      ]
    : [];
  const enter = canWrite && selected && board.data ? () => setSheet("prices") : null;

  return (
    <FuelPage wide>
      {!online ? <OfflineBar updatedAt={list.dataUpdatedAt} onRetry={refresh} /> : null}
      <FuelBoard
        crumbs={[{ label: "Fuel", page: "fuel-home" }, { label: "Refineries" }]}
        title="Refineries"
        tip="Ex-refinery prices for each refinery. Pump prices are measured against the benchmark refinery."
        onNavigate={onNavigate}
        actions={
          <>
            {enter ? (
              <button type="button" className="fd-btn fd-btn-primary rf-main-desktop" onClick={enter}>
                <SquarePen size={18} aria-hidden /> Enter week's prices
              </button>
            ) : null}
            <MoreMenu onBoard label="More refinery actions" items={menu} />
          </>
        }
      >
        {refineries.length || canWrite ? (
          <div className="rf-cards" role="group" aria-label="Refineries">
            {refineries.map((r) => (
              <RefineryTile key={r.slug} r={r} on={r.slug === activeSlug} onPick={() => pickRefinery(r.slug)} />
            ))}
            {canWrite && list.data ? (
              <button type="button" className="rf-add" onClick={() => setSheet("add")}>
                <Plus size={18} aria-hidden /> Add refinery
              </button>
            ) : null}
          </div>
        ) : null}
      </FuelBoard>
      <FuelTabs current="fuel-prices" onNavigate={onNavigate} />

      {list.isError && !list.data ? (
        <LoadError what="refineries" onRetry={() => void list.refetch()} busy={list.isFetching} />
      ) : list.isLoading ? (
        <ListSkeleton label="Loading refineries" rows={3} />
      ) : !selected ? (
        <StateCard tone="muted" icon={<Factory size={28} />} title="No refineries yet" text={canWrite ? "Add Jamaica's refinery to start recording its weekly prices." : "The owner hasn't added a refinery yet."}>
          {canWrite ? (
            <button type="button" className="fd-btn fd-btn-primary" onClick={() => setSheet("add")}>
              <Plus size={18} aria-hidden /> Add refinery
            </button>
          ) : null}
        </StateCard>
      ) : board.isError && !board.data ? (
        <LoadError what={`${selected.name}'s prices`} onRetry={() => void board.refetch()} busy={board.isFetching} />
      ) : !board.data ? (
        <ListSkeleton label={`Loading ${selected.name}'s prices`} rows={3} />
      ) : products.every((p) => p.price == null) && !(board.data.weeks ?? []).length ? (
        <StateCard
          tone="muted"
          icon={<Factory size={28} />}
          title="No prices yet"
          text={automatic ? `${selected.name}'s prices come in when the website is synced.` : `Enter ${selected.name}'s first week of prices.`}
        >
          {canWrite ? (
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => setSheet("prices")}>
                Enter week's prices
              </button>
              {automatic ? (
                <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void syncLatest()} disabled={syncing}>
                  {syncing ? "Syncing…" : "Sync now"}
                </button>
              ) : null}
            </div>
          ) : null}
        </StateCard>
      ) : (
        <>
          <PriceBoard board={board.data} onWeek={setWeek} />
          <RefineryTrendChart
            products={products}
            points={series.data?.points ?? []}
            picked={compare ? seriesCodes : chosen}
            range={range}
            canCompare={refineries.length > 1}
            compare={compare}
            loading={series.isLoading}
            onRange={setRange}
            onProducts={setPicked}
            onCompare={setCompare}
          />
          <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
            <div className="order-2 lg:order-1">
              <ProductsUnitsTable products={products} canWrite={canWrite} onSaved={(t) => { refresh(); setToast(t); }} />
            </div>
            <div className="order-1 lg:order-2">
              {runs.data ? (
                <SyncHealthCard
                  runs={runs.data}
                  spanFrom={history.data?.spanFrom ?? null}
                  onRevisions={() => {
                    history$.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    history$.current?.focus({ preventScroll: true });
                  }}
                />
              ) : runs.isError ? (
                <LoadError what="sync health" onRetry={() => void runs.refetch()} busy={runs.isFetching} />
              ) : (
                <ListSkeleton label="Loading sync health" rows={2} />
              )}
            </div>
          </div>
          {history.data ? (
            <WeeklyHistoryTable
              ref={history$}
              slug={activeSlug}
              history={history.data}
              year={year}
              onYear={(y) => {
                setYear(y);
                setPage(1);
              }}
              onPage={setPage}
              onToast={setToast}
            />
          ) : history.isError ? (
            <LoadError what="weekly history" onRetry={() => void history.refetch()} busy={history.isFetching} />
          ) : (
            <ListSkeleton label="Loading weekly history" rows={3} />
          )}
        </>
      )}

      {enter ? (
        <div className="rf-sticky">
          <button type="button" className="fd-btn fd-btn-primary" onClick={enter}>
            Enter week's prices
          </button>
        </div>
      ) : null}

      {sheet === "add" || sheet === "edit" ? (
        <RefineryFormSheet
          refinery={sheet === "edit" ? selected ?? null : null}
          onClose={() => setSheet(null)}
          onSaved={(next) => {
            const added = sheet === "add";
            setSheet(null);
            refresh();
            if (added) pickRefinery(next);
            setToast(added ? "Refinery added." : "Refinery saved.");
          }}
        />
      ) : null}
      {sheet === "prices" && selected ? (
        <EnterPricesSheet
          refinery={selected}
          products={products}
          latestWeek={selected.latest_week ?? board.data?.week ?? null}
          weeks={board.data?.weeks ?? []}
          onClose={() => setSheet(null)}
          onSaved={(w) => {
            setSheet(null);
            refresh();
            setWeek(w);
            setToast(`Prices saved for the week of ${formatWeek(w)}.`);
          }}
        />
      ) : null}
      {(sheet === "year" || sheet === "month" || sheet === "all") && selected ? (
        <SyncSheet
          key={sheet}
          mode={sheet}
          refineryName={selected.name}
          onClose={() => setSheet(null)}
          onRun={async (extra) => {
            await sync(sheet === "year" ? "year" : sheet === "month" ? "month" : "all", extra);
            setSheet(null);
          }}
        />
      ) : null}
      <Toast text={toast} onDone={() => setToast(null)} />
    </FuelPage>
  );
}
