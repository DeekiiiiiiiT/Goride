// By parish (plan §5.7): stations · priced and the median price per parish. Tap a parish to filter the page; tap again to clear.
// The price is green below the Jamaica median and red above it.
import { useMemo } from "react";
import { formatDelta, formatJmd } from "./stationAnalyticsFormat";
import type { StationAnalytics } from "./stationAnalyticsApi";

type Parish = StationAnalytics["parishes"][number];

export function ParishTable({
  rows,
  selected,
  onSelect,
  onCoverage,
}: {
  rows: Parish[];
  selected: string;
  onSelect: (pcode: string) => void;
  onCoverage: () => void;
}) {
  const sorted = useMemo(() => [...rows].sort((a, b) => b.stations - a.stations || a.name.localeCompare(b.name)), [rows]);

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-parish-title">
      <header className="an-panel-head">
        <h2 id="an-parish-title" className="an-panel-title">
          By parish
        </h2>
        <span className="an-chip">
          {rows.length} {rows.length === 1 ? "parish" : "parishes"}
        </span>
      </header>
      {sorted.length === 0 ? (
        <p className="an-empty">No parish has a station in these filters.</p>
      ) : (
        <ul className="an-list an-scroll">
          {sorted.map((row) => {
            const on = selected === row.pcode;
            const tone = row.vsNational == null || row.vsNational === 0 ? undefined : row.vsNational < 0 ? "low" : "high";
            return (
              <li key={row.pcode}>
                <button type="button" className="an-list-row" aria-pressed={on} onClick={() => onSelect(on ? "" : row.pcode)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-semibold">{row.name}</span>
                    <span className="block text-sm fd-muted">
                      {row.stations} {row.stations === 1 ? "station" : "stations"} · {row.priced} priced · {row.verified} verified
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="an-price fd-num block" data-tone={tone}>
                      {row.median == null ? "—" : formatJmd(row.median)}
                    </span>
                    {row.vsNational != null ? <span className="block text-xs fd-muted">{formatDelta(row.vsNational)} vs Jamaica</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="an-panel-foot">
        <button type="button" className="fd-btn fd-btn-ghost an-btn-sm" onClick={onCoverage}>
          Coverage queue
        </button>
      </div>
    </section>
  );
}
