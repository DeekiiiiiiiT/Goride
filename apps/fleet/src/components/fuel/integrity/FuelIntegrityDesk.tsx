/**
 * Fuel Integrity desk — Fill flags + Stop-to-stop under one week-scoped home.
 * GPS km tab (Roam Tracking) shows only when at least one vehicle has a GPS tracker.
 */
import { useEffect } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  FuelFlagsDesk,
  type FuelFlagsPeriodOption,
} from '../flags/FuelFlagsDesk';
import { FuelStopToStopPanel } from './FuelStopToStopPanel';
import { FuelTelematicsPanel } from './FuelTelematicsPanel';
import type { FuelFlagDeskRow } from '../../../utils/fuelFillFlagClassify';
import type { FuelEntry, MileageAdjustment } from '../../../types/fuel';
import type { Trip, FinancialTransaction } from '../../../types/data';
import type { Vehicle } from '../../../types/vehicle';
import type { DateRange } from 'react-day-picker';
import { PhoneFixed, PhoneFooter } from '../../phone/PhoneFrame';
import { useIsMobile } from '../../ui/use-mobile';

export type FuelIntegritySubtab = 'fill-flags' | 'stop-to-stop' | 'telematics';

export type { FuelFlagsPeriodOption };

const BASE_TABS: [FuelIntegritySubtab, string][] = [
  ['fill-flags', 'Fill flags'],
  ['stop-to-stop', 'Stop to stop'],
];

export type FuelIntegrityDeskProps = {
  periods: FuelFlagsPeriodOption[];
  selectedWeekStart: string | null;
  onSelectWeekStart: (weekStart: string) => void;
  subtab: FuelIntegritySubtab;
  onSubtabChange: (subtab: FuelIntegritySubtab) => void;
  rows: FuelFlagDeskRow[];
  loading?: boolean;
  dispositionsTruncated?: boolean;
  canDisposition?: boolean;
  canAcceptCritical?: boolean;
  onAcceptFlag?: (
    row: FuelFlagDeskRow,
    flagCode: string,
    note: string,
    action?: 'accepted' | 'escalated' | 'corrected',
    opts?: { quiet?: boolean },
  ) => Promise<void> | void;
  onEditFill?: (entryId: string) => void;
  onReconcileWeek?: (weekStart: string) => void;
  vehicles: Vehicle[];
  fuelEntries: FuelEntry[];
  trips: Trip[];
  adjustments?: MileageAdjustment[];
  transactions?: FinancialTransaction[];
  dateRange: DateRange | undefined;
  periodLocked?: boolean;
  preferredVehicleId?: string | null;
  tripsLoading?: boolean;
  onRefreshStopToStop?: () => void;
  /** True when the page header shows the week picker on wider screens (Fuel Management); then it shows here on phones only. */
  weekPickerMobileOnly?: boolean;
};

/** "Mon 30 Nov – Sun 6 Dec 2026" for a Monday–Sunday week. */
export function fuelWeekLabel(weekStart: string, weekEnd: string): string {
  const fmt = (ymd: string, year: boolean) =>
    new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  return `${fmt(weekStart, false)} – ${fmt(weekEnd, true)}`.replace(/,/g, '');
}

