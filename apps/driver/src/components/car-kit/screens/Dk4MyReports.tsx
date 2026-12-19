// Section 06 (Stitch P2 my_reports_service_light_log): My reports in the Cockpit look.
// The title and Back sit in the car kit's top bar.
import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { DriverReportRow } from '../../../services/driverInventoryApi';
import { Dk4ReportsList } from '../Dk4ReportsList';

type ReportFilter = 'all' | 'open' | 'resolved';

export function Dk4MyReports({
  reports = [],
  reportsLoading,
  onOpenReport,
}: {
  reports?: DriverReportRow[];
  reportsLoading?: boolean;
  onOpenReport?: (report: DriverReportRow) => void;
}) {
  const [reportFilter, setReportFilter] = useState<ReportFilter>('all');
  const total = reports.length;
  const open = reports.filter((r) => r.status !== 'fixed').length;
  const resolved = total - open;

  const visibleReports = useMemo(() => {
    if (reportFilter === 'open') return reports.filter((r) => r.status !== 'fixed');
    if (reportFilter === 'resolved') return reports.filter((r) => r.status === 'fixed');
    return reports;
  }, [reports, reportFilter]);

  const tabs: [ReportFilter, string, number][] = [
    ['all', 'All', total],
    ['open', 'Open', open],
    ['resolved', 'Resolved', resolved],
  ];

  return (
    <div className="driver-car-kit-stitch space-y-4 px-4 pb-4 pt-3">
      <div className="ck-segment" role="tablist" aria-label="Filter reports">
        {tabs.map(([key, label, count]) => {
          const active = reportFilter === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setReportFilter(key)}
              className={`!min-h-12 !text-[15px] ${active ? '!border-[var(--ck-mint)] !bg-[var(--ck-chip-active-bg)] ck-accent' : ''}`}
            >
              {active ? <Check className="h-4 w-4" aria-hidden /> : null}
              {label} {count}
            </button>
          );
        })}
      </div>
      <Dk4ReportsList reports={visibleReports} loading={reportsLoading} hideSummary onOpenReport={onOpenReport} />
    </div>
  );
}
