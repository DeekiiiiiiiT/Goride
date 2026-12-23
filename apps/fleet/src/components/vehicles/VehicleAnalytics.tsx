import React from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';
import { TabLoadingSkeleton } from '../ui/TabLoadingSkeleton';
import { useVehicleAnalytics } from '../../hooks/useVehicleAnalytics';
import { IncompleteDataBanner } from '../business-finance/IncompleteDataBanner';
import { AnalyticsPeriodToolbar } from './analytics/AnalyticsPeriodToolbar';
import { AnalyticsKpiGrid } from './analytics/AnalyticsKpiGrid';
import { AnalyticsFinancialSection } from './analytics/AnalyticsFinancialSection';
import { AnalyticsUtilizationSection } from './analytics/AnalyticsUtilizationSection';
import { AnalyticsVehicleHealthPanel } from './analytics/AnalyticsVehicleHealthPanel';
import { AnalyticsMaintenanceSection } from './analytics/AnalyticsMaintenanceSection';
import { VehicleTcoPanel } from './analytics/VehicleTcoPanel';
import { BarIcon, NotOnPhone, PhoneActions, PhoneAlert } from '../phone/PhoneFrame';
import { usePhoneSections } from '../phone/PhoneSections';
import { PhoneAlertSheet } from '../phone/PhoneAlertSheet';

