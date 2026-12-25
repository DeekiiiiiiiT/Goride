// Analytics (plan §5.7). Look: the owner's Stitch "Fuel control room" analytics screen (desktop + phone).
// Filters live in the address (grade, week, pcode, brand) so a refresh or a shared link keeps them.
// Every "fix" opens Stations → Data fixes on its queue; price reports open Prices.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal, X } from "lucide-react";
import { FuelBoard, FuelPage, ListSkeleton, LoadError, NoMatch, OfflineBar, SheetLayer, gradeLabel, timeOnly, useOnline } from "../fuel-kit/FuelKit";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { PublishedPriceSheet } from "../fuel-prices/PublishedPriceSheet";
import { useBenchmarkName } from "../refineries/useRefineries";
import { AnalyticsKpiRow } from "./AnalyticsKpiRow";
import { BrandBars } from "./BrandBars";
import { DataToFixPanel, type FixTarget } from "./DataToFixPanel";
import { DataTrustCard } from "./DataTrustCard";
import { ParishTable } from "./ParishTable";
import { PriceTrendChart } from "./PriceTrendChart";
import { ReasonsPanel } from "./ReasonsPanel";
import { StationPriceMap } from "./StationPriceMap";
import { exportStationCsv, StationPriceTable } from "./StationPriceTable";
import type { AnalyticsFilters, StationAnalytics } from "./stationAnalyticsApi";
import { formatWeek } from "./stationAnalyticsFormat";
import { useStationAnalytics } from "./useStationAnalytics";
import "./analytics.css";

const DEFAULT_GRADE = "e10_87";
const PHONE = "(max-width: 767px)";

function readFilters(): AnalyticsFilters {
  const params = new URLSearchParams(window.location.search);
  return {
    grade: params.get("grade") || DEFAULT_GRADE,
    week: params.get("week") || "",
    pcode: params.get("pcode") || "",
    brand: params.get("brand") || "",
  };
}

function writeFilters(filters: AnalyticsFilters) {
  const url = new URL(window.location.href);
  url.searchParams.set("page", "fuel-analytics");
  url.searchParams.set("grade", filters.grade);
  const set = (key: string, value: string) => {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  };
  set("week", filters.week);
  set("pcode", filters.pcode);
  set("brand", filters.brand);
  window.history.replaceState({ page: "fuel-analytics" }, "", `${url.pathname}${url.search}`);
}

/** Opens another page with only its own address keys (our grade/pcode/brand must not leak into it), so Back returns here. */
function openPage(page: string, params: Record<string, string>, onNavigate: (page: string) => void) {
  const url = new URL(window.location.href);
  const next = new URLSearchParams({ page });
  for (const [key, value] of Object.entries(params)) if (value) next.set(key, value);
  window.history.pushState({ page }, "", `${url.pathname}?${next.toString()}`);
  onNavigate(page);
}

type Choice = { v: string; l: string };
type Choices = { grades: Choice[]; weeks: Choice[]; parishes: Choice[]; brands: Choice[] };

function choicesFor(data: StationAnalytics, filters: AnalyticsFilters, brandChoices: Array<{ brandId: string | null; name: string }>): Choices {
  const grades = data.meta.grades?.length ? data.meta.grades : [filters.grade];
  const brands = brandChoices.length ? brandChoices : data.brands;
  return {
    grades: grades.map((g) => ({ v: g, l: gradeLabel(g) })),
    weeks: (data.meta.availableWeeks || []).map((w) => ({ v: w.slice(0, 10), l: formatWeek(w) })),
    parishes: [{ v: "", l: "All" }, ...data.parishes.map((p) => ({ v: p.pcode, l: p.name }))],
    brands: [{ v: "", l: "All" }, ...brands.map((b) => ({ v: b.brandId || "none", l: b.name }))],
  };
}

const short = (label: string) => label.replace(/ \d{4}$/, "");

