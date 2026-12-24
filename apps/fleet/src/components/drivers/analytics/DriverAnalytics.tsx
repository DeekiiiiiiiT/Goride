import React, { useEffect, useRef, useState } from 'react';
import { Users, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import { TabLoadingSkeleton } from '../../ui/TabLoadingSkeleton';
import { useDriverAnalytics } from '../../../hooks/useDriverAnalytics';
import { DriverAnalyticsToolbar } from './DriverAnalyticsToolbar';
import { DriverAnalyticsKpiGrid } from './DriverAnalyticsKpiGrid';
import { DriverAnalyticsLeaderboard } from './DriverAnalyticsLeaderboard';
import { DriverAnalyticsPanels } from './DriverAnalyticsPanels';
import { toast } from 'sonner';
import { usePermissions } from '../../../hooks/usePermissions';
import { api } from '../../../services/api';
import { BarIcon, NotOnPhone, PhoneActions, PhoneAlert, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneChoice } from '../../trips/analytics/phoneAnalytics';
import { usePhoneSections } from '../../phone/PhoneSections';

export function DriverAnalytics({
  onNavigate,
  onSelectDriver,
}: {
  onNavigate?: (page: string) => void;
  onSelectDriver?: (driverId: string) => void;
}) {
  const phone = usePhoneFrame() !== null;
  const analytics = useDriverAnalytics();
  const { canAny } = usePermissions();
  const canRebuildOps = canAny('data.backfill', 'transactions.edit');
  const [rebuildingOps, setRebuildingOps] = useState(false);
  const emptyToastShown = useRef(false);
  const {
    loading,
    hasData,
    period,
    setPreset,
    setCustomStart,
    setCustomEnd,
    search,
    setSearch,
    leaderboardMode,
    setLeaderboardMode,
    tierFilter,
    setTierFilter,
    tierOptions,
    kpis,
    leaderboard,
    heatmap,
    platformMix,
    alerts,
    tenure,
    refresh,
    exportCsv,
    opsRollupEmpty,
  } = analytics;

  const rebuildOps = async () => {
    setRebuildingOps(true);
    try {
      const res = await api.rebuildOrgOperationalPeriods(period.startYmd, period.endYmd);
      toast.success(
        `Operational periods rebuilt (${res.weeksUpserted} weeks · ${res.driversTouched} drivers)`,
      );
      emptyToastShown.current = false;
      refresh();
    } catch (e: any) {
      toast.error(e?.message || 'Rebuild failed');
    } finally {
      setRebuildingOps(false);
    }
  };

  useEffect(() => {
    if (phone || loading || !opsRollupEmpty || emptyToastShown.current) return; // Phone: behind the bell.

    emptyToastShown.current = true;
    if (canRebuildOps) {
      toast.message('Operational periods not rebuilt yet', {
        description: 'Trip/rate Analytics KPIs stay empty until weekly ops periods are rebuilt.',
        action: {
          label: 'Rebuild now',
          onClick: () => {
            void rebuildOps();
          },
        },
        duration: 12_000,
      });
    } else {
      toast.message('Operational periods not rebuilt yet', {
        description: 'Ask an admin with backfill permission to rebuild org operational periods.',
        duration: 10_000,
      });
    }
    // One toast per empty rollup load; rebuildOps is stable enough via refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, loading, opsRollupEmpty, canRebuildOps]);

  const openDriver = (driverId: string) => {
    if (onSelectDriver) {
      onSelectDriver(driverId);
      return;
    }
    try {
      sessionStorage.setItem('driver_analytics_focus_id', driverId);
    } catch {
      /* ignore */
    }
    onNavigate?.('drivers');
  };

  const phoneParts = usePhoneSections('Driver Analytics parts', [
    { id: 'summary', label: 'Summary' },
    { id: 'drivers', label: 'Leaderboard' },
    { id: 'alerts', label: 'Alerts' },
    { id: 'trends', label: 'Trends' },
  ]);

  if (!loading && !hasData) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-center px-4">
        <div className="p-4 bg-slate-100 dark:bg-slate-800 rounded-full">
          <Users className="h-10 w-10 text-slate-400" />
        </div>
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">No driver data yet</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
            Add drivers and import trips or quality reports to unlock the Workforce Performance Hub.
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
      <div className="flex flex-col max-md:hidden sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="hidden md:flex items-center gap-3">
          <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 rounded-lg">
            <Users className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Driver Analytics</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Workforce Performance Hub — earnings, quality, and activity
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          {opsRollupEmpty && canRebuildOps ? (
            <PhoneAlert id="driver-analytics-rates" tone="warning" title="Some driver numbers are missing" body="Trip and rate numbers for this period have not been worked out yet." actionLabel={rebuildingOps ? 'Working…' : 'Work them out now'} onAction={() => void rebuildOps()}>
            <Button
              variant="secondary"
              className="min-h-11 w-full sm:w-auto"
              disabled={rebuildingOps}
              onClick={() => void rebuildOps()}
            >
              {rebuildingOps ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Rebuild ops periods
            </Button>
            </PhoneAlert>
          ) : null}
          <NotOnPhone>
          <Button variant="outline" className="min-h-11 w-full sm:w-auto" onClick={refresh}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          </NotOnPhone>
        </div>
      </div>
      {/* The search icon takes its place on the leaderboard, so the page's name still fits. */}
      {phoneParts.show('drivers') ? null : <PhoneActions><BarIcon label="Refresh" icon={RefreshCw} onClick={refresh} /></PhoneActions>}

      {opsRollupEmpty && !canRebuildOps ? <PhoneAlert id="driver-analytics-rates" tone="warning" title="Some driver numbers are missing" body="Trip and rate numbers for this period have not been worked out yet. Ask your admin." /> : null}
      {phoneParts.strip}
      <DriverAnalyticsToolbar
        period={period}
        onPreset={setPreset}
        onCustomStart={setCustomStart}
        onCustomEnd={setCustomEnd}
        tierFilter={tierFilter}
        onTierFilter={setTierFilter}
        tierOptions={tierOptions}
        onExport={() => {
          exportCsv();
          toast.success('Driver analytics CSV exported');
        }}
        phoneFilters={
          phoneParts.show('drivers')
            ? {
                active: leaderboardMode !== 'top',
                onClear: () => setLeaderboardMode('top'),
                children: (
                  <PhoneChoice
                    label="Which drivers"
                    value={leaderboardMode}
                    onChange={setLeaderboardMode}
                    items={[
                      { id: 'top', label: 'Top 10' },
                      { id: 'bottom', label: 'Bottom 10' },
                      { id: 'all', label: 'All' },
                    ]}
                  />
                ),
              }
            : undefined
        }
      />

      {loading ? (
        <TabLoadingSkeleton />
      ) : (
      <>
{phoneParts.show('summary') ? <>
      <DriverAnalyticsKpiGrid kpis={kpis} />

</> : null}
{phoneParts.show('drivers') ? <>
      <DriverAnalyticsLeaderboard
        rows={leaderboard}
        mode={leaderboardMode}
        onMode={setLeaderboardMode}
        search={search}
        onSearch={setSearch}
        onSelectDriver={openDriver}
      />

</> : null}
{phoneParts.show('alerts') || phoneParts.show('trends') ? <>
      <DriverAnalyticsPanels
        alerts={alerts}
        platformMix={platformMix}
        heatmap={heatmap}
        tenure={tenure}
        onSelectDriver={openDriver}
        part={phoneParts.show('trends') ? 'trends' : 'alerts'}
      />
</> : null}
      </>
      )}
    </div>
  );
}
