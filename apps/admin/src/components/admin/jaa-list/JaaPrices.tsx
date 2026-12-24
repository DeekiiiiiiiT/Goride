// JAA list → Prices: Stitch "JAA list: Prices". A table on desktop and tablet, cards on phone.
import type { JaaPriceRow } from "./jaaApi";
import { STATE_WORD, day, fuelOf, money, shortDay, tidyWords } from "./jaaFormat";

function State({ r }: { r: JaaPriceRow }) {
  return (
    <span className="fd-pill jl-badge" data-b={r.state}>
      {STATE_WORD[r.state]}
    </span>
  );
}

/** The one in use is bold: ours while it is live, JAA's while it fills a gap. */
export function JaaPrices({ rows, onOpen }: { rows: JaaPriceRow[]; onOpen: (siteId: string) => void }) {
  return (
    <>
      <div className="fd-glass jl-ptable max-md:hidden">
        <div className="jl-phead" aria-hidden>
          <span>Station</span>
          <span>Parish</span>
          <span>JAA price</span>
          <span>Price date</span>
          <span>Our price</span>
          <span className="text-right">State</span>
        </div>
        <ul className="space-y-2" aria-label="JAA prices">
          {rows.map((r) => (
            <li key={`${r.site_id}${r.fuel_label}`}>
              <button type="button" className="jl-prow" style={{ borderLeftColor: fuelOf(r.grade, r.fuel_label).colour }} onClick={() => onOpen(r.site_id)}>
                <span className="fd-heading font-bold min-w-0 break-words">{r.place_name ?? r.station_name}</span>
                <span className="text-sm fd-muted">{tidyWords(r.jaa_parish)}</span>
                <span className={`tabular-nums ${r.state === "filling" ? "font-bold" : ""}`}>{money(r.price)}</span>
                <span className="text-sm fd-muted">{day(r.price_date)}</span>
                <span className="flex flex-wrap items-center gap-2 tabular-nums">
                  {r.our_price == null ? (
                    <span className="fd-muted">None</span>
                  ) : (
                    <>
                      <span className={r.our_live ? "font-bold" : ""}>{money(r.our_price)}</span>
                      <span className="fd-pill jl-badge" data-b={r.our_live ? "filling" : "check"}>
                        {r.our_live ? "Live" : "Outdated"}
                      </span>
                    </>
                  )}
                </span>
                <span className="flex flex-col items-end gap-1 text-right">
                  <State r={r} />
                  {r.why ? <span className="text-xs fd-muted">{r.why}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <ul className="space-y-3 md:hidden" aria-label="JAA prices">
        {rows.map((r) => {
          const ours = r.state === "real";
          return (
            <li key={`${r.site_id}${r.fuel_label}`}>
              <button type="button" className="jl-pcard" style={{ borderLeftColor: fuelOf(r.grade, r.fuel_label).colour }} onClick={() => onOpen(r.site_id)}>
                <span className="flex-1 min-w-0 space-y-1.5">
                  <span className="fd-heading block font-bold break-words">{r.place_name ?? r.station_name}</span>
                  <State r={r} />
                  {r.why ? <span className="block text-xs fd-muted">{r.why}</span> : null}
                </span>
                <span className="shrink-0 text-right">
                  <span className={`fd-num block text-xl tabular-nums ${ours || r.state === "filling" ? "font-bold" : ""}`}>{money(ours ? r.our_price : r.price)}</span>
                  <span className="block text-xs fd-muted">
                    JAA {ours ? `${money(r.price)} ` : ""}· {shortDay(r.price_date)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
