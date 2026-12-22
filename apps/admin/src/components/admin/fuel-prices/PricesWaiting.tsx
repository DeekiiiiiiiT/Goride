// Prices › Waiting on station (plan §5.5). Look: Stitch "Fuel control room" prices_waiting_on_station (desktop + phone).
// Price reports whose station isn't verified yet, grouped by the check (or place) they wait on.
import { CheckCircle2 } from "lucide-react";
import { ListSkeleton, LoadError, StateCard, gradeColour, gradeLabel } from "../fuel-kit/FuelKit";
import { day, jmd, useWaiting } from "./pricesApi";
import "./pricesTabs.css";

const WHY_WORD: Record<string, string> = {
  pending_station: "Pending",
  outside_fence: "Outside the fence",
  no_station: "No station",
  gps_unclear: "GPS unclear",
};

export function PricesWaiting({ onOpenCheck }: { onOpenCheck: (checkId: string | null, placeId: string | null) => void }) {
  const waiting = useWaiting();
  const groups = waiting.data?.groups ?? [];

  if (waiting.isError && !waiting.data) return <LoadError what="waiting prices" onRetry={() => void waiting.refetch()} busy={waiting.isFetching} />;
  if (!waiting.data) return <ListSkeleton label="Loading waiting prices" rows={3} />;
  if (!groups.length)
    return <StateCard tone="success" icon={<CheckCircle2 size={36} />} title="Nothing waiting" text="Every price report has a verified station." />;

  return (
    <div className="space-y-4" aria-label="Waiting on station">
      {waiting.isError ? (
        <p role="alert" className="text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
          Couldn't refresh. Showing the last list.
        </p>
      ) : null}
      {groups.map((g) => {
        const why = g.why ? WHY_WORD[g.why] : undefined;
        const canOpen = g.check_id != null || g.place_id != null;
        return (
          <section key={g.key} className="fd-card fd-panel" aria-label={g.name}>
            <div className="pt-group-head">
              <span className="fd-dot" aria-hidden />
              <div className="flex flex-1 min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="pt-group-name">{g.name}</h3>
                {why ? (
                  <span className="fd-pill pt-pill" data-tone="why" data-why={g.why ?? undefined}>
                    {why}
                  </span>
                ) : null}
              </div>
              {canOpen ? (
                <button type="button" className="fd-btn fd-btn-secondary !px-4" onClick={() => onOpenCheck(g.check_id, g.place_id)}>
                  Open check
                </button>
              ) : null}
            </div>
            <ul>
              {g.reports.map((r) => (
                <li key={`${r.source}-${r.report_id}`} className="pt-wrow">
                  <span className="pt-gbar" style={{ background: gradeColour(r.grade) }} aria-hidden />
                  <span className="flex-1 min-w-0 truncate">{gradeLabel(r.grade)}</span>
                  <span className="fd-num font-semibold tabular-nums">{jmd(r.price_per_litre)}</span>
                  <span className="fd-muted w-[96px] text-right whitespace-nowrap max-md:w-auto">{day(r.reported_at)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
