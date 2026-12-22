// Refineries › Trend (plan §5.6): range, products (up to 5) and compare refineries.
import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { BoardProduct, SeriesPoint } from "./refineriesApi";
import { formatJmd, formatWeek, productColour } from "./refineryFormat";

const RANGES = ["12w", "26w", "52w", "5y", "All"] as const;
export type TrendRange = (typeof RANGES)[number];
const RANGE_WORD: Record<TrendRange, string> = { "12w": "12 weeks", "26w": "26 weeks", "52w": "1 year", "5y": "5 years", All: "All" };
const COMPARE_COLOURS = ["#c2410c", "#0f766e", "#475569", "#1e3a5f", "#8d6e63"];

export function rangeStart(range: TrendRange, latest: string | null): string | null {
  if (range === "All" || !latest) return null;
  const days = range === "12w" ? 84 : range === "26w" ? 182 : range === "52w" ? 364 : 365 * 5;
  const date = new Date(`${latest.slice(0, 10)}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function RefineryTrendChart({
  products,
  points,
  picked,
  range,
  canCompare,
  compare,
  loading,
  onRange,
  onProducts,
  onCompare,
}: {
  products: BoardProduct[];
  points: SeriesPoint[];
  picked: string[];
  range: TrendRange;
  canCompare: boolean;
  compare: boolean;
  loading?: boolean;
  onRange: (range: TrendRange) => void;
  onProducts: (codes: string[]) => void;
  onCompare: (on: boolean) => void;
}) {
  // Compare mode answers one line per refinery for the first chosen product; otherwise one line per product.
  const { rows, lines } = useMemo(() => {
    const labelOf = (code: string) => products.find((p) => p.code === code)?.label ?? code;
    const byWeek = new Map<string, Record<string, string | number | null>>();
    const names = new Map<string, string>();
    for (const point of points) {
      const week = point.week.slice(0, 10);
      const row = byWeek.get(week) ?? { week };
      for (const item of point.products || []) row[item.code] = Number(item.price);
      if (point.refinery) {
        row[point.refinery] = point.price == null ? null : Number(point.price);
        names.set(point.refinery, point.name || point.refinery);
      }
      byWeek.set(week, row);
    }
    const out = [...byWeek.values()].sort((a, b) => String(a.week).localeCompare(String(b.week)));
    const ls = compare
      ? [...names.entries()].map(([key, name], i) => ({ key, name, colour: COMPARE_COLOURS[i % COMPARE_COLOURS.length] }))
      : picked.map((code) => ({ key: code, name: labelOf(code), colour: productColour(code) }));
    return { rows: out, lines: ls };
  }, [points, compare, picked, products]);

  function toggle(code: string) {
    if (compare) {
      onProducts([code]);
      return;
    }
    const next = picked.includes(code) ? picked.filter((c) => c !== code) : [...picked, code];
    if (next.length === 0 || next.length > 5) return;
    onProducts(next);
  }

  const longRange = range === "5y" || range === "All";

  return (
    <section className="fd-card fd-panel" aria-label="Trend">
      <div className="rf-head">
        <h2>Trend</h2>
        <div className="rf-seg" role="group" aria-label="Range">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={r === range} onClick={() => onRange(r)}>
              {RANGE_WORD[r]}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="rf-chips" role="group" aria-label={compare ? "Product to compare" : "Products (up to 5)"}>
          {products.map((p) => (
            <button key={p.code} type="button" className="fd-chip" aria-pressed={picked.includes(p.code)} onClick={() => toggle(p.code)}>
              <span className="rf-dot" style={{ ["--rf-colour" as string]: productColour(p.code) }} aria-hidden />
              {p.label}
            </button>
          ))}
        </div>
        {canCompare ? (
          <button type="button" role="switch" aria-checked={compare} className="pt-switch" onClick={() => onCompare(!compare)}>
            <span className="pt-switch-track" aria-hidden />
            Compare refineries
          </button>
        ) : null}
      </div>
      <div className="rf-chart" aria-busy={loading || undefined}>
        {rows.length === 0 ? (
          <p className="fd-muted pt-10 text-center">{loading ? "Loading the trend…" : "No prices in this range."}</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--fd-border)" strokeDasharray="4 4" vertical={false} />
              <XAxis
                dataKey="week"
                tickFormatter={(v) => formatWeek(String(v), longRange)}
                minTickGap={40}
                tick={{ fontSize: 12, fill: "var(--fd-muted)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis tickFormatter={(v) => `J$${Math.round(Number(v))}`} tick={{ fontSize: 12, fill: "var(--fd-muted)" }} width={56} axisLine={false} tickLine={false} domain={["auto", "auto"]} />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <div className="rf-tooltip">
                      <p className="font-semibold mb-1">Week of {formatWeek(String(label))}</p>
                      {payload.map((item) => (
                        <p key={String(item.dataKey)} className="flex justify-between gap-4" style={{ color: item.color }}>
                          <span>{lines.find((l) => l.key === item.dataKey)?.name}</span>
                          <span className="font-semibold tabular-nums">{formatJmd(Number(item.value), 2)}</span>
                        </p>
                      ))}
                    </div>
                  ) : null
                }
              />
              {lines.map((l) => (
                <Line key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.colour} strokeWidth={2.5} dot={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      <table className="rf-sr">
        <caption>Trend, last 8 weeks</caption>
        <thead>
          <tr>
            <th>Week</th>
            {lines.map((l) => (
              <th key={l.key}>{l.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(-8).map((row) => (
            <tr key={String(row.week)}>
              <td>{formatWeek(String(row.week))}</td>
              {lines.map((l) => (
                <td key={l.key}>{row[l.key] == null ? "—" : formatJmd(Number(row[l.key]), 2)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
