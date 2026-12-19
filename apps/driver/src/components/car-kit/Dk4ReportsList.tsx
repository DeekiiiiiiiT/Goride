// Section 06 (Stitch P2 my_reports_service_light_log): report cards in the Cockpit look.
import { Check, Clock, Eye, Smartphone } from 'lucide-react';
import type { DriverReportRow } from '../../services/driverInventoryApi';
import { humanizeIssue } from './carKitDisplay';
import { kitItemIcon } from './Dk1KitItemRows';
import { Chip } from '../fleet/expenses/ExpenseListParts';
import { CockpitEmpty, CockpitLoadingRows } from '../cockpit/CockpitState';

function formatDay(iso?: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');
}

function ReportChip({ r }: { r: DriverReportRow }) {
  if (r.status === 'fixed') return <Chip tone="mint" icon={Check}>Fixed</Chip>;
  if (r.onPhone) return <Chip tone="gold" icon={Smartphone}>On this phone</Chip>;
  if (r.status === 'seen') return <Chip tone="gold" icon={Eye}>Seen by fleet</Chip>;
  return <Chip tone="neutral" icon={Clock}>Reported</Chip>;
}

export function Dk4ReportsList({
  reports,
  loading,
  onOpenReport,
}: {
  reports: DriverReportRow[];
  loading?: boolean;
  /** Kept for callers; the counts sit on the filter now. */
  hideSummary?: boolean;
  onOpenReport?: (report: DriverReportRow) => void;
}) {
  if (loading) return <CockpitLoadingRows rows={3} />;
  if (!reports.length) return <CockpitEmpty title="No reports yet" />;

  return (
    <ul className="flex flex-col gap-4" aria-label="Reports">
      {reports.map((r) => {
        const title = r.displayName ?? r.itemLabel ?? 'Kit item';
        const Icon = kitItemIcon(title);
        const day = formatDay(r.createdAt);
        return (
          <li key={r.id ?? r.reportNo} className="ck-glass rounded-3xl p-5">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
                <Icon className={`h-6 w-6 ${r.status === 'fixed' ? 'ck-accent' : 'ck-gold'}`} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-[18px] font-semibold leading-tight ck-text">{title}</p>
                  <ReportChip r={r} />
                </div>
                <p className="mt-1 text-[15px] ck-muted">{humanizeIssue(r.issue)}</p>
                {day ? <p className="text-[14px] ck-muted">{day}</p> : null}
              </div>
            </div>
            {r.fleetReply ? (
              <p className="mt-3 rounded-2xl border border-[var(--ck-raised-border)] px-4 py-3 text-[14px] ck-text">{r.fleetReply}</p>
            ) : null}
            {onOpenReport ? (
              <button type="button" className="ck-btn ck-btn-secondary mt-4 w-full !min-h-12" onClick={() => onOpenReport(r)}>
                View update
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