export function StationAnalyticsPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const benchmarkName = useBenchmarkName();
  const online = useOnline();
  const client = useQueryClient();
  const [filters, setFilters] = useState<AnalyticsFilters>(readFilters);
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  const [brandChoices, setBrandChoices] = useState<Array<{ brandId: string | null; name: string }>>([]);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const query = useStationAnalytics(filters);
  const data = query.data;

  useEffect(() => {
    const media = window.matchMedia(PHONE);
    const onChange = () => setPhone(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // Keep every brand in the Brand filter while one brand is picked (the answer then only holds that brand).
  useEffect(() => {
    if (!data?.brands || filters.brand) return;
    setBrandChoices(data.brands.map((brand) => ({ brandId: brand.brandId, name: brand.name })));
  }, [data, filters.brand]);

  const update = useCallback((patch: Partial<AnalyticsFilters>) => {
    setFilters((current) => {
      const next = { ...current, ...patch };
      writeFilters(next);
      return next;
    });
  }, []);
  const reset = useCallback(() => update({ grade: DEFAULT_GRADE, week: "", pcode: "", brand: "" }), [update]);

  const go = useCallback((page: string, params: Record<string, string> = {}) => openPage(page, params, onNavigate), [onNavigate]);
  const openFix = useCallback(
    (target: FixTarget) => (target.page === "fuel-stations" ? go("fuel-stations", { tab: "fixes", queue: target.queue }) : go("fuel-price-engine")),
    [go],
  );
  const openStation = useCallback((placeId: string) => setDrawerId(placeId), []);
  /** The shared price drawer's "Open station" opens the station on Stations (Back returns here). */
  const openOnStations = useCallback((placeId: string) => go("fuel-stations", { station: placeId }), [go]);

  const drawer = useMemo(() => data?.stations.find((station) => station.placeId === drawerId) ?? null, [data, drawerId]);
  const drawerGrade = data?.meta.grade || filters.grade;
  const refresh = () => {
    void query.refetch();
    void client.invalidateQueries({ queryKey: ["prices", "overview", "reasons"] });
  };

  const choices = data ? choicesFor(data, filters, brandChoices) : null;
  const weekValue = filters.week || data?.meta.week?.slice(0, 10) || "";
  const active = (filters.grade !== DEFAULT_GRADE ? 1 : 0) + (filters.week ? 1 : 0) + (filters.pcode ? 1 : 0) + (filters.brand ? 1 : 0);
  const word = (list: Choice[] | undefined, v: string, fallback: string) => list?.find((c) => c.v === v)?.l ?? fallback;
  const summary = choices
    ? [
        gradeLabel(filters.grade),
        short(word(choices.weeks, weekValue, "This week")),
        filters.pcode ? word(choices.parishes, filters.pcode, "Parish") : "All parishes",
        filters.brand ? word(choices.brands, filters.brand, "Brand") : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : gradeLabel(filters.grade);

  const boardFilters = choices ? (
    <div className="an-filters max-md:hidden" role="group" aria-label="Filters">
      <BoardSelect label="Grade" value={filters.grade} choices={choices.grades} onPick={(v) => update({ grade: v })} on={filters.grade !== DEFAULT_GRADE} />
      <BoardSelect label="Week" value={weekValue} choices={choices.weeks.length ? choices.weeks : [{ v: weekValue, l: formatWeek(weekValue) }]} onPick={(v) => update({ week: v })} on={!!filters.week} short />
      <BoardSelect label="Parish" value={filters.pcode} choices={choices.parishes} onPick={(v) => update({ pcode: v })} on={!!filters.pcode} />
      <BoardSelect label="Brand" value={filters.brand} choices={choices.brands} onPick={(v) => update({ brand: v })} on={!!filters.brand} />
      <button type="button" className="an-reset" onClick={reset} disabled={!active}>
        Reset
      </button>
    </div>
  ) : null;

  const phoneFilters = (
    <div className="an-phonefilter md:hidden">
      <button type="button" className="an-summary" onClick={() => setSheet(true)} disabled={!choices}>
        <span className="truncate">{summary}</span>
      </button>
      <button type="button" className="fd-board-btn relative" aria-label="Filters" onClick={() => setSheet(true)} disabled={!choices}>
        <SlidersHorizontal size={20} />
        {active ? <span className="fd-dot-n">{active}</span> : null}
      </button>
    </div>
  );

  let body: ReactNode;
  if (query.isError && !data) {
    body = <LoadError what="analytics" onRetry={() => void query.refetch()} busy={query.isFetching} />;
  } else if (!data) {
    body = <ListSkeleton label="Loading analytics" rows={5} />;
  } else if (data.stations.length === 0 && (filters.pcode || filters.brand || filters.week)) {
    body = <NoMatch onReset={reset} what="stations" />;
  } else {
    body = (
      <>
        {query.isError ? (
          <div className="fd-alert" role="alert">
            <p className="flex-1 text-sm font-semibold">Couldn't refresh. Showing the last answer.</p>
            <button type="button" className="fd-btn fd-btn-ghost an-btn-sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
              Try again
            </button>
          </div>
        ) : null}
        <div className="an-grid" aria-busy={query.isFetching || undefined}>
          <div className="an-a">
            <BrandBars brands={data.brands} selected={filters.brand} onSelect={(brand) => update({ brand })} />
          </div>
          <div className="an-b">
            <StationPriceMap stations={data.stations} onOpen={openStation} onFixPins={() => openFix({ page: "fuel-stations", queue: "pins" })} />
          </div>
          <div className="an-a">
            <ParishTable rows={data.parishes} selected={filters.pcode} onSelect={(pcode) => update({ pcode })} onCoverage={() => go("places-review")} />
          </div>
          <div className="an-b">
            <PriceTrendChart data={data} phone={phone} />
          </div>
          <div className="an-reasons">
            <ReasonsPanel />
          </div>
          <div className="an-prices">
            <StationPriceTable data={data} onOpen={openStation} onExport={() => exportStationCsv(data, filters, benchmarkName)} />
          </div>
          <div className="an-side">
            <DataToFixPanel quality={data.quality} onOpen={openFix} />
            <DataTrustCard data={data} />
          </div>
        </div>
      </>
    );
  }

  return (
    <FuelPage wide>
      {!online ? <OfflineBar updatedAt={query.dataUpdatedAt || undefined} onRetry={refresh} /> : null}
      <FuelBoard
        crumbs={[{ label: "Fuel", page: "fuel-home" }, { label: "Analytics" }]}
        title="Analytics"
        tip={`This week's pump prices against ${benchmarkName}, by brand, parish and station. Prices are medians of published prices.`}
        updated={data ? timeOnly(query.dataUpdatedAt) : null}
        onRefresh={refresh}
        refreshing={query.isFetching}
        onNavigate={(page) => go(page)}
      >
        {boardFilters}
        {phoneFilters}
        <AnalyticsKpiRow data={data} onOpenStation={openStation} />
      </FuelBoard>
      <FuelTabs current="fuel-analytics" onNavigate={(page) => go(page)} />
      {body}
      <SheetLayer>
        {drawer ? <PublishedPriceSheet placeId={drawer.placeId} grade={drawerGrade} onClose={() => setDrawerId(null)} onOpenStation={openOnStations} /> : null}
        {sheet && choices ? (
          <FilterSheet
            filters={{ ...filters, week: weekValue }}
            choices={choices}
            onClose={() => setSheet(false)}
            onApply={(next) => {
              update({ ...next, week: next.week === (data?.meta.week?.slice(0, 10) || "") && !filters.week ? "" : next.week });
              setSheet(false);
            }}
          />
        ) : null}
      </SheetLayer>
    </FuelPage>
  );
}

/** A filter pill on the dark board: shows "Label: value", a real <select> on top for keyboard and screen readers. */
function BoardSelect({ label, value, choices, onPick, on, short: shorten }: { label: string; value: string; choices: Choice[]; onPick: (v: string) => void; on?: boolean; short?: boolean }) {
  const current = choices.find((c) => c.v === value)?.l ?? "All";
  return (
    <label className="an-boardselect" data-on={on || undefined}>
      <select value={value} onChange={(event) => onPick(event.target.value)} aria-label={label}>
        {choices.map((c) => (
          <option key={c.v || "all"} value={c.v}>
            {c.l}
          </option>
        ))}
      </select>
      <span aria-hidden className="truncate">
        {label}: {shorten ? short(current) : current}
      </span>
    </label>
  );
}

/** Phone: every filter in one bottom sheet; the page changes only when "Show prices" is pressed. */
function FilterSheet({ filters, choices, onClose, onApply }: { filters: AnalyticsFilters; choices: Choices; onClose: () => void; onApply: (f: AnalyticsFilters) => void }) {
  const [f, setF] = useState(filters);
  const set = (patch: Partial<AnalyticsFilters>) => setF((cur) => ({ ...cur, ...patch }));
  useEffect(() => {
    const esc = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fd-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="fd-sheet" role="dialog" aria-modal="true" aria-label="Filters">
        <div className="fd-grabber md:hidden" aria-hidden />
        <div className="fd-sheet-head">
          <h2 className="flex-1 text-2xl font-extrabold fd-heading">Filters</h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="fd-sheet-body space-y-3">
          <SheetSelect label="Grade" value={f.grade} choices={choices.grades} onPick={(v) => set({ grade: v })} />
          {choices.weeks.length ? <SheetSelect label="Week" value={f.week} choices={choices.weeks} onPick={(v) => set({ week: v })} /> : null}
          <SheetSelect label="Parish" value={f.pcode} choices={choices.parishes} onPick={(v) => set({ pcode: v })} />
          <SheetSelect label="Brand" value={f.brand} choices={choices.brands} onPick={(v) => set({ brand: v })} />
        </div>
        <div className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => onApply({ grade: DEFAULT_GRADE, week: "", pcode: "", brand: "" })}>
            Reset
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => onApply(f)}>
            Show prices
          </button>
        </div>
      </div>
    </div>
  );
}

function SheetSelect({ label, value, choices, onPick }: { label: string; value: string; choices: Choice[]; onPick: (v: string) => void }) {
  return (
    <label className="fd-selectrow">
      <span className="font-semibold">{label}</span>
      <select value={value} onChange={(event) => onPick(event.target.value)}>
        {choices.map((c) => (
          <option key={c.v || "all"} value={c.v}>
            {c.l}
          </option>
        ))}
      </select>
    </label>
  );
}
