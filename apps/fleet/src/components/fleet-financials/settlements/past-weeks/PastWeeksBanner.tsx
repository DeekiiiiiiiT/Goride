import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardList, X } from 'lucide-react';
import { toast } from 'sonner';
import { settlementKeys } from '../../../../hooks/useSettlementQueue';
import { SettlementCommandApiError, settlementCommandsApi } from '../../../../services/settlementCommandsApi';
import { carriedBalanceSuccessToast } from '../../../../utils/carriedBalanceRepairCopy';
import {
  bannerLabel,
  keptRepairCopy,
  PAST_WEEK_STEP_TITLES,
  PAST_WEEKS_NOT_LIVE,
} from '../../../../utils/pastWeeksCleanupCopy';
import { CarriedBalanceRepairBox } from './CarriedBalanceRepairBox';
import {
  ackPastWeeks,
  isPastWeeksAcked,
  setPastWeeksReturn,
  peekPastWeeksReturn,
  takePastWeeksReturn,
} from '../../../../utils/pastWeeksCleanupSession';
import { cn } from '../../../ui/utils';
import { btn, Notice } from '../settlementsLook';
import { PastWeeksCleanupDialog } from './PastWeeksCleanupDialog';
import { PhoneAlert } from '../../../phone/PhoneFrame';
import { PhoneAlertSheet } from '../../../phone/PhoneAlertSheet';

type StepId = 1 | 2 | 3 | 4;

