// One published price (plan §5.5). Look: Stitch "Fuel control room" published_price_drawer (desktop) + published_price_full_screen (phone).
// Desktop: right drawer. Phone: full screen with a back arrow.
import { useEffect, useState } from "react";
import { ArrowLeft, ExternalLink, X } from "lucide-react";
import { LoadError, gradeLabel } from "../fuel-kit/FuelKit";
import { CONFIDENCE_WORD, SOURCE_WORD, day, jmd, useHistory, type PriceHistory } from "./pricesApi";
import "./pricesTabs.css";

function useIsPhone() {
  const query = "(max-width: 767px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

export function PublishedPriceSheet({
  placeId,
  grade,
  onClose,
  onOpenStation,
}: {
  placeId: string;
  grade: string;
  onClose: () => void;
  onOpenStation?: (placeId: string) => void;
}) {
  const history = useHistory(placeId, grade);
  const h = history.data;
  const phone = useIsPhone();
  const name = h?.place_name ?? "Price";

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const sub = [gradeLabel(grade), h?.parish_name].filter(Boolean).join(" · ");

  return (
    <>
      <div className="fd-overlay" onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-full pt-sheet" role="dialog" aria-modal="true" aria-label={name}>
        <div className="fd-sheet-head md:hidden">
          <button type="button" className="fd-icon-btn fd-icon-btn-lg" aria-label="Back" onClick={onClose}>
            <ArrowLeft size={22} />
          </button>
          <p className="fd-heading flex-1 text-center text-xl font-bold">Price</p>
          <span className="w-12" aria-hidden />
        </div>

        {/* Desktop header */}
        <div className="pt-head max-md:hidden">
          <div className="flex-1 min-w-0">
            <h2 className="pt-title">{h ? h.place_name : "Loading…"}</h2>
            <p className="mt-1 fd-muted">{sub}</p>
          </div>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="pt-body">
          {history.isError && !h ? (
            <LoadError what="this price" onRetry={() => void history.refetch()} busy={history.isFetching} />
          ) : !h ? (
            <div className="space-y-4" aria-busy aria-label="Loading price">
              {[140, 260, 180].map((height, i) => (
                <div key={i} className="pt-card animate-pulse" style={{ height }} />
              ))}
            </div>
          ) : (
            <>
              <CurrentCard h={h} sub={sub} />
              <ChartCard h={h} phone={phone} />
              <ReportsCard h={h} />
            </>
          )}
        </div>

        {onOpenStation ? (
          <div className="pt-foot">
            <button type="button" className="fd-btn fd-btn-secondary" onClick={() => onOpenStation(placeId)}>
              Open station <ExternalLink size={18} aria-hidden />
            </button>
          </div>
        ) : null}
      </section>
    </>
  );
}

function CurrentCard({ h, sub }: { h: PriceHistory; sub: string }) {
  const c = h.current;
  return (
    <div className="pt-card">
      <div className="md:hidden mb-3">
        <h2 className="pt-title">{h.place_name}</h2>
        <p className="mt-1 fd-muted">{sub}</p>
      </div>
      {c ? (
        <>
          <p className="pt-price">{jmd(c.price_per_litre)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.outdated || !c.live ? (
              <span className="fd-pill pt-pill" data-tone="outdated">
                Outdated
              </span>
            ) : (
              <span className="fd-pill pt-pill" data-tone="live">
                <span className="pt-live-dot" aria-hidden /> Live
              </span>
            )}
            {c.confidence ? (
              <span className="fd-pill pt-pill" data-tone="plain">
                {CONFIDENCE_WORD[c.confidence] ?? c.confidence} confidence
              </span>
            ) : null}
            {c.report_count != null ? (
              <span className="fd-pill pt-pill" data-tone="plain">
                {c.report_count} {c.report_count === 1 ? "report" : "reports"}
              </span>
            ) : null}
          </div>
          {c.valid_until ? <p className="mt-3 fd-muted">Valid until {day(c.valid_until)}</p> : null}
        </>
      ) : (
        <p className="text-lg font-semibold fd-muted">No published price</p>
      )}
    </div>
  );
}

const shortDay = new Intl.DateTimeFormat("en-JM", { timeZone: "UTC", day: "numeric", month: "short" });
function weekWord(iso: string) {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? "" : shortDay.format(d);
}

function ChartCard({ h, phone }: { h: PriceHistory; phone: boolean }) {
  const weeks = h.weeks;
  const prices = weeks.map((w) => w.price).filter((v): v is number => v != null);
  const benches = weeks.map((w) => w.benchmark).filter((v): v is number => v != null);
  const all = [...prices, ...benches];

  const W = 600;
  const H = 240;
  const left = 76;
  const right = 12;
  const top = 12;
  const bottom = 36;
  const n = weeks.length;

  let chart: React.ReactNode = null;
  if (n && all.length) {
    let lo = Math.min(...all);
    let hi = Math.max(...all);
    if (hi - lo < 1) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    const x = (i: number) => left + (n === 1 ? (W - left - right) / 2 : (i * (W - left - right)) / (n - 1));
    const y = (v: number) => top + ((hi - v) * (H - top - bottom)) / (hi - lo);
    const ticks = [0, 1, 2, 3].map((t) => lo + ((hi - lo) * t) / 3);

    const segments = (pick: (w: PriceHistory["weeks"][number]) => number | null) => {
      const out: string[] = [];
      let cur: string[] = [];
      weeks.forEach((w, i) => {
        const v = pick(w);
        if (v == null) {
          if (cur.length) out.push(cur.join(" "));
          cur = [];
        } else cur.push(`${cur.length ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`);
      });
      if (cur.length) out.push(cur.join(" "));
      return out;
    };
    const lone = weeks
      .map((w, i) => ({ v: w.price, i }))
      .filter(({ v, i }) => v != null && weeks[i - 1]?.price == null && weeks[i + 1]?.price == null);
    let lastIdx = -1;
    weeks.forEach((w, i) => {
      if (w.price != null) lastIdx = i;
    });

    const mid = Math.floor((n - 1) / 2);
    const xLabels = phone
      ? [
          { i: 0, t: `${n}w ago`, a: "start" as const },
          { i: mid, t: `${n - mid}w ago`, a: "middle" as const },
          { i: n - 1, t: "Today", a: "end" as const },
        ]
      : [
          { i: 0, t: weekWord(weeks[0].week), a: "start" as const },
          { i: mid, t: weekWord(weeks[mid].week), a: "middle" as const },
          { i: n - 1, t: weekWord(weeks[n - 1].week), a: "end" as const },
        ];

    const last = lastIdx >= 0 ? weeks[lastIdx].price : null;
    const first = weeks.find((w) => w.price != null)?.price ?? null;
    const label = prices.length
      ? `This station's price over the last ${n} weeks: from ${jmd(first)} to ${jmd(last)}, lowest ${jmd(Math.min(...prices))}, highest ${jmd(Math.max(...prices))}.`
      : `Benchmark over the last ${n} weeks. This station had no published price.`;

    chart = (
      <svg className="pt-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="pt-grid" x1={left} x2={W - right} y1={y(t)} y2={y(t)} />
            <text className="pt-axis" x={left - 8} y={y(t) + 4} textAnchor="end">
              {jmd(t)}
            </text>
          </g>
        ))}
        {xLabels.map((l) => (
          <text key={l.i + l.a} className="pt-axis" x={x(l.i)} y={H - 10} textAnchor={l.a}>
            {l.t}
          </text>
        ))}
        {segments((w) => w.benchmark).map((d, i) => (
          <path key={`b${i}`} className="pt-bench" d={d} />
        ))}
        {segments((w) => w.price).map((d, i) => (
          <path key={`p${i}`} className="pt-line" d={d} />
        ))}
        {lone.map(({ v, i }) => (
          <circle key={`l${i}`} className="pt-dot" cx={x(i)} cy={y(v as number)} r={3.5} />
        ))}
        {lastIdx >= 0 && last != null ? (
          <>
            <circle className="pt-dot-ring" cx={x(lastIdx)} cy={y(last)} r={10} />
            <circle className="pt-dot" cx={x(lastIdx)} cy={y(last)} r={5} />
          </>
        ) : null}
      </svg>
    );
  }

  return (
    <div className="pt-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl font-bold fd-heading">Last 12 weeks</h3>
        <div className="pt-legend" aria-hidden>
          <span>
            <i /> This station
          </span>
          <span>
            <i data-dash /> Benchmark
          </span>
        </div>
      </div>
      {!prices.length ? <p className="mt-3 fd-muted">No published prices in the last 12 weeks.</p> : null}
      {chart}
    </div>
  );
}

function ReportsCard({ h }: { h: PriceHistory }) {
  return (
    <div>
      <h3 className="mb-3 text-xl font-bold fd-heading">Recent reports</h3>
      <div className="pt-card !py-2">
        {h.reports.length ? (
          <ul className="pt-reports">
            {h.reports.map((r, i) => (
              <li key={`${r.reported_at}-${i}`}>
                <span className="w-[96px] shrink-0">{day(r.reported_at)}</span>
                <span className="flex-1 fd-num font-semibold tabular-nums">{jmd(r.price_per_litre)}</span>
                {r.status === "rejected" ? (
                  <span className="text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
                    Rejected
                  </span>
                ) : null}
                <span className="fd-pill pt-pill" data-tone="plain">
                  {SOURCE_WORD[r.source] ?? r.source}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 fd-muted">No reports yet.</p>
        )}
      </div>
    </div>
  );
}
