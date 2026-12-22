// Reasons (30 days) (plan §5.7, R1.3): how often each reason flagged a price report in the last 30 days.
// Numbers come from places.price_engine_overview().reasons (GET /admin/prices/overview). Codes that share a word are added together.
import { reasonWord } from "../fuel-prices/pricesApi";
import { useReasonCounts } from "./useStationAnalytics";

export function ReasonsPanel() {
  const query = useReasonCounts();
  const merged = new Map<string, number>();
  for (const [code, n] of Object.entries(query.data ?? {})) {
    const word = reasonWord(code);
    merged.set(word, (merged.get(word) ?? 0) + n);
  }
  const rows = [...merged.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = rows[0]?.[1] ?? 0;

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-reasons-title">
      <header className="an-panel-head">
        <h2 id="an-reasons-title" className="an-panel-title">
          Reasons (30 days)
        </h2>
      </header>
      {query.isError && !query.data ? (
        <div className="an-inline-error" role="alert">
          <span>Couldn't load the reasons.</span>
          <button type="button" className="fd-btn fd-btn-ghost an-btn-sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
            Try again
          </button>
        </div>
      ) : !query.data ? (
        <div className="space-y-4" aria-busy aria-label="Loading the reasons">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="an-skel" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="an-empty">No price report was flagged in the last 30 days.</p>
      ) : (
        <ul className="an-bars">
          {rows.map(([word, n], i) => (
            <li key={word} className="an-bar-row an-bar-static">
              <span className="an-bar-line">
                <span className="truncate">{word}</span>
                <span className="fd-num font-bold tabular-nums">{n}</span>
              </span>
              <span className="an-track" aria-hidden>
                <span className="an-fill" data-tone={i === 0 ? "high" : n * 2 >= top ? "mid" : "low"} style={{ width: `${Math.max(6, (n / top) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
