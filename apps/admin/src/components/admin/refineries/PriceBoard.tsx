// Refineries › Price board (plan §5.6): one tile per product for the chosen week, with week paging.
// Look: Stitch "Fuel control room" refineries (desktop tiles in 3 columns, phone a list).
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Board } from "./refineriesApi";
import { changeWord, formatJmd, formatWeek, productColour } from "./refineryFormat";

export function PriceBoard({ board, onWeek }: { board: Board; onWeek: (week: string) => void }) {
  const weeks = [...(board.weeks || [])].map((w) => w.slice(0, 10)).sort();
  const current = (board.week || "").slice(0, 10);
  const index = weeks.indexOf(current);
  const priced = board.products.filter((p) => p.price != null);

  return (
    <section className="fd-card fd-panel" aria-label="Price board">
      <div className="rf-head">
        <h2>Price board</h2>
        {weeks.length ? (
          <div className="rf-pager">
            <button type="button" aria-label="Earlier week" disabled={index <= 0} onClick={() => index > 0 && onWeek(weeks[index - 1])}>
              <ChevronLeft size={18} />
            </button>
            <label>
              <span className="rf-sr">Week</span>
              <select value={current} onChange={(e) => onWeek(e.target.value)}>
                {[...weeks].reverse().map((w) => (
                  <option key={w} value={w}>
                    Week of {formatWeek(w)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" aria-label="Later week" disabled={index < 0 || index >= weeks.length - 1} onClick={() => index >= 0 && index < weeks.length - 1 && onWeek(weeks[index + 1])}>
              <ChevronRight size={18} />
            </button>
          </div>
        ) : null}
      </div>
      {priced.length === 0 ? (
        <p className="fd-muted">No prices for this week yet.</p>
      ) : (
        <ul className="rf-tiles" aria-label={`Prices for the week of ${formatWeek(current)}`}>
          {priced.map((p) => {
            const ch = changeWord(p.change);
            return (
              <li key={p.code} className="rf-tile" style={{ ["--rf-colour" as string]: productColour(p.code) }}>
                <div className="min-w-0">
                  <p className="rf-tile-name">
                    {p.label}
                    {p.revision ? (
                      <span className="rf-revised" title={`Revised ${formatWeek(p.revision.revisedAt)}, was ${formatJmd(p.revision.previous, 2)}`}>
                        Revised
                      </span>
                    ) : null}
                  </p>
                  <p className="rf-change max-md:hidden" data-dir={ch.dir}>
                    {ch.text}
                  </p>
                </div>
                <p className="rf-tile-price">
                  {formatJmd(p.price, 2)}
                  {ch.dir === "flat" ? null : (
                    <span className="rf-change md:hidden" data-dir={ch.dir}>
                      {` · ${ch.text}`}
                    </span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
