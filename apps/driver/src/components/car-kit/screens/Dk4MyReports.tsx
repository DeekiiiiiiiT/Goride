// Section 06 (Stitch P2 my_reports_service_light_log): My reports in the Cockpit look.
import { useMemo, useState, type ReactNode } from 'react';
import { Screen, ScreenTabs, TabPanel } from '../../frame/Screen';
import type { DriverReportRow } from '../../../services/driverInventoryApi';
import { Dk4ReportsList } from '../Dk4ReportsList';

type ReportFilter = 'all' | 'open' | 'resolved';

export function Dk4MyReports({
  reports = [],
  reportsLoading,
  onOpenReport,
  onBack,
  note,
}: {
  onBack: () => void;
  /** The saved-copy note; replaces the list when there is nothing on this phone. */
  note?: ReactNode;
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

  return (
    <Screen
      title="My reports"
      onBack={onBack}
      scrollKey={reportFilter}
      fixed={
        <ScreenTabs<ReportFilter>
          label="Filter reports"
          idBase="reports"
          tabs={[
            { id: 'all', label: 'All', count: total },
            { id: 'open', label: 'Open', count: open },
            { id: 'resolved', label: 'Resolved', count: resolved },
          ]}
          value={reportFilter}
          onChange={setReportFilter}
        />
      }
    >
      <TabPanel idBase="reports" tab={reportFilter} className="driver-car-kit-stitch">
        {note ?? <Dk4ReportsList reports={visibleReports} loading={reportsLoading} hideSummary onOpenReport={onOpenReport} />}
      </TabPanel>
    </Screen>
  );
}
