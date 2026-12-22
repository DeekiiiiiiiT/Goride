// Analytics board tiles (plan §5.7): Median, Lowest (station), Highest (station), Coverage. 2×2 on a phone, 4 across from 768px.
import { fewReports, formatJmd } from "./stationAnalyticsFormat";
import type { StationAnalytics } from "./stationAnalyticsApi";

function Tile({
  value,
  label,
  sub,
  tone,
  badge,
  onClick,
}: {
  value: string;
  label: string;
  sub?: string | null;
  tone?: "low" | "high";
  badge?: string | null;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="an-tile-value fd-num" data-tone={tone}>
        {value}
      </span>
      <span className="an-tile-label">
        {label}
        {sub ? <span className="an-tile-sub"> · {sub}</span> : null}
      </span>
      {badge ? <span className="an-tile-badge">{badge}</span> : null}
    </>
  );
  return onClick ? (
    <button type="button" className="fd-tile an-tile an-tile-btn" onClick={onClick} aria-label={`${label}: ${value}${sub ? `, ${sub}` : ""}. Open the price`}>
      {body}
    </button>
  ) : (
    <div className="fd-tile an-tile">{body}</div>
  );
}

export function AnalyticsKpiRow({ data, onOpenStation }: { data: StationAnalytics | undefined; onOpenStation: (placeId: string) => void }) {
  if (!data) {
    return (
      <div className="an-tiles" aria-busy aria-label="Loading the numbers">
        {["Median", "Lowest", "Highest", "Coverage"].map((label) => (
          <Tile key={label} value="…" label={label} />
        ))}
      </div>
    );
  }
  const { kpis } = data;
  const min = kpis.min;
  const max = kpis.max;
  const coverage = kpis.stationsInScope ? Math.round((kpis.stationsPriced / kpis.stationsInScope) * 100) : null;
  return (
    <div className="an-tiles" role="group" aria-label="This week's pump prices">
      <Tile
        value={formatJmd(kpis.pumpMedian)}
        label="Median"
        sub={kpis.nStations ? `${kpis.nStations} ${kpis.nStations === 1 ? "station" : "stations"}` : null}
        badge={kpis.pumpMedian != null && fewReports(kpis.nStations) ? "Few reports" : null}
      />
      <Tile value={min ? formatJmd(min.price) : "—"} label="Lowest" sub={min?.name} tone="low" onClick={min ? () => onOpenStation(min.placeId) : undefined} />
      <Tile value={max ? formatJmd(max.price) : "—"} label="Highest" sub={max?.name} tone="high" onClick={max ? () => onOpenStation(max.placeId) : undefined} />
      <Tile value={coverage == null ? "—" : `${coverage}%`} label="Coverage" sub={`${kpis.stationsPriced} of ${kpis.stationsInScope} priced`} />
    </div>
  );
}
