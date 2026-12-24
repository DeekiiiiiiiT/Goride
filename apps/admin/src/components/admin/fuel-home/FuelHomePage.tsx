// Fuel home (plan §5.1). Look: the owner's Stitch "Fuel control room", screen 6 (desktop) and 6 (phone).
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, CalendarClock, ChevronRight, ClipboardCheck, Copy, Hourglass, Info, MapPin, PenLine, ReceiptText, Upload } from "lucide-react";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { FuelBoard, FuelPage, Gauge, LoadError, OfflineBar, StateCard, gradeColour, timeOnly, useOnline } from "../fuel-kit/FuelKit";
import { fetchFuelOverview, type FuelOverview } from "./fuelHomeApi";
import { activityWhen, formatJmd, freshnessLabel, jamaicaDate, sharePercent } from "./fuelHomeFormat";
import { ageLabel } from "../station-checks/stationChecksFormat";

/** Opens another page with its address filled in, so Back returns here (plan §5, R1.5). */
function openPage(page: string, params: Record<string, string>, onNavigate: (page: string) => void) {
  const url = new URL(window.location.href);
  const next = new URLSearchParams();
  next.set("page", page);
  for (const [key, value] of Object.entries(params)) if (value) next.set(key, value);
  window.history.pushState({ page }, "", `${url.pathname}?${next.toString()}`);
  onNavigate(page);
}

type Need = { key: string; icon: ReactNode; tint: string; title: string; detail?: string; count: number; page: string; params: Record<string, string> };

export function needsFor(d: FuelOverview, todayIso: string): Need[] {
  const fresh = d.benchmark.freshness;
  const rows: Need[] = [
    { key: "checks", icon: <ClipboardCheck size={20} />, tint: "#ffedd5", title: "Station checks waiting", count: d.checks.open, page: "fuel-station-checks", params: {} },
    {
      key: "review",
      icon: <ReceiptText size={20} />,
      tint: "#ccfbf1",
      title: "Price reports to review",
      detail: d.prices.oldest_review_at ? `Oldest ${activityWhen(d.prices.oldest_review_at, todayIso)}` : undefined,
      count: d.prices.review_waiting,
      page: "fuel-price-engine",
      params: {},
    },
    { key: "waiting", icon: <Hourglass size={20} />, tint: "#e0f2fe", title: "Reports waiting on a station", count: d.needs.waiting_station, page: "fuel-station-checks", params: {} },
    { key: "duplicates", icon: <Copy size={20} />, tint: "#ffe4e6", title: "Possible duplicates", count: d.needs.duplicates, page: "fuel-stations", params: { tab: "fixes", queue: "duplicates" } },
    { key: "names", icon: <PenLine size={20} />, tint: "#e2e8f0", title: "Registry names to fix", count: d.needs.registry_names, page: "fuel-stations", params: { tab: "fixes", queue: "names" } },
    { key: "pins", icon: <MapPin size={20} />, tint: "#ccfbf1", title: "Pins to check", count: d.needs.pins, page: "fuel-stations", params: { tab: "fixes", queue: "pins" } },
    {
      key: "week",
      icon: <CalendarClock size={20} />,
      tint: "#fef3c7",
      title: "Refinery week due",
      detail: fresh === "stale" ? "Late" : undefined,
      count: fresh === "current" ? 0 : 1,
      page: "fuel-prices",
      params: {},
    },
    {
      key: "jaa",
      icon: <Upload size={20} />,
      tint: "#e0f2fe",
      title: d.needs.jaa_pull === "held" ? "JAA prices look odd" : d.needs.jaa_pull === "failed" ? "JAA price pull failed" : "JAA prices file due",
      count: d.needs.jaa_pull || d.needs.jaa_file ? 1 : 0,
      page: "fuel-jaa",
      params: {},
    },
  ];
  return rows.filter((r) => r.count > 0);
}

const WEEKDAY = new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" });
const dayLabel = (iso: string) => WEEKDAY.format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso)).replace(",", "");

