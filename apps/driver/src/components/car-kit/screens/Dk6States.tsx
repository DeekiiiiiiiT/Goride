// Section 06: the car kit's other states (loading, no car, no kit list, couldn't load, report didn't send),
// in the Cockpit look. The old Stitch port toggled hidden views by DOM id; this renders the one state.
import { Car, CircleAlert, PackageOpen } from 'lucide-react';
import type { CarKitDk6View } from '../carKitNavigation';
import type { DriverCarKitPayload } from '../../../services/driverInventoryApi';
import { carKitPlateOnly, formatSyncedAt } from '../carKitDisplay';
import { CockpitEmpty, CockpitError, CockpitLoadingRows } from '../../cockpit/CockpitState';
import { VehicleChip } from '../../fleet/expenses/ExpenseStepParts';

export function Dk6States({
  activeState,
  onRetry,
  kit,
  failedDraft,
  onResend,
}: {
  activeState?: CarKitDk6View;
  onRetry?: () => void;
  /** Kept for callers; the dev-only state switcher is gone. */
  showInspector?: boolean;
  kit?: DriverCarKitPayload | null;
  failedDraft?: { itemLabel: string; issueLabel: string; note?: string } | null;
  sendErrorRef?: string | null;
  onResend?: () => void;
}) {
  const state = activeState ?? 'loading';
  const plate = carKitPlateOnly(kit);
  const carName = kit?.vehicleMakeModel?.trim() || undefined;
  const syncLabel = formatSyncedAt(kit?.lastSyncedAt);
  const car = carName || (plate && plate !== '—') ? <VehicleChip name={carName} plate={plate && plate !== '—' ? plate : undefined} /> : null;

  return (
    <div className="driver-car-kit-stitch flex flex-1 flex-col gap-3" data-testid={`car-kit-state-${state}`}>
      {state === 'loading' ? (
        <div role="status" aria-label="Loading your kit">
          <CockpitLoadingRows rows={4} />
        </div>
      ) : null}

      {state === 'nocar' ? <CockpitEmpty title="No car assigned" icon={Car} action={onRetry ? { label: 'Refresh', onClick: onRetry } : undefined} /> : null}

      {state === 'nokit' ? (
        <>
          {car}
          <div className="ck-glass flex flex-col items-center rounded-3xl px-5 py-8 text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
              <PackageOpen className="h-9 w-9 ck-accent" aria-hidden />
            </span>
            <h2 className="ck-head mt-4 text-[22px] font-bold ck-text">No kit list yet</h2>
            <p className="mt-1 text-[15px] ck-muted">Your fleet hasn't set one up for this car.</p>
            <button type="button" data-car-kit-action="open-report-sheet" className="ck-btn ck-btn-secondary mt-6 w-full">
              Report something in the car
            </button>
          </div>
        </>
      ) : null}

      {state === 'loadfailed' ? (
        <>
          {car}
          <CockpitError title="Couldn't load your kit" onRetry={() => onRetry?.()} />
          {syncLabel ? <p className="text-center text-[14px] ck-muted">Last updated {syncLabel}</p> : null}
        </>
      ) : null}

      {state === 'sendfailed' ? (
        <div className="ck-glass rounded-3xl p-5" role="alert">
          <p className="flex items-center gap-2 text-[17px] font-semibold text-[var(--ck-danger)]">
            <CircleAlert className="h-5 w-5 shrink-0" aria-hidden />
            Couldn't send your report
          </p>
          <p className="mt-1 text-[15px] ck-muted">It's still here. Sending again never makes a second report.</p>
          <div className="mt-4 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3">
            <p className="text-[16px] font-medium ck-text">{failedDraft?.itemLabel ?? 'Kit item'}</p>
            <p className="text-[14px] ck-muted">{failedDraft?.issueLabel ?? 'Reported issue'}</p>
            {failedDraft?.note?.trim() ? <p className="mt-2 text-[15px] ck-text">{failedDraft.note.trim()}</p> : null}
          </div>
          <button type="button" onClick={() => onResend?.()} className="ck-btn ck-btn-primary mt-4 w-full">
            Try again
          </button>
        </div>
      ) : null}
    </div>
  );
}
