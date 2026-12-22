// Data trust: the real numbers behind this week's prices (newest report, report outcomes, reporters, sources,
// outdated live prices, when the benchmark last synced). No narrative.
import { useBenchmarkName } from "../refineries/useRefineries";
import { formatWeek, formatWhen } from "./stationAnalyticsFormat";
import type { StationAnalytics } from "./stationAnalyticsApi";

export function DataTrustCard({ data }: { data: StationAnalytics }) {
  const benchmarkName = useBenchmarkName();
  const when = formatWhen(data.meta.lastReportAt);
  const t = data.trust;
  const stale = (() => {
    if (!data.meta.latestPetrojamDate) return true;
    const then = new Date(`${data.meta.latestPetrojamDate}T00:00:00Z`).getTime();
    return Date.now() - then > 8 * 86_400_000;
  })();

  return (
    <section className="fd-card fd-panel an-panel" aria-labelledby="an-trust-title">
      <header className="an-panel-head">
        <h2 id="an-trust-title" className="an-panel-title">
          Data trust
        </h2>
      </header>
      <dl className="an-kv">
        <div>
          <dt>Newest pump report</dt>
          <dd title={when.exact}>{when.relative}</dd>
        </div>
        <div>
          <dt>Reports this week</dt>
          <dd>
            {t.accepted} accepted · {t.duplicate} duplicate · {t.rejected} rejected · {t.review} to review
          </dd>
        </div>
        <div>
          <dt>Reporters</dt>
          <dd>
            {t.reporters}
            {t.topReporterShare > 0.5 ? (
              <span className="fd-pill an-flag ml-2">{t.reporters === 1 ? "1 reporter supplies all" : `Top reporter ${Math.round(t.topReporterShare * 100)}%`}</span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Sources</dt>
          <dd>
            Fleet {t.fleet} · Plug {t.plug}
          </dd>
        </div>
        <div>
          <dt>Live prices that may be outdated</dt>
          <dd>
            {t.outdated} of {t.live}
          </dd>
        </div>
        <div>
          <dt>{benchmarkName} last synced</dt>
          <dd data-tone={stale ? "warn" : undefined}>{formatWeek(data.meta.latestPetrojamDate)}</dd>
        </div>
      </dl>
    </section>
  );
}
