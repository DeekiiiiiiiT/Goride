/**
 * Driver Detail tab list + Suspense bodies (Round 4 Phase 3).
 * Shell owns period / permissions / header; this owns tab wiring only.
 */
import { usePlan } from '../../plan/PlanContext';
import React, { Suspense } from 'react';
import { format } from 'date-fns';
import { useActiveTabInView } from './look/useActiveTabInView';
import { PhoneFixed } from '../phone/PhoneFrame';
import type { DateRange } from 'react-day-picker';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { TabLoadingSkeleton } from '../ui/TabLoadingSkeleton';
import type { PeriodWeekOption } from '../../utils/periodWeekOptions';
import type {
  DriverMetrics,
  FinancialTransaction,
  QuotaConfig,
  Trip,
} from '../../types/data';
import { useFeatureFlags } from '../auth/FeatureFlagContext';
import { DriverLoadError } from './DriverLoadError';
import type { DriverLoadErrorGroup } from './useDriverLoadErrors';
const DriverProfileTab = React.lazy(() =>
  import('./tabs/DriverProfileTab').then((m) => ({ default: m.DriverProfileTab })),
);
const DriverServiceQualityTab = React.lazy(() =>
  import('./tabs/DriverServiceQualityTab').then((m) => ({ default: m.DriverServiceQualityTab })),
);
const DriverCashWalletTab = React.lazy(() =>
  import('./tabs/DriverCashWalletTab').then((m) => ({ default: m.DriverCashWalletTab })),
);
const DriverOverviewTab = React.lazy(() =>
  import('./tabs/DriverOverviewTab').then((m) => ({ default: m.DriverOverviewTab })),
);
const DriverFinancialsTab = React.lazy(() =>
  import('./tabs/DriverFinancialsTab').then((m) => ({ default: m.DriverFinancialsTab })),
);
const DriverActivityTab = React.lazy(() =>
  import('./tabs/DriverActivityTab').then((m) => ({ default: m.DriverActivityTab })),
);

/** One tab: a borderless 44px chip on phones, a bordered pill from tablet up; active = brand gradient. */
const TAB_CLASS =
  'h-11 flex-none shrink-0 whitespace-nowrap rounded-xl border-0 px-4 text-[15px] font-semibold text-[var(--rfd-body)] shadow-none transition-colors hover:bg-[var(--rfd-hover)] hover:text-[var(--rfd-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rfd-primary)] focus-visible:ring-0 md:rounded-full md:border-[1.5px] md:border-[var(--rfd-border)] md:bg-[var(--rfd-card)] md:px-5 md:text-[var(--rfd-ink)] data-[state=active]:border-transparent data-[state=active]:bg-[image:var(--rfd-gradient)] data-[state=active]:text-white data-[state=active]:shadow-[var(--rfd-glow)] dark:data-[state=active]:bg-[image:var(--rfd-gradient)] dark:data-[state=active]:text-white';

/** Tab body placeholder while a tab's code downloads (same shape as the tab). */
const SpinFallback = <TabLoadingSkeleton />;