/** The week picker (secondary button look with a calendar icon) and Reconcile this week. */
export function FuelIntegrityWeekActions({
  periods,
  selectedWeekStart,
  onSelectWeekStart,
  onReconcileWeek,
}: {
  periods: FuelFlagsPeriodOption[];
  selectedWeekStart: string | null;
  onSelectWeekStart: (weekStart: string) => void;
  onReconcileWeek?: (weekStart: string) => void;
}) {
  const selected = periods.find((p) => p.weekStart === selectedWeekStart) || null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {selectedWeekStart && onReconcileWeek ? (
        <PhoneFooter className="rfu">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 rounded-[14px] border-slate-200 px-4 text-sm font-semibold max-md:w-full"
          onClick={() => onReconcileWeek(selectedWeekStart)}
        >
          Reconcile this week →
        </Button>
        </PhoneFooter>
      ) : null}
      <label className="relative inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-50 max-md:w-full max-md:justify-between dark:border-zinc-700 dark:bg-slate-900 dark:text-zinc-50">
        <CalendarDays aria-hidden className="h-4 w-4" />
        <span>{selected ? fuelWeekLabel(selected.weekStart, selected.weekEnd) : 'No periods'}</span>
        {selected?.locked ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Locked</span>
        ) : null}
        <ChevronDown aria-hidden className="h-4 w-4" />
        <select
          aria-label="Period"
          className="absolute inset-0 cursor-pointer opacity-0"
          value={selectedWeekStart || ''}
          onChange={(e) => onSelectWeekStart(e.target.value)}
        >
          {periods.length === 0 && <option value="">No periods</option>}
          {periods.map((p) => (
            <option key={p.weekStart} value={p.weekStart}>
              {fuelWeekLabel(p.weekStart, p.weekEnd)}
              {p.locked ? ' · Locked' : ' · Open'}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function FuelIntegrityDesk({
  periods,
  selectedWeekStart,
  onSelectWeekStart,
  subtab,
  onSubtabChange,
  rows,
  loading,
  dispositionsTruncated,
  canDisposition,
  canAcceptCritical,
  onAcceptFlag,
  onEditFill,
  onReconcileWeek,
  vehicles,
  fuelEntries,
  trips,
  adjustments,
  transactions,
  dateRange,
  periodLocked = false,
  preferredVehicleId = null,
  tripsLoading = false,
  onRefreshStopToStop,
  weekPickerMobileOnly = false,
}: FuelIntegrityDeskProps) {
  const phone = useIsMobile();
  const selected = periods.find((p) => p.weekStart === selectedWeekStart) || null;

  // GPS km only when the fleet has at least one tracker; a stale selection falls back to Fill flags.
  const hasTrackers = vehicles.some((v) => Boolean(v.gpsTrackerId));
  useEffect(() => {
    if (subtab === 'telematics' && !hasTrackers) onSubtabChange('fill-flags');
  }, [subtab, hasTrackers, onSubtabChange]);

  const visibleTabs: [FuelIntegritySubtab, string][] = hasTrackers
    ? [...BASE_TABS, ['telematics', 'GPS km']]
    : BASE_TABS;
  const activeSubtab: FuelIntegritySubtab =
    subtab === 'stop-to-stop' ? 'stop-to-stop' : subtab === 'telematics' && hasTrackers ? 'telematics' : 'fill-flags';

  return (
    <div className="space-y-6 max-md:space-y-0">
      {weekPickerMobileOnly && !phone ? null : <PhoneFixed className="rfu">
      <div className={"flex flex-wrap items-center justify-end gap-3 max-md:[&>*]:w-full"}>
          <FuelIntegrityWeekActions
            periods={periods}
            selectedWeekStart={selectedWeekStart}
            onSelectWeekStart={onSelectWeekStart}
            onReconcileWeek={onReconcileWeek}
          />
      </div>
      </PhoneFixed>}

      {/* Stitch fuel_integrity_fills_this_week_gps_km: underlined tab row. */}
      <PhoneFixed className="rfu">
      <div role="tablist" className="flex max-w-full items-center gap-1 self-start overflow-x-auto rounded-full bg-white p-1.5 shadow-[inset_0_0_0_1px_#e9ecf5] [scrollbar-width:none] w-fit dark:bg-slate-900 max-md:w-full max-md:p-1">
        {visibleTabs.map(([id, label]) => {
          const active = activeSubtab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`min-h-11 shrink-0 rounded-full px-5 text-[13px] max-md:min-h-12 max-md:flex-1 max-md:whitespace-nowrap max-md:px-3 max-md:text-[15px] font-semibold transition-all ${active ? 'bg-gradient-to-r from-indigo-600 to-sky-500 max-md:![background-image:linear-gradient(to_right,#4f46e5,#0ea5e9)] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300'}`}
              onClick={() => onSubtabChange(id)}
            >
              {label}
            </button>
          );
        })}
      </div>
      </PhoneFixed>

      {activeSubtab === 'telematics' ? (
        <FuelTelematicsPanel
          vehicles={vehicles}
          fuelEntries={fuelEntries}
          weekStart={selected?.weekStart ?? null}
          weekEnd={selected?.weekEnd ?? null}
        />
      ) : activeSubtab === 'stop-to-stop' ? (
        <FuelStopToStopPanel
          vehicles={vehicles}
          fuelEntries={fuelEntries}
          trips={trips}
          adjustments={adjustments}
          transactions={transactions}
          dateRange={dateRange}
          periodLocked={periodLocked || Boolean(selected?.locked)}
          preferredVehicleId={preferredVehicleId}
          tripsLoading={tripsLoading}
          onRefresh={onRefreshStopToStop}
        />
      ) : (
        <FuelFlagsDesk
          periods={periods}
          selectedWeekStart={selectedWeekStart}
          onSelectWeekStart={onSelectWeekStart}
          rows={rows}
          loading={loading}
          dispositionsTruncated={dispositionsTruncated}
          canDisposition={canDisposition}
          canAcceptCritical={canAcceptCritical}
          onAcceptFlag={onAcceptFlag}
          onEditFill={onEditFill}
          embeddedInShell
        />
      )}
    </div>
  );
}
