/**
 * Driver Overview tab — integrity banner, metrics grid, distance gauges.
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { OverviewMetricsGrid } from '../OverviewMetricsGrid';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneAlertSheet } from '../../phone/PhoneAlertSheet';
import { DistanceByPlatform } from '../DistanceByPlatform';
import type { LedgerDriverOverview } from '../../../types/data';

export type DriverOverviewTabProps = {
  driverStatus?: string;
  ledgerOverview: LedgerDriverOverview | null;
  ledgerOverviewLoaded: boolean;
  serverTripsLoaded: boolean;
  repairInProgress: boolean;
  repairResult: any;
  tripGapDiagLoading: boolean;
  onTripLedgerGapDiagnostic: () => void;
  /** Gate Repair Now — transactions.edit or data.backfill */
  canRepairLedger?: boolean;
  onRepairLedger: () => void;
  resolvedFinancials: any;
  metrics: any;
  isToday: boolean;
  driverId: string;
  walletRange: { startDate: string; endDate: string } | null;
  platformFilterAllPlatforms: boolean;
};

export function DriverOverviewTab({
  driverStatus,
  ledgerOverview,
  ledgerOverviewLoaded,
  serverTripsLoaded,
  repairInProgress,
  repairResult,
  tripGapDiagLoading,
  onTripLedgerGapDiagnostic,
  canRepairLedger = false,
  onRepairLedger,
  resolvedFinancials,
  metrics,
  isToday,
  driverId,
  walletRange,
  platformFilterAllPlatforms,
}: DriverOverviewTabProps) {
  const phone = usePhoneFrame() !== null;
  const distance = <DistanceByPlatform perPlatformDistance={metrics.perPlatformDistance} loading={!serverTripsLoaded} bare={phone} />;
  const missing = ledgerOverview?.completeness?.missingCount;
  return (
    <div className="space-y-6">
      {/* The inactive note now sits once, under the driver header (no second pulsing banner here). */}
      {ledgerOverview?.completeness && !ledgerOverview.completeness.isComplete && (
        <PhoneAlertSheet
          id="driver-missing-money"
          tone="warning"
          title={missing === 1 ? '1 completed trip has no money recorded' : `${missing} completed trips have no money recorded`}
        >
        <div className="rfd" role="status">
          <div className="flex flex-col gap-4 rounded-[24px] border border-violet-200 bg-[#f3f0ff] p-5 md:flex-row md:items-center md:gap-4 md:px-6 md:py-4 dark:border-violet-900 dark:bg-violet-950/30">
            <div className="flex min-w-0 flex-1 items-start gap-3 md:items-center">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[var(--rfd-primary)] md:h-auto md:w-auto md:bg-transparent dark:bg-violet-900/40">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">
                  {ledgerOverview.completeness.missingCount === 1
                    ? '1 completed trip has no money recorded'
                    : `${ledgerOverview.completeness.missingCount} completed trips have no money recorded`}
                </p>
                {(() => {
                  const parts = Object.entries(
                    (ledgerOverview.completeness.byPlatform || {}) as Record<string, { trips: number; ledger: number }>,
                  )
                    .filter(([, v]) => v.trips !== v.ledger)
                    .map(([p, v]) => `${p} ${v.ledger} of ${v.trips}`);
                  return parts.length ? (
                    <p className="mt-0.5 text-[13px] text-[var(--rfd-body)]">Recorded so far: {parts.join(' · ')}</p>
                  ) : null;
                })()}
                {repairResult?.success && (
                  <p className="mt-1 flex items-center gap-1 text-[13px] text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Repaired — {repairResult.stats?.ledgerRowsWritten || 0} money lines added from{' '}
                    {repairResult.stats?.tripsLoaded || 0} trips.
                  </p>
                )}
                {repairResult?.success === false && (
                  <p className="mt-1 text-[13px] text-rose-700">Couldn&apos;t repair: {repairResult.error}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <button
                type="button"
                className="rfd-btn rfd-btn-secondary rfd-btn-sm max-md:w-full"
                onClick={onTripLedgerGapDiagnostic}
                disabled={tripGapDiagLoading}
              >
                {tripGapDiagLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {tripGapDiagLoading ? 'Checking…' : 'Details'}
              </button>
              {canRepairLedger && (
                <button
                  type="button"
                  className="rfd-btn rfd-btn-primary max-md:w-full md:min-w-[112px]"
                  onClick={onRepairLedger}
                  disabled={repairInProgress}
                >
                  {repairInProgress ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  {repairInProgress ? 'Repairing…' : 'Repair'}
                </button>
              )}
            </div>
          </div>
        </div>
        </PhoneAlertSheet>
      )}

      <OverviewMetricsGrid
        resolvedFinancials={resolvedFinancials}
        metrics={metrics}
        uberPaymentCsvRollup={metrics.uberPaymentCsvRollup}
        earningsLoading={!ledgerOverviewLoaded}
        tripsLoading={!serverTripsLoaded}
        tollsLoading={!ledgerOverviewLoaded}
        isToday={!!isToday}
        driverId={driverId}
        walletRange={walletRange}
        platformFilterAllPlatforms={platformFilterAllPlatforms}
        distance={distance}
      />

      {phone ? null : distance}
    </div>
  );
}