export function PastWeeksBanner({
  hubTab,
  driverNameFor,
  onOpenCloseWeek,
}: {
  hubTab: string;
  driverNameFor: (driverId: string) => string;
  onOpenCloseWeek: (weekKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [initialStep, setInitialStep] = useState<StepId>(1);
  const [hidden, setHidden] = useState(false);
  const [repairBusy, setRepairBusy] = useState(false);
  const [carriedBusy, setCarriedBusy] = useState(false);
  const [carriedApplyError, setCarriedApplyError] = useState<string | null>(null);
  const qc = useQueryClient();
  const statusQuery = useQuery({
    queryKey: ['past-weeks-cleanup-status'],
    queryFn: () => settlementCommandsApi.pastWeeksStatus(),
    staleTime: 15_000,
  });

  useEffect(() => {
    if (hubTab !== 'cash') return;
    if (statusQuery.data?.partialWriteOff !== true) return;
    const step = takePastWeeksReturn();
    if (step == null) return;
    setInitialStep(step as StepId);
    setOpen(true);
  }, [hubTab, statusQuery.data?.partialWriteOff]);

  const status = statusQuery.data;
  const namedDriver = status?.keptRepair?.driverId || status?.driverId || '';
  const driverName = namedDriver ? driverNameFor(namedDriver) || 'Driver' : 'Driver';

  const carriedQuery = useQuery({
    queryKey: ['carried-balance-corrections', namedDriver],
    queryFn: () =>
      settlementCommandsApi.carriedBalanceCorrections({
        confirm: false,
        driverId: namedDriver || undefined,
      }),
    enabled: Boolean(namedDriver),
    staleTime: 15_000,
  });
  const carriedPreview = carriedQuery.data;
  const showCarried =
    (carriedPreview?.lines?.length ?? 0) > 0 || (carriedPreview?.drift?.length ?? 0) > 0;

  const runCarriedApply = async () => {
    if (!namedDriver) return;
    setCarriedBusy(true);
    setCarriedApplyError(null);
    try {
      const result = await settlementCommandsApi.carriedBalanceCorrections({
        confirm: true,
        driverId: namedDriver,
      });
      const expected = result.expectedLandingSettlement ?? carriedPreview?.expectedLandingSettlement;
      toast.success(carriedBalanceSuccessToast(driverName, expected));
      await Promise.all([
        carriedQuery.refetch(),
        statusQuery.refetch(),
        qc.invalidateQueries({ queryKey: settlementKeys.all }),
      ]);
    } catch (error) {
      const message =
        error instanceof SettlementCommandApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not move the rest onto 19 Oct';
      setCarriedApplyError(message);
    } finally {
      setCarriedBusy(false);
    }
  };

  const openOn = (step: StepId) => {
    if (status?.partialWriteOff !== true) return;
    setInitialStep(step);
    setOpen(true);
  };

  const runRepair = async (action: 'restore' | 'leave') => {
    if (!status?.keptRepair || status.partialWriteOff !== true) return;
    setRepairBusy(true);
    try {
      await settlementCommandsApi.legacyKeptRepair({
        confirm: true,
        action,
        driverId: status.keptRepair.driverId || status.driverId,
      });
      toast.success(action === 'restore' ? 'The two halves are on the open week.' : 'The full write-off stays.');
      await statusQuery.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the two half weeks');
    } finally {
      setRepairBusy(false);
    }
  };

  const undeployed = statusQuery.isError
    && statusQuery.error instanceof SettlementCommandApiError
    && statusQuery.error.status === 404;
  const serverLive = status?.partialWriteOff === true;
  const acked = Boolean(status?.complete && isPastWeeksAcked(status.driverId));
  const repair = serverLive ? status?.keptRepair : null;
  const showCleanup = !hidden && (
    Boolean(status && status.applicable && !acked && !status.complete)
    || Boolean(status?.complete && !acked)
  );

  // Keep the overlay mounted if it is open. A status refetch must not close it.
  if (!open && statusQuery.isLoading) return null;
  if (
    !open
    && !showCleanup
    && !repair
    && !showCarried
    && !undeployed
    && !statusQuery.isError
    && peekPastWeeksReturn() == null
  ) {
    return null;
  }

  if (!open && (undeployed || (status && !serverLive))) {
    return (
      <PhoneAlert id="past-weeks" tone="warning" title="Past-week clean-up" body={PAST_WEEKS_NOT_LIVE}>
        <Notice tone="amber">{PAST_WEEKS_NOT_LIVE}</Notice>
      </PhoneAlert>
    );
  }

  if (!open && statusQuery.isError && !undeployed) {
    return (
      <PhoneAlert
        id="past-weeks"
        tone="warning"
        title="Past-week clean-up couldn't load."
        actionLabel="Try again"
        onAction={() => void statusQuery.refetch()}
      >
      <Notice
        tone="amber"
        action={
          <button type="button" className={cn(btn.secondary, '!h-11 shrink-0')} onClick={() => void statusQuery.refetch()}>
            Try again
          </button>
        }
      >
        Past-week clean-up couldn't load.
      </Notice>
      </PhoneAlert>
    );
  }

  const step = !status || status.step === 'done' ? null : status.step;

  return (
    <>
      {repair ? (
        <PhoneAlertSheet id="past-weeks-halves" tone="warning" title="Two half weeks need a decision">
        <div className="space-y-3 rounded-[24px] border border-[#fde68a] bg-[#fffbeb] p-5 text-[15px] leading-[22px] text-[#78350f] dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p>{keptRepairCopy(driverName, repair.weeks, repair.net)}</p>
          {repair.reason ? <p>{repair.reason}</p> : null}
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              className={btn.primary}
              disabled={repairBusy || !repair.canRestore}
              onClick={() => void runRepair('restore')}
            >
              Put the halves back
            </button>
            <button
              type="button"
              className={btn.secondary}
              disabled={repairBusy}
              onClick={() => void runRepair('leave')}
            >
              Leave the full write-off
            </button>
          </div>
        </div>
        </PhoneAlertSheet>
      ) : null}
      {showCarried && carriedPreview ? (
        <PhoneAlertSheet id="past-weeks-carried" tone="warning" title={`Carried balance to fix for ${driverName}`}>
          <CarriedBalanceRepairBox
            driverName={driverName}
            preview={carriedPreview}
            busy={carriedBusy}
            applyError={carriedApplyError}
            onApply={() => void runCarriedApply()}
          />
        </PhoneAlertSheet>
      ) : null}
      {showCleanup && status?.complete ? (
        <PhoneAlert
          id="past-weeks-cleanup"
          count={false}
          title="Clean-up complete"
          actionLabel="Dismiss clean-up"
          onAction={() => {
            ackPastWeeks(status.driverId);
            setHidden(true);
          }}
        >
        <div className="flex items-center justify-between gap-3 rounded-[24px] border border-[#a7f3d0] bg-[#ecfdf5] px-5 py-3 text-[15px] text-[#065f46] dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <p className="flex items-center gap-2 font-semibold">
            <Check className="h-5 w-5" aria-hidden />
            Clean-up complete
          </p>
          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/60"
            aria-label="Dismiss clean-up"
            onClick={() => {
              ackPastWeeks(status.driverId);
              setHidden(true);
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        </PhoneAlert>
      ) : showCleanup ? (
        <PhoneAlert
          id="past-weeks-cleanup"
          tone="warning"
          title={`Past-week clean-up for ${driverName}`}
          body={`${step ? `Step ${step} of 4: ${PAST_WEEK_STEP_TITLES[step]}. ` : ''}Old balances from before the system still need a decision. Continue to finish the clean-up.`}
          actionLabel={serverLive ? 'Continue' : undefined}
          onAction={serverLive ? () => openOn(step || 1) : undefined}
        >
        <div
          className="flex flex-col gap-4 rounded-[24px] border border-[#fecdd3] bg-[#fff1f2] p-5 shadow-[0_20px_40px_-24px_rgba(225,29,72,0.35)] md:flex-row md:items-center md:justify-between md:border-[#fde68a] md:bg-[#fffbeb] md:shadow-none dark:border-amber-900 dark:bg-amber-950/40"
          data-testid="past-weeks-banner"
        >
          <div className="flex min-w-0 gap-4">
            <span
              aria-hidden
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-white text-[#e11d48] shadow-sm md:bg-[#fef3c7] md:text-[#b45309] dark:bg-slate-900"
            >
              <ClipboardList className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="sr-only">{step ? bannerLabel(driverName, step) : 'Past-week clean-up'}</p>
              <p aria-hidden className="text-[17px] font-bold leading-6 text-[#0b1026] dark:text-slate-50">
                Past-week clean-up for {driverName}
              </p>
              {step ? (
                <p aria-hidden className="text-[14px] font-semibold leading-5 text-[#be123c] md:text-[#b45309]">
                  Step {step} of 4: {PAST_WEEK_STEP_TITLES[step]}
                </p>
              ) : null}
              <p className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-slate-300">
                Old balances from before the system still need a decision. Continue to finish the clean-up.
              </p>
            </div>
          </div>
          <button
            type="button"
            className={cn(btn.secondary, 'w-full shrink-0 md:w-auto md:min-w-[140px]')}
            disabled={!serverLive}
            onClick={() => openOn(step || 1)}
          >
            Continue
          </button>
        </div>
        </PhoneAlert>
      ) : null}
      <PastWeeksCleanupDialog
        open={open}
        initialStep={initialStep}
        driverId={status?.driverId || ''}
        driverName={driverName}
        nameFor={driverNameFor}
        onOpenChange={setOpen}
        onOpenCloseWeek={(weekKey) => {
          setPastWeeksReturn(2);
          onOpenCloseWeek(weekKey);
        }}
      />
    </>
  );
}
