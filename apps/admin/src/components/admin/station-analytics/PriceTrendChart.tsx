// Trend (plan §5.7): the weekly median pump price (solid) against the refinery benchmark (dashed).
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useBenchmarkName } from "../refineries/useRefineries";
import { formatDelta, formatJmd, formatWeek } from "./stationAnalyticsFormat";
import type { StationAnalytics } from "./stationAnalyticsApi";

const RANGES = [
  { id: 12, label: "12w" },
  { id: 26, label: "26w" },
  { id: 52, label: "52w" },
  { id: 260, label: "5y" },
] as const;

export function PriceTrendChart({ data, phone }: { data: StationAnalytics; phone: boolean }) {
  const benchmarkName = useBenchmarkName();
  const [range, setRange] = useState<number>(phone ? 12 : 26);
  const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  const colours = dark
    ? { pump: "#2dd4bf", bench: "#94a3b8", grid: "#21434f", axis: "#a3bcc4" }
    : { pump: "#0f766e", bench: "#64748b", grid: "#d5e0e3", axis: "#3f5761" };
  const petroOnly = range === 260;
  const points = useMemo(() => data.trend.slice(-range), [data.trend, range]);
  const hasPump = points.some((point) => point.pumpMedian != null);
  const { kpis, meta } = data;
  const gap = kpis.pumpMedian != null && meta.petrojam != null ? kpis.pumpMedian - meta.petrojam : null;
  const wow = meta.petrojam != null && meta.petrojamPrev ? ((meta.petrojam - meta.petrojamPrev) / meta.petrojamPrev) * 100 : null;
  const yoy = meta.petrojam != null && meta.petrojamYearAgo ? ((meta.petrojam - meta.petrojamYearAgo) / meta.petrojamYearAgo) * 100 : null;
  const pumpMove = kpis.pumpMedian != null && kpis.pumpMedianPrev != null ? kpis.pumpMedian - kpis.pumpMedianPrev : null;

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-trend-title">
      <header className="an-panel-head flex-wrap">
        <h2 id="an-trend-title" className="an-panel-title">
          Trend
        </h2>
        <span className="an-legend">
          <span>
            <i className="an-line" /> Median pump
          </span>
          <span>
            <i className="an-line" data-dash /> {benchmarkName}
          </span>
        </span>
      </header>
      <div className="an-seg" role="group" aria-label="Trend range">
        {RANGES.map((item) => (
          <button key={item.id} type="button" className="fd-chip" aria-pressed={range === item.id} onClick={() => setRange(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="an-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={colours.grid} />
            <XAxis
              dataKey="week"
              tickFormatter={(value) => formatWeek(String(value)).replace(/ \d{4}$/, "")}
              tick={{ fontSize: 11, fill: colours.axis }}
              stroke={colours.grid}
              minTickGap={24}
            />
            <YAxis tick={{ fontSize: 11, fill: colours.axis }} width={44} domain={["auto", "auto"]} stroke={colours.grid} />
            <Tooltip formatter={(value, name) => [value == null ? "—" : formatJmd(Number(value)), name]} labelFormatter={(label) => formatWeek(String(label))} />
            <Line type="monotone" dataKey="petrojam" name={benchmarkName} stroke={colours.bench} strokeDasharray="6 5" dot={false} strokeWidth={2} connectNulls />
            {petroOnly ? null : (
              <Line type="monotone" dataKey="pumpMedian" name="Median pump" stroke={colours.pump} strokeWidth={3} connectNulls={false} dot={{ r: 3, fill: colours.pump }} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <dl className="an-facts">
        <div>
          <dt>{benchmarkName} this week</dt>
          <dd className="fd-num">{formatJmd(meta.petrojam)}</dd>
        </div>
        <div>
          <dt>Pump above {benchmarkName}</dt>
          <dd className="fd-num">{gap == null ? "—" : formatDelta(gap, meta.petrojam)}</dd>
        </div>
        <div>
          <dt>Pump vs last week</dt>
          <dd className="fd-num">{pumpMove == null ? "—" : formatDelta(pumpMove)}</dd>
        </div>
      </dl>
      <p className="an-foot">
        {!hasPump || petroOnly ? "No pump reports in this range. " : null}
        {wow == null ? null : `${benchmarkName} ${wow < 0 ? "fell" : "rose"} ${Math.abs(wow).toFixed(1)}% this week. `}
        {yoy == null ? null : `It is ${yoy < 0 ? "down" : "up"} ${Math.abs(yoy).toFixed(1)}% on a year ago.`}
      </p>
      <table className="sr-only">
        <caption>Trend numbers</caption>
        <thead>
          <tr>
            <th>Week</th>
            <th>{benchmarkName}</th>
            <th>Median pump</th>
            <th>Reports</th>
            <th>Stations</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.week}>
              <td>{point.week}</td>
              <td>{point.petrojam ?? "—"}</td>
              <td>{point.pumpMedian ?? "—"}</td>
              <td>{point.reports}</td>
              <td>{point.stations}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