export type DriverDetailTabsProps = {
  activeTab: string;
  onTabChange: (tab: string) => void;
  performanceLoading: boolean;
  driverId: string;
  driverName: string;
  driver?: any;
  canRepairLedger: boolean;
  canEditTransactions: boolean;
  canEditDrivers: boolean;
  profileSubTab: 'documents' | 'personal-info' | 'notes';
  ledgerOverview: any;
  ledgerOverviewLoaded: boolean;
  serverTripsLoaded: boolean;
  repairInProgress: boolean;
  repairResult: any;
  tripGapDiagLoading: boolean;
  onTripLedgerGapDiagnostic: () => void;
  onRepairLedger: () => void;
  resolvedFinancials: any;
  metrics: any;
  isToday: boolean;
  ledgerDateRangeStrings: { startDate: string; endDate: string } | null;
  selectedPlatforms: Set<string>;
  transactions: FinancialTransaction[];
  allTrips: Trip[];
  quotaConfig: QuotaConfig | null;
  csvMetrics?: DriverMetrics[];
  /** Money totals use the platform upload figures, so these tabs wait until they arrive. */
  csvMetricsLoading?: boolean;
  financialDateRange?: DateRange;
  onPeriodWeekSelect: (week: PeriodWeekOption) => void;
  sharedFinancialBundle: any;
  walletPayoutPeriodRows: any;
  walletCashWeeks: any[];
  walletCollectionTotals: any;
  walletView: 'ledger' | 'settlements';
  setWalletView: (v: 'ledger' | 'settlements') => void;
  callOutstandingByMonday: Record<string, any>;
  setPaymentModalState: (s: any) => void;
  setWriteOffModalState: (s: any) => void;
  setPayoutModalState: (s: any) => void;
  handleDeleteTransaction: (id: string) => void;
  paymentsLogTab: 'cash' | 'bank';
  setPaymentsLogTab: (t: 'cash' | 'bank') => void;
  cashReceivedTransactions: FinancialTransaction[];
  bankTransferTransactions: FinancialTransaction[];
  activePaymentTransactions: FinancialTransaction[];
  groupedPaymentTransactions: any[];
  expandedPaymentGroups: Set<string>;
  togglePaymentGroup: (key: string) => void;
  openWalletPeriodPrefill: any;
  openFleetOwesPrefill: any;
  handleVerifyTransaction: (id: string) => void;
  handleEditTransaction: (tx: FinancialTransaction) => void;
  periodCompletedFromOps: number | null;
  operationalTotals: { cancelledCount: number; tripCount: number };
  /** B-04: data groups whose load failed — the tab shows an error instead of zeros. */
  loadErrors?: Set<DriverLoadErrorGroup>;
  onRetryLoad?: (groups: DriverLoadErrorGroup[]) => void;
  retryingLoad?: boolean;
};

