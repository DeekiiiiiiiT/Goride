// ARCHITECTURE: Driver Detail — Data Flow (Phase 7+)
// FINANCIAL: ledger_event:* via /ledger/driver-overview + earnings-history (not trip:* amounts).
// OPERATIONAL: trip:* client metrics; Overview / Service Quality.
// CASH WALLET: walletCashWeeks + call-outstanding helpers.
// INTEGRITY: completeness banner → POST /ledger/ensure-from-trip-ids (repair-driver retired).
// SAFETY: resolvedFinancials zeros + dataIncomplete when ledger incomplete.
// Money display paths use canonical ledger APIs; not raw trip:* for posted money.

import React, { useState, useEffect } from 'react';
import type { PeriodWeekOption } from '../../utils/periodWeekOptions';
import { Trip, DriverMetrics } from '../../types/data';
import {
  DriverDetailModals,
  useDriverDetailModals,
} from './DriverDetailModals';
import { DriverDetailToolbar } from './DriverDetailToolbar';
import { usePermissions } from '../../hooks/usePermissions';
import { useVocab } from '../../utils/vocabulary';
import { useInvalidateDriverFinancialPeriods } from '../../hooks/useDriverFinancialPeriods';
import { useDriverDetailShellData } from '../../hooks/useDriverDetailShellData';
import { useQueryClient } from '@tanstack/react-query';
import { useDriverPeriod } from './context/DriverPeriodContext';
import {
  isDriverDetailTab,
  pathForDriverDetail,
  type DriverDetailTab,
} from '../../navigation/pageRegistry';
import { useFeatureFlags } from '../auth/FeatureFlagContext';
import { useDriverLoadErrors } from './useDriverLoadErrors';
import { backToDriversList, invalidDriverTabInPath } from './driverDetailNav';
import { DriverDetailHeader } from './DriverDetailHeader';
import { AddDriverNoteDialog } from './AddDriverNoteDialog';
import { UpdateLicenceDialog } from './UpdateLicenceDialog';
import './look/driversLook.css';
import { PhoneTitle } from '../phone/PhoneFrame';
import { DriverDetailTabs } from './DriverDetailTabs';
import { useDriverDetailMutations } from './useDriverDetailMutations';
import { TimeFilterValue } from './TimeFilterDropdown';
import { useServiceLineScopeParam } from '../../hooks/useServiceLineScopeParam';
import {
  parseTripDate,
  getSortedTripsInRange,
  type ReconstructedMetrics,
} from '../../utils/driverOperationalMetrics';
import type { DriverDocument } from './tabs/DriverProfileTab';
import { DriverMissingState } from './DriverStateCard';

export type { ReconstructedMetrics, DriverDocument };
export { parseTripDate, getSortedTripsInRange };

// Namespace lucide — Vite HMR must not TDZ named icons on driver detail.

interface DriverDetailProps {
  driverId: string;
  driverName: string;
  driver?: any;
  /** Optional seed trips — detail always fetches its own full set. */
  trips?: Trip[];
  metrics?: DriverMetrics[];
  /** True while the platform upload figures are still loading; money tabs wait for them. */
  metricsLoading?: boolean;
  onBack: () => void;
  /** Deep-link tab from `/drivers/:id/:tab` */
  initialTab?: DriverDetailTab | string;
  onTabChange?: (tab: DriverDetailTab) => void;
  /** Opened from "Add note" on the phone list: start on Notes with the note pop-up open. */
  startNote?: boolean;
  /** B-10: a still-loading or failed roster shows its own state instead of "Driver not found". */
  rosterState?: 'loading' | 'error' | 'ready';
  onRetryRoster?: () => void;
  /** The car as the Drivers list shows it; the header's actions menu changes it. */
  car?: { plate?: string; label?: string } | null;
  onAssignCar?: () => void;
  onUnassignCar?: () => void;
  onRemove?: () => void;
}

