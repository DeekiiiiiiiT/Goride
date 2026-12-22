// Data to fix (plan §5.7): counts with an Open button. Every station fix opens Stations → Data fixes on its queue;
// price reports open Prices (To review).
import { ChevronRight } from "lucide-react";
import type { StationAnalytics } from "./stationAnalyticsApi";

export type FixTarget = { page: "fuel-stations"; queue: "pins" | "parish" | "brand" } | { page: "fuel-price-engine" };

export function DataToFixPanel({ quality, onOpen }: { quality: StationAnalytics["quality"]; onOpen: (target: FixTarget) => void }) {
  const lines: { key: string; count: number; label: string; target: FixTarget }[] = [
    { key: "pins", count: quality.pinUnchecked, label: "Pins to check", target: { page: "fuel-stations", queue: "pins" } },
    { key: "brand", count: quality.noBrand, label: "No brand", target: { page: "fuel-stations", queue: "brand" } },
    { key: "parish", count: quality.parishMismatch, label: "Parish text disagrees with the map", target: { page: "fuel-stations", queue: "parish" } },
    { key: "reports", count: quality.inReview, label: "Price reports to review", target: { page: "fuel-price-engine" } },
  ];
  const shown = lines.filter((line) => line.count > 0);

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-fix-title">
      <header className="an-panel-head">
        <h2 id="an-fix-title" className="an-panel-title">
          Data to fix
        </h2>
      </header>
      {shown.length === 0 ? (
        <p className="an-empty">All clear. Nothing to fix in these filters.</p>
      ) : (
        <ul className="an-list">
          {shown.map((line) => (
            <li key={line.key}>
              <button type="button" className="an-list-row an-fix-row" onClick={() => onOpen(line.target)} aria-label={`${line.label}: ${line.count}. Open`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{line.label}</span>
                  <span className="an-fix-n fd-num" data-tone={line.key === "pins" ? "hot" : undefined}>
                    {line.count}
                  </span>
                </span>
                <span className="an-open max-md:hidden">Open</span>
                <ChevronRight size={18} className="md:hidden fd-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {quality.verifiedNoDate > 0 ? (
        <p className="an-foot">
          {quality.verifiedNoDate} verified {quality.verifiedNoDate === 1 ? "station has" : "stations have"} no verified date. This clears itself.
        </p>
      ) : null}
    </section>
  );
}