export function FuelHomePage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const online = useOnline();
  const [tip, setTip] = useState(false);
  const query = useQuery({ queryKey: ["fuel-overview"], queryFn: fetchFuelOverview, staleTime: 60_000, refetchOnWindowFocus: true });
  const d = query.data;
  const go = (page: string, params: Record<string, string> = {}) => openPage(page, params, onNavigate);

  const board = (
    <FuelBoard
      crumbs={[{ label: "Dominion" }, { label: "Master data" }, { label: "Fuel" }]}
      title="Fuel"
      updated={d ? timeOnly(d.generated_at) : null}
      onRefresh={() => void query.refetch()}
      refreshing={query.isFetching}
      onNavigate={onNavigate}
    >
      {d ? <Gauges d={d} go={go} /> : <div className="h-[150px]" aria-hidden />}
    </FuelBoard>
  );

  if (!d) {
    return (
      <FuelPage>
        {!online ? <OfflineBar onRetry={() => void query.refetch()} /> : null}
        {board}
        <FuelTabs current="fuel-home" onNavigate={onNavigate} />
        {query.isError ? (
          <LoadError what="Fuel home" onRetry={() => void query.refetch()} busy={query.isFetching} />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]" aria-label="Loading Fuel home" aria-busy>
            {[0, 1].map((i) => (
              <div key={i} className="fd-card fd-panel h-[420px] animate-pulse" />
            ))}
          </div>
        )}
      </FuelPage>
    );
  }

  const todayIso = jamaicaDate(d.generated_at);
  const needs = needsFor(d, todayIso);
  const grades = d.prices.by_grade.filter((g) => g.avg_pump != null || g.benchmark != null);
  const warnings = [
    d.prices.top_reporter_share >= 0.5 ? { text: `One reporter sends ${sharePercent(d.prices.top_reporter_share)} of reports`, tip: "Prices lean on one person. More reporters make them safer." } : null,
    d.needs.outdated_prices > 0
      ? { text: d.needs.outdated_prices === 1 ? "1 price is outdated" : `${d.needs.outdated_prices} prices are outdated`, tip: "Past its valid date, or flagged outdated. It isn't shown as live." }
      : null,
  ].filter(Boolean) as { text: string; tip: string }[];

  return (
    <FuelPage>
      {!online ? <OfflineBar updatedAt={query.dataUpdatedAt} onRetry={() => void query.refetch()} /> : null}
      {board}
      <FuelTabs current="fuel-home" counts={{ "fuel-station-checks": d.checks.open }} onNavigate={onNavigate} />
      {query.isError ? (
        <div role="alert" className="fd-alert">
          <Info size={20} aria-hidden />
          <p className="flex-1 text-sm font-semibold">Couldn't refresh. Showing {timeOnly(query.dataUpdatedAt)}.</p>
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="fd-card fd-panel" aria-labelledby="fh-needs">
          <div className="mb-4 flex items-center gap-3">
            <h2 id="fh-needs" className="text-2xl font-bold">
              Needs you
            </h2>
            {needs.length ? <span className="fd-count">{needs.length}</span> : null}
          </div>
          {needs.length ? (
            <ul className="space-y-2.5">
              {needs.map((n) => (
                <li key={n.key}>
                  <button type="button" className="fd-need" onClick={() => go(n.page, n.params)}>
                    <span className="fd-need-icon" style={{ background: n.tint, color: "#0d1f26" }} aria-hidden>
                      {n.icon}
                    </span>
                    <span className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                      <span className="text-[17px] font-semibold">{n.title}</span>
                      <span className="fd-count" data-tone={n.key === "checks" ? "hot" : undefined}>
                        {n.count}
                      </span>
                      {n.detail ? <span className="text-sm fd-muted max-md:hidden">{n.detail}</span> : null}
                    </span>
                    <span className="fd-btn fd-btn-secondary !min-h-[40px] max-md:hidden">Open</span>
                    <ChevronRight size={20} className="md:hidden fd-muted" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <StateCard tone="success" icon={<BadgeCheck size={28} />} title="All clear" text="Nothing is waiting for you." />
          )}
        </section>

        <section className="fd-card fd-panel" aria-labelledby="fh-pump">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="fh-pump" className="text-2xl font-bold">
              Pump vs benchmark
            </h2>
            <button type="button" className="fd-icon-btn" aria-label="About pump vs benchmark" aria-expanded={tip} onClick={() => setTip((v) => !v)}>
              <Info size={18} />
            </button>
          </div>
          {tip ? <p className="mb-3 text-sm fd-muted">Average live pump price for each fuel, against this week's {d.benchmark.name ?? "refinery"} price.</p> : null}
          {grades.length ? (
            <ul className="space-y-2.5">
              {grades.map((g) => (
                <li key={g.grade} className="fd-grade" style={{ borderLeftColor: gradeColour(g.grade) }}>
                  <div className="flex-1 min-w-0">
                    <p className="text-[17px] font-semibold">{g.label}</p>
                    <p className="text-sm fd-muted">Benchmark {formatJmd(g.benchmark)}</p>
                  </div>
                  <div className="text-right">
                    <p className="fd-num text-lg font-bold tabular-nums">{g.avg_pump == null ? "No live price" : formatJmd(g.avg_pump)}</p>
                    {g.diff != null ? (
                      <span className="fd-gap" data-tone={g.diff < 0 ? "low" : undefined}>
                        {g.diff > 0 ? "+" : g.diff < 0 ? "−" : ""}
                        {formatJmd(Math.abs(g.diff))}
                        {g.diff_pct != null ? ` · ${Math.abs(g.diff_pct).toFixed(1)}%` : ""}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <StateCard tone="muted" icon={<ReceiptText size={28} />} title="No prices yet" text="Prices show here once stations have live prices." />
          )}
          {warnings.length ? (
            <div className="mt-4 space-y-2 border-t pt-4" style={{ borderColor: "var(--fd-border)" }}>
              {warnings.map((w) => (
                <p key={w.text} className="fd-warn" title={w.tip}>
                  <span className="flex-1">{w.text}</span>
                  <Info size={16} aria-label={w.tip} />
                </p>
              ))}
            </div>
          ) : null}
        </section>
      </div>

      <section className="fd-card fd-panel" aria-labelledby="fh-recent">
        <h2 id="fh-recent" className="mb-2 text-2xl font-bold">
          Recent activity
        </h2>
        {d.recent.length ? (
          <ul className="fd-activity">
            {d.recent.map((r, i) => (
              <li key={`${r.at}-${i}`}>
                <span className="fd-act-dot max-md:hidden" data-kind={r.kind} aria-hidden />
                <span className="flex-1 min-w-0 text-[16px]">
                  {r.title}
                  {r.name ? ` · ${r.name}` : ""}
                </span>
                <span className="text-sm fd-muted whitespace-nowrap">{dayLabel(r.at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 fd-muted">No changes yet.</p>
        )}
      </section>
    </FuelPage>
  );
}

function Gauges({ d, go }: { d: FuelOverview; go: (page: string, params?: Record<string, string>) => void }) {
  const fresh = d.benchmark.freshness;
  const oldestDays = d.checks.oldest ? (Date.now() - new Date(d.checks.oldest).getTime()) / 86_400_000 : 0;
  const week = d.benchmark.latest_week;
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4 md:gap-6">
      <Gauge
        value={String(d.stations.verified)}
        of={String(d.stations.total)}
        label="Stations"
        caption="Verified"
        fill={d.stations.total ? d.stations.verified / d.stations.total : 0}
        colour="#f59e0b"
        onClick={() => go("fuel-stations", { status: "verified" })}
      />
      <Gauge
        value={String(d.checks.open)}
        label="Station checks"
        caption={d.checks.open && d.checks.oldest ? `Open · oldest ${ageLabel(d.checks.oldest)}` : "None open"}
        fill={d.checks.open ? Math.max(0.08, Math.min(1, oldestDays / 7)) : 0}
        colour="#fb7185"
        onClick={() => go("fuel-station-checks")}
      />
      <Gauge
        value={String(d.prices.priced_stations)}
        of={String(d.stations.verified)}
        label="Live prices"
        caption="Verified stations priced"
        fill={d.stations.verified ? d.prices.priced_stations / d.stations.verified : 0}
        colour="#2dd4bf"
        onClick={() => go("fuel-price-engine")}
      />
      <Gauge
        value={d.benchmark.headline.price == null ? "—" : formatJmd(d.benchmark.headline.price)}
        label="Refinery week"
        caption={week ? `${d.benchmark.headline.label} · week of ${dayLabel(week)}` : "No refinery week yet"}
        fill={fresh === "current" ? 1 : fresh === "due" ? 0.6 : 0.25}
        colour={fresh === "current" ? "#34d399" : fresh === "due" ? "#fbbf24" : "#fb7185"}
        badge={
          <span className="fd-fresh" data-v={fresh}>
            {freshnessLabel(fresh)}
          </span>
        }
        onClick={() => go("fuel-prices")}
      />
    </div>
  );
}
