// By brand (plan §5.7): median pump price per brand. Bars run from the cheapest brand to the dearest (no fixed scale).
// Tap a brand to filter the whole page to it; tap it again to clear.
import { formatJmd } from "./stationAnalyticsFormat";
import type { StationAnalytics } from "./stationAnalyticsApi";

export function BrandBars({
  brands,
  selected,
  onSelect,
}: {
  brands: StationAnalytics["brands"];
  selected: string;
  onSelect: (brandId: string) => void;
}) {
  const priced = brands.filter((brand) => brand.priced > 0 && brand.median != null);
  const empty = brands.filter((brand) => brand.priced === 0);
  const prices = priced.map((brand) => brand.median as number);
  const lo = prices.length ? Math.min(...prices) : 0;
  const hi = prices.length ? Math.max(...prices) : 0;
  const width = (price: number) => (hi === lo ? 70 : 25 + ((price - lo) / (hi - lo)) * 75);

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-brand-title">
      <header className="an-panel-head">
        <h2 id="an-brand-title" className="an-panel-title">
          By brand
        </h2>
        <span className="an-chip">Median J$/L</span>
      </header>
      {priced.length === 0 ? (
        <p className="an-empty">No brand has a pump price this week.</p>
      ) : (
        <ul className="an-bars">
          {priced.map((brand) => {
            const id = brand.brandId || "none";
            const on = selected === id;
            const price = brand.median as number;
            const tone = priced.length > 1 && price === hi ? "high" : priced.length > 1 && price === lo ? "low" : undefined;
            return (
              <li key={id}>
                <button
                  type="button"
                  className="an-bar-row"
                  aria-pressed={on}
                  onClick={() => onSelect(on ? "" : id)}
                  aria-label={`${brand.name}: ${formatJmd(price)}, ${brand.priced} of ${brand.stations} stations priced`}
                >
                  <span className="an-bar-line">
                    <span className="truncate font-semibold">{brand.name}</span>
                    <span className="an-bar-meta">
                      {brand.priced}/{brand.stations}
                    </span>
                    <span className="an-price fd-num" data-tone={tone === "low" ? "low" : undefined}>
                      {formatJmd(price)}
                    </span>
                  </span>
                  <span className="an-track" aria-hidden>
                    <span className="an-fill" data-tone={tone === "high" ? "high" : undefined} style={{ width: `${width(price)}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {empty.length > 0 ? (
        <p className="an-foot">
          <span className="font-semibold">No price yet:</span> {empty.map((brand) => `${brand.name} (${brand.stations})`).join(", ")}
        </p>
      ) : null}
    </section>
  );
}