export function VehicleAnalytics({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const analytics = useVehicleAnalytics();
  const {
    loading,
    loadError,
    incompleteSources,
    hasTrips,
    hasVehicles,
    period,
    preset,
    setPreset,
    customStart,
    customEnd,
    setCustomStart,
    setCustomEnd,
    clearPeriod,
    kpis,
    leaderboard,
    leaderboardSort,
    setLeaderboardSort,
    costByVehicle,
    dailyCostBreakdown,
    commissionRows,
    profitScatter,
    heatmap,
    getHeatCellTrips,
    idleRows,
    statusBoard,
    maintenanceAlerts,
    periodMaintenanceLogs,
    vehicles,
    vehiclesTruncated,
    selectedVehicleId,
    setSelectedVehicleId,
    selectedVehicle,
    selectedDailyMileage,
    droppedDeltas,
    selectedFuelSummary,
    selectedServiceWarning,
    odoLoading,
    fuelLoading,
    refresh,
  } = analytics;

  // On a phone the picked vehicle's details are in their own part: go there.
  const openVehicle = (id: string | null) => {
    setSelectedVehicleId(id);
    if (id) phoneParts.go('health');
  };
  const phoneParts = usePhoneSections('Vehicle Analytics parts', [
    { id: 'summary', label: 'Summary' },
    { id: 'money', label: 'Money' },
    { id: 'costs', label: 'Costs' },
    { id: 'fees', label: 'Fees' },
    { id: 'trends', label: 'Trends' },
    { id: 'use', label: 'Use' },
    { id: 'cars', label: 'Activity' },
    { id: 'health', label: 'Health' },
    { id: 'service', label: 'Service' },
    { id: 'log', label: 'Service log' },
  ]);

  const money = (['money', 'costs', 'fees', 'trends'] as const).find((id) => phoneParts.show(id));

  if (!loading && loadError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-center px-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Could not load vehicle data</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
            <span className="md:hidden">Check your connection and try again.</span><span className="max-md:hidden">The vehicle API failed — this is not the same as zero activity. Retry or check your connection.</span>
          </p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={refresh}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Retry
        </Button>
      </div>
    );
  }

  if (!loading && !hasVehicles && !hasTrips) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-center px-4">
        <div className="p-4 bg-slate-100 dark:bg-slate-800 rounded-full">
          <BarChart3 className="h-10 w-10 text-slate-400" />
        </div>
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">No fleet data yet</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
            Add vehicles and import trips to see fleet performance analytics here.
          </p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={refresh}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>
    );
  }

  return (
    <div className="pan space-y-4 max-md:space-y-3 md:space-y-6">
      {vehiclesTruncated && (
        <PhoneAlert id="vehicle-analytics-part" tone="warning" title="Showing the first 20,000 vehicles" body="Contact support if your fleet exceeds this limit.">
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
          Showing the first 20,000 vehicles — contact support if your fleet exceeds this limit.
        </div>
        </PhoneAlert>
      )}
      {incompleteSources.length > 0 && (
        <PhoneAlertSheet id="vehicle-analytics-incomplete" tone="warning" title="Some numbers are incomplete">
          <IncompleteDataBanner sources={incompleteSources} />
        </PhoneAlertSheet>
      )}
      <div className="flex flex-col max-md:hidden sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="hidden md:flex items-center gap-3">
          <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 rounded-lg">
            <BarChart3 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Vehicle Analytics</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Fleet performance hub — revenue, costs, utilization, and health
            </p>
          </div>
        </div>
        <NotOnPhone>
        <Button variant="outline" className="min-h-11 w-full sm:w-auto" onClick={refresh}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
        </NotOnPhone>
      </div>
      <PhoneActions><BarIcon label="Refresh" icon={RefreshCw} onClick={refresh} /></PhoneActions>

      {phoneParts.strip}
      <AnalyticsPeriodToolbar
        period={period}
        preset={preset}
        onPreset={setPreset}
        customStart={customStart}
        customEnd={customEnd}
        onCustomStart={setCustomStart}
        onCustomEnd={setCustomEnd}
        onClear={clearPeriod}
      />

      {loading ? (
        <TabLoadingSkeleton />
      ) : (
      <>
{phoneParts.show('summary') ? <>
      <AnalyticsKpiGrid kpis={kpis} />

</> : null}
{money ? <>
      <AnalyticsFinancialSection
        leaderboard={leaderboard}
        leaderboardSort={leaderboardSort}
        onSort={setLeaderboardSort}
        costByVehicle={costByVehicle}
        profitScatter={profitScatter}
        dailyCostBreakdown={dailyCostBreakdown}
        commissionRows={commissionRows}
        onSelectVehicle={openVehicle}
        part={money}
        fleetDistanceKm={kpis.fleetDistanceKm}
      />

      <NotOnPhone>
      <VehicleTcoPanel
        costByVehicle={costByVehicle}
        profitScatter={profitScatter}
        fleetDistanceKm={kpis.fleetDistanceKm}
      />
      </NotOnPhone>

</> : null}
{phoneParts.show('use') || phoneParts.show('cars') ? <>
      <AnalyticsUtilizationSection
        heatmap={heatmap}
        getHeatCellTrips={getHeatCellTrips}
        idleRows={idleRows}
        statusBoard={statusBoard}
        vehicles={vehicles}
        onSelectVehicle={openVehicle}
        part={phoneParts.show('use') ? 'use' : 'cars'}
      />

</> : null}
{phoneParts.show('health') ? <>
      <AnalyticsVehicleHealthPanel
        vehicles={vehicles}
        selectedVehicleId={selectedVehicleId}
        onSelectVehicle={openVehicle}
        selectedVehicle={selectedVehicle}
        selectedDailyMileage={selectedDailyMileage}
        droppedDeltas={droppedDeltas}
        selectedFuelSummary={selectedFuelSummary}
        selectedServiceWarning={selectedServiceWarning}
        odoLoading={odoLoading}
        fuelLoading={fuelLoading}
      />

</> : null}
{phoneParts.show('service') || phoneParts.show('log') ? <>
      <AnalyticsMaintenanceSection
        alerts={maintenanceAlerts}
        logs={periodMaintenanceLogs}
        vehicles={vehicles}
        onNavigate={onNavigate}
        onSelectVehicle={openVehicle}
        part={phoneParts.show('service') ? 'due' : 'log'}
      />
</> : null}
      </>
      )}
    </div>
  );
}