function DriverDetailBody({
  driverId,
  driverName,
  driver,
  trips = [],
  metrics: csvMetrics,
  metricsLoading = false,
  onBack,
  initialTab,
  onTabChange,
  startNote = false,
  rosterState = 'ready',
  onRetryRoster,
  car,
  onAssignCar,
  onUnassignCar,
  onRemove,
}: DriverDetailProps) {
  const { serviceLineParam } = useServiceLineScopeParam();
  const { v } = useVocab();
  const { can } = usePermissions();
  const canEditTransactions = can('transactions.edit');
  const canBackfill = can('data.backfill');
  const canRepairLedger = canEditTransactions || canBackfill;
  const canEditDrivers = can('drivers.edit');
  const { period, setPeriod } = useDriverPeriod();
  const [activeTab, setActiveTab] = useState<string>(() =>
    isDriverDetailTab(initialTab) ? initialTab : 'overview',
  );
  const [profileSubTab, setProfileSubTab] = useState<'documents' | 'personal-info' | 'notes'>(startNote ? 'notes' : 'documents');

  useEffect(() => {
    if (isDriverDetailTab(initialTab)) setActiveTab(initialTab);
  }, [initialTab]);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    if (tab !== 'profile') setProfileSubTab('documents');
    if (isDriverDetailTab(tab)) onTabChange?.(tab);
  };

  // B-11: Activity switched off for the company → Overview, not a blank page.
  // B-27: an unknown tab in the address bar → replace it with the tab really shown.
  const { isModuleEnabled, loading: flagsLoading } = useFeatureFlags();
  const activityOff = !flagsLoading && !isModuleEnabled('driver_activity');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bad = invalidDriverTabInPath(window.location.pathname, { activityOff });
    if (!bad) return;
    window.history.replaceState(
      window.history.state,
      '',
      `${pathForDriverDetail(bad.driverId, 'overview')}${window.location.search}`,
    );
    if (activeTab !== 'overview') handleTabChange('overview');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityOff, activeTab, initialTab]);

  // B-09: browser Back must not return to the driver after "Back to Drivers".
  const handleBack = () => backToDriversList(driverId, onBack);

  const {
    paymentModalState,
    setPaymentModalState,
    writeOffModalState,
    setWriteOffModalState,
    payoutModalState,
    setPayoutModalState,
    transactionToDelete,
    setTransactionToDelete,
  } = useDriverDetailModals();
  const [walletView, setWalletView] = useState<'ledger' | 'settlements'>('settlements');
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(new Set(['All']));
  const [timeFilter, setTimeFilter] = useState<TimeFilterValue>({ preset: 'all' });
  const [addNoteOpen, setAddNoteOpen] = useState(startNote);
  const [updateLicenceOpen, setUpdateLicenceOpen] = useState(false);

  // Add note opens the pop-up; without edit rights it shows the Notes list instead (read-only).
  const openAddNote = () => {
    if (canEditDrivers) {
      setAddNoteOpen(true);
      return;
    }
    setProfileSubTab('notes');
    handleTabChange('profile');
  };

  const data = useDriverDetailShellData({
    driverId,
    driverName,
    driver,
    trips,
    csvMetrics,
    activeTab,
    period,
    setPeriod,
    selectedPlatforms,
    timeFilter,
    serviceLineParam,
  });

  const queryClient = useQueryClient();
  const invalidateFinancialPeriods = useInvalidateDriverFinancialPeriods();

  const mutations = useDriverDetailMutations({
    driverId,
    driverName,
    driver,
    transactions: data.transactions,
    allTrips: data.allTrips,
    txQueryKey: data.txQueryKey,
    queryClient,
    invalidateFinancialPeriods,
    setLedgerRefreshKey: data.setLedgerRefreshKey,
    paymentModalState,
    setPaymentModalState,
    writeOffModalState,
    payoutModalState,
    transactionToDelete,
    setTransactionToDelete,
    ledgerDateRangeStrings: data.ledgerDateRangeStrings,
    resolvedFinancialsSource: data.resolvedFinancials.source,
    resolvedFinancialsMissingPlatforms: data.resolvedFinancials.missingPlatforms,
    ledgerOverviewLoaded: data.ledgerOverviewLoaded,
  });

  const loadErrors = useDriverLoadErrors(driverId, data.txQueryKey);

  const handlePeriodWeekSelect = (p: PeriodWeekOption) => {
    if (!p.startDate || !p.endDate) return;
    const [y1, m1, d1] = p.startDate.split('-').map(Number);
    const [y2, m2, d2] = p.endDate.split('-').map(Number);
    setPeriod({
      from: new Date(y1, m1 - 1, d1, 12, 0, 0, 0),
      to: new Date(y2, m2 - 1, d2, 12, 0, 0, 0),
    });
  };

  if (!data.dateRange?.from) {
    return (
      <div className="flex h-[50vh] items-center justify-center text-muted-foreground">
        Please select a date range to view driver metrics.
      </div>
    );
  }

  const wp = data.walletPayments;
  const desk = data.deskTotals;

  return (
    <div className="space-y-6 max-md:space-y-2.5 animate-in fade-in duration-500">
      <PhoneTitle title={driverName} onBack={handleBack} level={1} />
      <DriverDetailToolbar
        onBack={handleBack}
        selectedPlatforms={selectedPlatforms}
        setSelectedPlatforms={setSelectedPlatforms}
        timeFilter={timeFilter}
        setTimeFilter={setTimeFilter}
        activeTab={activeTab}
        dateFrom={data.dateRange?.from}
        dateTo={data.dateRange?.to}
        onPeriodWeekSelect={handlePeriodWeekSelect}
        onAddNote={openAddNote}
      />

      <DriverDetailHeader
        driverId={driverId}
        driverName={driverName}
        driver={driver}
        /* B-05: same tier as the Drivers list row; trip-based tier only when the list has none. */
        tierName={driver?.tier || data.currentTier?.name || null}
        tierLoading={data.performanceLoading || !data.serverTripsLoaded}
        /* Same completed-trips count as the Drivers list row (server roster), so both agree;
           the saved-weeks sum only when the list has no number. */
        lifetimeTrips={driver?.totalTrips && driver.totalTrips > 0 ? driver.totalTrips : data.resolvedFinancials.lifetimeTrips}
        performanceLoading={data.performanceLoading}
        currentRating={data.metrics.currentRating}
        ratingReady={data.serverTripsLoaded}
        tripsLabel={v('trips')}
        ratingLabel={v('rating')}
        periodCompletedCount={data.periodCompletedFromOps}
        car={car}
        onAssignCar={onAssignCar}
        onUnassignCar={onUnassignCar}
        onRemove={onRemove}
        onCheckTrips={data.showOverviewDateControls ? mutations.handleTripLedgerGapDiagnostic : undefined}
        checkTripsLoading={mutations.tripGapDiagLoading}
        onAddNote={openAddNote}
        onUpdateLicence={canEditDrivers ? () => setUpdateLicenceOpen(true) : undefined}
        showOnPhone={activeTab === 'overview'}
      />

      {canEditDrivers ? (
        <>
          <AddDriverNoteDialog
            open={addNoteOpen}
            onOpenChange={setAddNoteOpen}
            driverId={driverId}
            driverName={driverName}
          />
          <UpdateLicenceDialog
            open={updateLicenceOpen}
            onOpenChange={setUpdateLicenceOpen}
            driverId={driverId}
            driver={driver}
          />
        </>
      ) : null}

      <DriverDetailTabs
        activeTab={activeTab}
        onTabChange={handleTabChange}
        performanceLoading={data.performanceLoading}
        driverId={driverId}
        driverName={driverName}
        driver={driver}
        canRepairLedger={canRepairLedger}
        canEditTransactions={canEditTransactions}
        canEditDrivers={canEditDrivers}
        profileSubTab={profileSubTab}
        ledgerOverview={data.ledgerOverview}
        ledgerOverviewLoaded={data.ledgerOverviewLoaded}
        serverTripsLoaded={data.serverTripsLoaded}
        repairInProgress={mutations.repairInProgress}
        repairResult={mutations.repairResult}
        tripGapDiagLoading={mutations.tripGapDiagLoading}
        onTripLedgerGapDiagnostic={mutations.handleTripLedgerGapDiagnostic}
        onRepairLedger={mutations.handleRepairLedger}
        resolvedFinancials={data.resolvedFinancials}
        metrics={data.metrics}
        isToday={data.isToday}
        ledgerDateRangeStrings={data.ledgerDateRangeStrings}
        selectedPlatforms={selectedPlatforms}
        transactions={data.transactions}
        allTrips={data.allTrips}
        quotaConfig={data.quotaConfig}
        csvMetrics={csvMetrics}
        csvMetricsLoading={metricsLoading}
        financialDateRange={data.financialDateRange}
        onPeriodWeekSelect={handlePeriodWeekSelect}
        sharedFinancialBundle={data.sharedFinancialBundle}
        walletPayoutPeriodRows={data.walletPayoutPeriodRows}
        walletCashWeeks={data.walletCashWeeks}
        walletCollectionTotals={desk.walletCollectionTotals}
        walletView={walletView}
        setWalletView={setWalletView}
        callOutstandingByMonday={desk.callOutstandingByMonday}
        setPaymentModalState={setPaymentModalState}
        setWriteOffModalState={setWriteOffModalState}
        setPayoutModalState={setPayoutModalState}
        handleDeleteTransaction={mutations.handleDeleteTransaction}
        paymentsLogTab={wp.paymentsLogTab}
        setPaymentsLogTab={wp.setPaymentsLogTab}
        cashReceivedTransactions={wp.cashReceivedTransactions}
        bankTransferTransactions={wp.bankTransferTransactions}
        activePaymentTransactions={wp.activePaymentTransactions}
        groupedPaymentTransactions={wp.groupedPaymentTransactions}
        expandedPaymentGroups={wp.expandedPaymentGroups}
        togglePaymentGroup={wp.togglePaymentGroup}
        openWalletPeriodPrefill={desk.openWalletPeriodPrefill}
        openFleetOwesPrefill={desk.openFleetOwesPrefill}
        handleVerifyTransaction={mutations.handleVerifyTransaction}
        handleEditTransaction={mutations.handleEditTransaction}
        periodCompletedFromOps={data.periodCompletedFromOps}
        operationalTotals={data.operationalTotals}
        loadErrors={loadErrors.failed}
        onRetryLoad={(groups) => void loadErrors.retry(groups)}
        retryingLoad={loadErrors.retrying}
      />

      <DriverDetailModals
        driverId={driverId}
        driverName={driverName}
        callOutstanding={desk.walletCollectionTotals.callOutstanding}
        logCashPeriods={desk.logCashPeriods}
        transactions={data.transactions}
        paymentModalState={paymentModalState}
        setPaymentModalState={setPaymentModalState}
        writeOffModalState={writeOffModalState}
        setWriteOffModalState={setWriteOffModalState}
        payoutModalState={payoutModalState}
        setPayoutModalState={setPayoutModalState}
        transactionToDelete={transactionToDelete}
        setTransactionToDelete={setTransactionToDelete}
        onSavePayment={mutations.handleSavePayment}
        onSaveCashWriteOff={mutations.handleSaveCashWriteOff}
        onSaveDriverPayout={mutations.handleSaveDriverPayout}
        onConfirmDeleteTransaction={mutations.confirmDeleteTransaction}
        deleteInProgress={mutations.deleteInProgress}
        tripGapDiagOpen={mutations.tripGapDiagOpen}
        setTripGapDiagOpen={mutations.setTripGapDiagOpen}
        tripGapDiagResult={mutations.tripGapDiagResult}
        onRetryTripGapDiag={mutations.handleTripLedgerGapDiagnostic}
        tripGapDiagLoading={mutations.tripGapDiagLoading}
      />
    </div>
  );
}

/** B-10: loading / couldn't load / not found settle first (DriverMissingState), so the page hooks never fetch for a missing driver. */
export function DriverDetail(props: DriverDetailProps) {
  const { driver, driverId, onBack, rosterState = 'ready', onRetryRoster } = props;
  const missing = (
    <DriverMissingState
      hasDriver={!!driver}
      rosterState={rosterState}
      onBack={() => backToDriversList(driverId, onBack)}
      onRetryRoster={onRetryRoster}
    />
  );
  return driver ? (
    <DriverDetailBody {...props} />
  ) : (
    <>
      <PhoneTitle title="Driver" onBack={() => backToDriversList(driverId, onBack)} level={1} />
      {missing}
    </>
  );
}
