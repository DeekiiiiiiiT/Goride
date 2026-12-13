/**
 * The "Tracker" line for one fill (Stitch: fuel_log_fill_opened_tracker_line + fuel_log_tracker_section_states):
 * the pump chip, the one-line reason, and See on map. Only rendered for a car with a tracker.
 */
import React, { useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { PumpChip } from './PumpChip';
import { PumpMapOverlay } from './PumpMapOverlay';
import { pumpHasMap, pumpSentence, type PumpCheck, usePumpChecks } from './pumpCheck';

export type PumpTrackerViewProps = {
  check: PumpCheck | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSeeMap: () => void;
};

/** Presentational: one state of the Tracker line. */
export function PumpTrackerView({ check, loading, error, onRetry, onSeeMap }: PumpTrackerViewProps) {
  if (check) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <PumpChip result={check.result} />
          <span className="text-[15px] text-[#0d1c2e] dark:text-zinc-100">{pumpSentence(check)}</span>
        </div>
        {pumpHasMap(check) ? (
          <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={onSeeMap}>
            <MapIcon className="mr-2 h-4 w-4" /> See on map
          </Button>
        ) : null}
      </div>
    );
  }
  if (loading) {
    // Placeholder in the shape of the pump chip + its one-line reason.
    return (
      <div className="flex flex-wrap items-center gap-3 py-3" aria-busy="true" aria-label="Checking the tracker">
        <Skeleton className="h-7 w-24 rounded-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col items-start gap-3 py-3">
        <p className="text-[15px] text-red-700 dark:text-red-300">{error}</p>
        <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  return null;
}

/** Loads the check for one fill and shows the Tracker line plus its map. */
export function FuelEntryPumpCheck({
  entryId,
  plate,
  carTitle,
  stationName,
  whenLabel,
  amountLabel,
}: {
  entryId: string;
  plate: string;
  carTitle: string;
  stationName: string;
  whenLabel: string;
  amountLabel: string;
}) {
  const ids = React.useMemo(() => [entryId], [entryId]);
  const { checks, loading, error, reload } = usePumpChecks(ids);
  const [mapOpen, setMapOpen] = useState(false);
  const check = checks[entryId] ?? null;
  // Nothing came back (e.g. the car has no tracker on the server side): no section at all.
  if (!check && !loading && !error) return null;
  return (
    <>
      {/* Same look as the fill panel's other sections ("Where", "Odometer"). */}
      <section className="flex flex-col gap-2" aria-label="Tracker">
        <h4 className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#47464c] dark:text-zinc-400">
          <span className="material-symbols-outlined text-[18px]">pin_drop</span>
          Tracker
        </h4>
        <div className="rounded-2xl bg-[#f8f9ff] px-5 py-1 dark:bg-zinc-900/50">
          <PumpTrackerView
            check={check}
            loading={loading}
            error={error}
            onRetry={() => void reload()}
            onSeeMap={() => setMapOpen(true)}
          />
        </div>
      </section>
      {check && pumpHasMap(check) ? (
        <PumpMapOverlay
          open={mapOpen}
          onClose={() => setMapOpen(false)}
          entryId={entryId}
          plate={plate}
          carTitle={carTitle}
          stationName={stationName}
          whenLabel={whenLabel}
          amountLabel={amountLabel}
          check={check}
        />
      ) : null}
    </>
  );
}