export function DriverDetailTabs(p: DriverDetailTabsProps) {
  const tabRowRef = useActiveTabInView();
  const { isModuleEnabled } = useFeatureFlags();
  const activityEnabled = isModuleEnabled('driver_activity');
  const paid = usePlan().has('driver_pay');
  const tab = !paid && (p.activeTab === 'financial' || p.activeTab === 'wallet') ? 'overview' : p.activeTab;
  const loadError = (groups: DriverLoadErrorGroup[], what: string) => {
    const failed = groups.filter((g) => p.loadErrors?.has(g));
    if (!failed.length) return null;
    return (
      <DriverLoadError
        what={what}
        retrying={p.retryingLoad}
        onRetry={() => p.onRetryLoad?.(failed)}
      />
    );
  };
  const overviewError = loadError(['trips', 'overview'], "this driver's overview");
  const qualityError = loadError(['trips'], "this driver's trips");
  const moneyError = loadError(['money'], "this driver's money records");
  const moneyWaiting = p.csvMetricsLoading ? SpinFallback : null;

  return (
    <Tabs value={tab} className="space-y-4" onValueChange={p.onTabChange}>
      {/* Stitch tab strip: pills from tablet up; on phones one scrolling row inside its own box. */}
      <PhoneFixed>
      <div ref={tabRowRef}>
      <TabsList
        aria-label="Driver sections"
        className="rfd flex h-auto w-full items-center justify-start gap-1 overflow-x-auto rounded-2xl border border-[var(--rfd-line)] bg-[var(--rfd-card)] p-1 [scrollbar-width:none] md:w-auto md:flex-wrap md:gap-2 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent md:p-0 [&::-webkit-scrollbar]:hidden"
      >
        <TabsTrigger value="overview" className={TAB_CLASS}>Overview</TabsTrigger>
        {paid ? <TabsTrigger value="financial" className={TAB_CLASS}>Financials</TabsTrigger> : null}
        {activityEnabled && (
          <TabsTrigger value="activity" className={TAB_CLASS}>Activity</TabsTrigger>
        )}
        <TabsTrigger value="quality" className={TAB_CLASS}>Service Quality</TabsTrigger>
        {paid ? <TabsTrigger value="wallet" className={TAB_CLASS}>Cash Wallet</TabsTrigger> : null}
        <TabsTrigger value="profile" className={TAB_CLASS}>Profile</TabsTrigger>
      </TabsList>
      </div>
      </PhoneFixed>

      <TabsContent value="overview" className="space-y-6">
        {overviewError ? (
          overviewError
        ) : p.performanceLoading ? (
          <div className="space-y-3" aria-busy="true">
            <TabLoadingSkeleton />
          </div>
        ) : (
          <Suspense fallback={SpinFallback}>
            <DriverOverviewTab
              driverStatus={p.driver?.status}
              ledgerOverview={p.ledgerOverview}
              ledgerOverviewLoaded={p.ledgerOverviewLoaded}
              serverTripsLoaded={p.serverTripsLoaded}
              repairInProgress={p.repairInProgress}
              repairResult={p.repairResult}
              tripGapDiagLoading={p.tripGapDiagLoading}
              onTripLedgerGapDiagnostic={p.onTripLedgerGapDiagnostic}
              canRepairLedger={p.canRepairLedger}
              onRepairLedger={p.onRepairLedger}
              resolvedFinancials={p.resolvedFinancials}
              metrics={p.metrics}
              isToday={p.isToday}
              driverId={p.driverId}
              walletRange={p.ledgerDateRangeStrings}
              platformFilterAllPlatforms={p.selectedPlatforms.has('All')}
            />
          </Suspense>
        )}
      </TabsContent>

      <TabsContent value="financial" className="rfd rfd-skin space-y-6">
        {moneyError ?? moneyWaiting ?? (
        <Suspense fallback={SpinFallback}>
          <DriverFinancialsTab
            driverId={p.driverId}
            driver={p.driver}
            transactions={p.transactions}
            allTrips={p.allTrips}
            quotaConfig={p.quotaConfig}
            periodPlatformStats={p.resolvedFinancials.platformStats}
            csvMetrics={p.csvMetrics}
            periodFrom={p.financialDateRange?.from}
            periodTo={p.financialDateRange?.to}
            onFinancialPeriodSelect={p.onPeriodWeekSelect}
            financialBundle={p.sharedFinancialBundle}
            weeklyPeriodData={p.walletPayoutPeriodRows}
            weeklyCashWeeks={p.walletCashWeeks}
          />
        </Suspense>
        )}
      </TabsContent>

      <TabsContent value="wallet" className="rfd rfd-skin space-y-6">
        {moneyError ?? moneyWaiting ?? (
        <Suspense fallback={SpinFallback}>
          <DriverCashWalletTab
            financialDateRange={p.financialDateRange}
            periodFrom={p.financialDateRange?.from}
            periodTo={p.financialDateRange?.to}
            onPeriodSelect={p.onPeriodWeekSelect}
            walletCollectionTotals={p.walletCollectionTotals}
            pendingClearance={p.metrics.pendingClearance}
            walletView={p.walletView}
            setWalletView={p.setWalletView}
            allTrips={p.allTrips}
            transactions={p.transactions}
            csvMetrics={p.csvMetrics}
            walletCashWeeks={p.walletCashWeeks}
            callOutstandingByMonday={p.callOutstandingByMonday}
            canEditTransactions={p.canEditTransactions}
            onLogPayment={
              p.canEditTransactions
                ? (start, end, amount) =>
                    p.setPaymentModalState({
                      isOpen: true,
                      initialWorkPeriodStart: start.toISOString(),
                      initialWorkPeriodEnd: end.toISOString(),
                      initialAmount: amount,
                    })
                : undefined
            }
            onWriteOff={
              p.canEditTransactions
                ? (start, end, maxAmount) =>
                    p.setWriteOffModalState({
                      isOpen: true,
                      workPeriodStart: format(start, 'yyyy-MM-dd'),
                      workPeriodEnd: format(end, 'yyyy-MM-dd'),
                      maxAmount,
                    })
                : undefined
            }
            onPayDriver={
              p.canEditTransactions
                ? (start, end, maxAmount) =>
                    p.setPayoutModalState({
                      isOpen: true,
                      workPeriodStart: format(start, 'yyyy-MM-dd'),
                      workPeriodEnd: format(end, 'yyyy-MM-dd'),
                      maxAmount,
                    })
                : undefined
            }
            onDeleteWriteOff={
              p.canEditTransactions ? (txId) => p.handleDeleteTransaction(txId) : undefined
            }
            paymentsLogTab={p.paymentsLogTab}
            setPaymentsLogTab={p.setPaymentsLogTab}
            cashReceivedTransactions={p.cashReceivedTransactions}
            bankTransferTransactions={p.bankTransferTransactions}
            activePaymentTransactions={p.activePaymentTransactions}
            groupedPaymentTransactions={p.groupedPaymentTransactions}
            expandedPaymentGroups={p.expandedPaymentGroups}
            togglePaymentGroup={p.togglePaymentGroup}
            openWalletPeriodPrefill={p.openWalletPeriodPrefill}
            openFleetOwesPrefill={p.openFleetOwesPrefill}
            onOpenLogPayment={(opts) => p.setPaymentModalState({ isOpen: true, ...opts })}
            onOpenPayout={(opts) => p.setPayoutModalState({ isOpen: true, ...opts })}
            onVerifyTransaction={p.handleVerifyTransaction}
            onEditTransaction={p.handleEditTransaction}
            onDeleteTransaction={p.handleDeleteTransaction}
          />
        </Suspense>
        )}
      </TabsContent>

      {activityEnabled && (
        <TabsContent value="activity" className="rfd rfd-skin space-y-6">
          <Suspense fallback={SpinFallback}>
            <DriverActivityTab
              driverId={p.driverId}
              selectedPlatforms={p.selectedPlatforms}
            />
          </Suspense>
        </TabsContent>
      )}

      <TabsContent value="quality" className="space-y-6">
        {qualityError ? (
          qualityError
        ) : p.performanceLoading ? (
          <div className="space-y-3" aria-busy="true">
            <TabLoadingSkeleton />
          </div>
        ) : (
          <Suspense fallback={SpinFallback}>
            <DriverServiceQualityTab
              periodFrom={p.financialDateRange?.from}
              periodTo={p.financialDateRange?.to}
              onPeriodSelect={p.onPeriodWeekSelect}
              metrics={{
                currentRating: p.metrics.currentRating,
                completionRate: p.metrics.completionRate,
                periodCancelledTrips:
                  p.periodCompletedFromOps != null
                    ? p.operationalTotals.cancelledCount
                    : p.metrics.periodCancelledTrips,
                acceptanceRate: p.metrics.acceptanceRate,
                totalTrips:
                  p.periodCompletedFromOps != null
                    ? p.operationalTotals.tripCount
                    : p.metrics.totalTrips,
                cancellationRate: p.metrics.cancellationRate,
                platformStats: p.metrics.platformStats as any,
                completedTrips: p.periodCompletedFromOps ?? undefined,
              }}
              allTrips={p.allTrips}
              serverTripsLoaded={p.serverTripsLoaded}
            />
          </Suspense>
        )}
      </TabsContent>

      <TabsContent value="profile" className="rfd rfd-skin space-y-6">
        <Suspense fallback={SpinFallback}>
          <DriverProfileTab
            driverId={p.driverId}
            driverName={p.driverName}
            driver={p.driver}
            canEditDrivers={p.canEditDrivers}
            initialSubTab={p.profileSubTab}
          />
        </Suspense>
      </TabsContent>
    </Tabs>
  );
}
