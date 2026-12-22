// Station prices (plan §5.7): filter box, Export CSV (⋯ on a phone), rows open the shared price drawer.
// Desktop: Station · Parish · Price rows. Phone: one card per station.
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Search, X } from "lucide-react";
import { MoreMenu } from "../fuel-kit/FuelKit";
import { confidenceLabel, formatJmd } from "./stationAnalyticsFormat";
import type { StationAnalytics, StationRow } from "./stationAnalyticsApi";

const PAGE = 25;
type Sort = "price" | "price_desc" | "name" | "newest";
const SORTS: { v: Sort; l: string }[] = [
  { v: "price", l: "Cheapest first" },
  { v: "price_desc", l: "Dearest first" },
  { v: "name", l: "Name A–Z" },
  { v: "newest", l: "Newest report" },
];

function flags(row: StationRow): string[] {
  const chips: string[] = [];
  if (row.outdated) chips.push("May be outdated");
  if (row.price != null && (row.reportCount ?? 0) < 3) chips.push("Few reports");
  if (row.pinState === "unchecked") chips.push("Pin unchecked");
  if (row.parishTextMismatch) chips.push("Parish text mismatch");
  if (!row.brand || row.brand === "No brand set") chips.push("No brand set");
  return chips;
}

function sortRows(rows: StationRow[], sort: Sort): StationRow[] {
  const copy = [...rows];
  const byPrice = (dir: 1 | -1) => (a: StationRow, b: StationRow) => {
    if (a.price == null && b.price == null) return a.name.localeCompare(b.name);
    if (a.price == null) return 1;
    if (b.price == null) return -1;
    return (a.price - b.price) * dir || a.name.localeCompare(b.name);
  };
  if (sort === "price") copy.sort(byPrice(1));
  else if (sort === "price_desc") copy.sort(byPrice(-1));
  else if (sort === "name") copy.sort((a, b) => a.name.localeCompare(b.name));
  else copy.sort((a, b) => (b.lastReportAt || "").localeCompare(a.lastReportAt || "") || a.name.localeCompare(b.name));
  return copy;
}

export function StationPriceTable({
  data,
  onOpen,
  onExport,
}: {
  data: StationAnalytics;
  onOpen: (placeId: string) => void;
  onExport: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("price");
  const [page, setPage] = useState(0);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const hits = needle ? data.stations.filter((row) => `${row.name} ${row.address || ""} ${row.brand || ""}`.toLowerCase().includes(needle)) : data.stations;
    return sortRows(hits, sort);
  }, [data.stations, query, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const safe = Math.min(page, pages - 1);
  const visible = rows.slice(safe * PAGE, safe * PAGE + PAGE);
  const lo = data.kpis.min?.price ?? null;
  const hi = data.kpis.max?.price ?? null;
  const tone = (price: number | null) => (price == null || lo == null || hi == null || lo === hi ? undefined : price <= lo ? "low" : price >= hi ? "high" : undefined);

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-prices-title">
      <header className="an-panel-head">
        <h2 id="an-prices-title" className="an-panel-title">
          Station prices
        </h2>
        <span className="an-chip">{rows.length}</span>
        <div className="md:hidden">
          <MoreMenu items={[{ label: "Export CSV", onPick: onExport }]} />
        </div>
      </header>
      <div className="an-tools">
        <label className="fd-search an-search">
          <Search size={18} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            placeholder="Filter station"
            aria-label="Filter stations"
          />
          {query ? (
            <button type="button" className="fd-icon-btn !h-9 !w-9" aria-label="Clear filter" onClick={() => setQuery("")}>
              <X size={16} />
            </button>
          ) : null}
        </label>
        <label className="fd-pillselect an-sort">
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as Sort);
              setPage(0);
            }}
            aria-label="Sort stations"
          >
            {SORTS.map((s) => (
              <option key={s.v} value={s.v}>
                {s.l}
              </option>
            ))}
          </select>
          <span aria-hidden>{SORTS.find((s) => s.v === sort)?.l}</span>
        </label>
        <button type="button" className="fd-btn fd-btn-secondary an-btn-sm max-md:hidden" onClick={onExport}>
          <Download size={16} aria-hidden /> Export CSV
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="an-empty">{query ? `No station matches "${query.trim()}".` : "No station in these filters."}</p>
      ) : (
        <>
          <div className="an-st-head" aria-hidden>
            <span>Station</span>
            <span>Parish</span>
            <span className="text-right">Price</span>
          </div>
          <ul className="an-st-list">
            {visible.map((row) => {
              const chips = flags(row);
              return (
                <li key={row.placeId}>
                  <button
                    type="button"
                    className="an-st-row"
                    onClick={() => onOpen(row.placeId)}
                    aria-label={`${row.name}, ${row.parish || "parish unknown"}, ${row.price == null ? "no price" : formatJmd(row.price)}. Open the price`}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold an-st-name">{row.name}</span>
                      <span className="block text-sm fd-muted truncate">
                        {row.brand || "No brand set"} · {row.status === "verified" ? "Verified" : "Pending"}
                        <span className="md:hidden"> · {row.parish || "—"}</span>
                      </span>
                    </span>
                    <span className="an-st-parish fd-muted">{row.parish || "—"}</span>
                    <span className="an-price fd-num an-st-price" data-tone={tone(row.price)}>
                      {row.price == null ? <span className="fd-muted font-normal">No price</span> : formatJmd(row.price)}
                    </span>
                    {chips.length || row.confidence ? (
                      <span className="an-st-chips">
                        {row.confidence ? <span className="fd-pill fd-pill-plain">{confidenceLabel(row.confidence, row.reportCount, row.reporterCount)}</span> : null}
                        {chips.map((chip) => (
                          <span key={chip} className="fd-pill an-flag">
                            {chip}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {pages > 1 ? (
            <div className="an-pager">
              <span className="text-sm fd-muted">
                {safe * PAGE + 1}–{Math.min(rows.length, safe * PAGE + PAGE)} of {rows.length}
              </span>
              <span className="flex gap-2">
                <button type="button" className="fd-icon-btn" aria-label="Previous page" disabled={safe === 0} onClick={() => setPage(safe - 1)}>
                  <ChevronLeft size={18} />
                </button>
                <button type="button" className="fd-icon-btn" aria-label="Next page" disabled={safe >= pages - 1} onClick={() => setPage(safe + 1)}>
                  <ChevronRight size={18} />
                </button>
              </span>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

export function exportStationCsv(data: StationAnalytics, filters: { grade: string; week: string; pcode: string; brand: string }, benchmarkName = "") {
  const header = [
    `# grade=${filters.grade}`,
    `# week=${data.meta.week || filters.week}`,
    `# parish=${filters.pcode || "all"}`,
    `# brand=${filters.brand || "all"}`,
    `# generated=${data.meta.generatedAt}`,
  ];
  const columns = ["Station", "Brand", "Parish", "Status", "Price", `Gap above ${benchmarkName}`, "vs parish median", "Reports", "Confidence", "Newest report", "Flags"];
  const lines = data.stations.map((row) =>
    [
      row.name,
      row.brand || "No brand set",
      row.parish || "",
      row.status,
      row.price ?? "",
      row.gap ?? "",
      row.vsParish ?? "",
      row.reportCount ?? "",
      confidenceLabel(row.confidence, row.reportCount, row.reporterCount),
      row.lastReportAt || "",
      flags(row).join("; "),
    ]
      .map((cell) => `"${String(cell).split('"').join('""')}"`)
      .join(","),
  );
  const blob = new Blob([[...header, columns.join(","), ...lines].join("\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `station-analytics-${data.meta.week || "week"}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
