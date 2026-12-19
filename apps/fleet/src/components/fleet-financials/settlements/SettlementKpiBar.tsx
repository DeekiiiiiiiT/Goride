import { MoneyTile } from './settlementsLook';
import { SETTLEMENT_KPI_HELP } from './SettlementKpiBarCompact';

export type SettlementKpiBarProps = {
  settledOwes: number | null | undefined;
  cashHeld: number | null | undefined;
  fleetOwes: number | null | undefined;
  awaiting: number | null | undefined;
  cleared: number | null | undefined;
  loading?: boolean;
  /** @deprecated Prefer per-tile error flags — a single error blanked healthy KPIs. */
  error?: boolean;
  settledOwesError?: boolean;
  cashHeldError?: boolean;
  fleetOwesError?: boolean;
  awaitingError?: boolean;
  clearedError?: boolean;
  settledOwesSub?: string;
  cashHeldSub?: string;
  fleetOwesSub?: string;
  awaitingSub?: string;
  clearedSub?: string;
  directionLabels?: {
    awaiting?: string;
    cleared?: string;
  };
};

/**
 * Desktop money cards for Driver Settlements (Stitch). On error shows "—" and "Couldn't load",
 * never J$0.00. Errors are per card so a failed history fetch does not blank Collect totals.
 */
export function SettlementKpiBar({
  settledOwes,
  cashHeld,
  fleetOwes,
  awaiting,
  cleared,
  loading,
  error,
  settledOwesError,
  cashHeldError,
  fleetOwesError,
  awaitingError,
  clearedError,
  settledOwesSub,
  cashHeldSub,
  fleetOwesSub,
  awaitingSub,
  clearedSub,
  directionLabels,
}: SettlementKpiBarProps) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-5 xl:gap-6" aria-live="polite" aria-busy={loading ? true : undefined}>
      <MoneyTile testId="kpi-driver-owes" label="Driver owes" help={SETTLEMENT_KPI_HELP.driverOwes} value={settledOwes} tone="owes" sub={settledOwesSub} loading={loading} failed={Boolean(error || settledOwesError)} />
      <MoneyTile testId="kpi-cash-held" label="Cash held" help={SETTLEMENT_KPI_HELP.cashHeld} value={cashHeld} tone="held" sub={cashHeldSub} loading={loading} failed={Boolean(error || cashHeldError)} />
      <MoneyTile testId="kpi-fleet-owes" label="Fleet owes" help={SETTLEMENT_KPI_HELP.fleetOwes} value={fleetOwes} tone="fleet" sub={fleetOwesSub} loading={loading} failed={Boolean(error || fleetOwesError)} />
      <MoneyTile testId="kpi-awaiting" label={directionLabels?.awaiting || 'Awaiting bank clear'} help={SETTLEMENT_KPI_HELP.awaiting} value={awaiting} tone="held" sub={awaitingSub} loading={loading} failed={Boolean(error || awaitingError)} />
      <MoneyTile testId="kpi-cleared" label={directionLabels?.cleared || 'Cleared since Monday'} help={SETTLEMENT_KPI_HELP.cleared} value={cleared} tone="ink" sub={clearedSub} loading={loading} failed={Boolean(error || clearedError)} />
    </div>
  );
}
