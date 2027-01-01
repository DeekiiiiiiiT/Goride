import React from 'react';
import { Fuel, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import { TabLoadingSkeleton } from '../../ui/TabLoadingSkeleton';
import { useFuelAnalytics } from '../../../hooks/useFuelAnalytics';
import { FuelAnalyticsToolbar } from './FuelAnalyticsToolbar';
import { FuelAnalyticsKpiGrid } from './FuelAnalyticsKpiGrid';
import { FuelAnalyticsTrends } from './FuelAnalyticsTrends';
import { FuelAnalyticsBreakdown } from './FuelAnalyticsBreakdown';
import { FuelAnalyticsAnomalies } from './FuelAnalyticsAnomalies';
import { FuelAnalyticsTables } from './FuelAnalyticsTables';
import { toast } from 'sonner';
import { BarIcon, NotOnPhone, PhoneActions, PhoneAlert } from '../../phone/PhoneFrame';
import { usePhoneSections } from '../../phone/PhoneSections';
import { wentOut } from '../../../utils/saveFile';

export function FuelAnalytics({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const analytics = useFuelAnalytics();
  const {
    loading,
    loadError,
    hasData,
    entriesTruncated,
    entriesTotalCount,
    entriesReturned,
    period,
    setPreset,
    setCustomStart,
    setCustomEnd,
    fuelTypeFilter,
    setFuelTypeFilter,
    fuelTypeOptions,
    bodyTypeFilter,
    setBodyTypeFilter,
    bodyTypeOptions,
    tableSearch,
    setTableSearch,
    kpis,
    dailyConsumption,
    efficiencyTrend,
    heatmap,
    composition,
    priceSeries,
    flaggedEvents,
    leaderboard,
    tableRows,
    recentLog,
    vehicleMap,
    targetKmL,
    refresh,
    exportCsv,
  } = analytics;

  const phoneParts = usePhoneSections('Fuel Analytics parts', [
    { id: 'summary', label: 'Summary' },
    { id: 'cars', label: 'Vehicles' },
    { id: 'log', label: 'Refuels' },
    { id: 'look', label: 'Alerts' },
    { id: 'trends', label: 'Trends' },
    { id: 'prices', label: 'Prices' },
  ]);

  if (!loading && loadError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-center px-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Could not load fuel data</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
            <span className="md:hidden">Check your connection and try again.</span><span className="max-md:hidden">The fuel API failed — this is not the same as zero spend. Retry or check your connection.</span>
          </p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={refresh}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Retry
        </Button>
      </div>
    );
  }

  if (!loading && !hasData) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-center px-4">
        <div className="p-4 bg-slate-100 dark:bg-slate-800 rounded-full">
          <Fuel className="h-10 w-10 text-slate-400" />
        </div>
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">No fuel data yet</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
            Log refuels or sync gas-card transactions to unlock the Precision Operations Hub.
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
      {entriesTruncated && (
        <PhoneAlert id="fuel-analytics-part" tone="warning" title={`Showing ${entriesReturned.toLocaleString()} of ${entriesTotalCount.toLocaleString()} entries`} body="Narrow the period for complete KPIs.">
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
          Showing {entriesReturned.toLocaleString()} of {entriesTotalCount.toLocaleString()} entries — narrow the period for complete KPIs.
        </div>
        </PhoneAlert>
      )}
      <div className="flex flex-col max-md:hidden sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="hidden md:flex items-center gap-3">
          <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 rounded-lg">
            <Fuel className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Fuel Analytics</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Precision Operations Hub — cost, efficiency, anomalies, and refuel activity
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
      {/* The search icon takes its place on Vehicles, so the page's name still fits. */}
      {phoneParts.show('cars') ? null : <PhoneActions><BarIcon label="Refresh" icon={RefreshCw} onClick={refresh} /></PhoneActions>}

      {phoneParts.strip}
      <FuelAnalyticsToolbar
        period={period}
        onPreset={setPreset}
        onCustomStart={setCustomStart}
        onCustomEnd={setCustomEnd}
        fuelTypeFilter={fuelTypeFilter}
        onFuelType={setFuelTypeFilter}
        fuelTypeOptions={fuelTypeOptions}
        bodyTypeFilter={bodyTypeFilter}
        onBodyType={setBodyTypeFilter}
        bodyTypeOptions={bodyTypeOptions}
        onExport={() => {
          void exportCsv().then((out) => wentOut(out) && toast.success('Fuel analytics CSV exported'));
        }}
      />

      {loading ? (
        <TabLoadingSkeleton />
      ) : (
      <>
{phoneParts.show('summary') ? <>
      <FuelAnalyticsKpiGrid kpis={kpis} />

</> : null}
{phoneParts.show('trends') ? <>
      <FuelAnalyticsTrends
        daily={dailyConsumption}
        efficiencyTrend={efficiencyTrend}
        targetKmL={targetKmL}
      />

</> : null}
{phoneParts.show('trends') ? <>
      <FuelAnalyticsBreakdown leaderboard={leaderboard} heatmap={heatmap} />

</> : null}
{phoneParts.show('look') || phoneParts.show('prices') ? <>
      <FuelAnalyticsAnomalies
        flagged={flaggedEvents}
        composition={composition}
        priceSeries={priceSeries}
        part={phoneParts.show('prices') ? 'prices' : 'alerts'}
      />

</> : null}
{phoneParts.show('log') || phoneParts.show('cars') ? <>
      <FuelAnalyticsTables
        tableRows={tableRows}
        recentLog={recentLog}
        vehicleMap={vehicleMap}
        tableSearch={tableSearch}
        onSearch={setTableSearch}
        onViewAllLogs={() => onNavigate?.('fuel-logs')}
        part={phoneParts.show('log') ? 'log' : 'cars'}
      />
</> : null}
      </>
      )}
    </div>
  );
}
