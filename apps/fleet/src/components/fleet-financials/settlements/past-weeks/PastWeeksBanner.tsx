import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { settlementKeys } from '../../../../hooks/useSettlementQueue';
import { SettlementCommandApiError, settlementCommandsApi } from '../../../../services/settlementCommandsApi';
import { carriedBalanceSuccessToast } from '../../../../utils/carriedBalanceRepairCopy';
import {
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
import { btn } from '../settlementsLook';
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
      <PhoneAlert id="past-weeks" tone="warning" title="Past-week clean-up" body={PAST_WEEKS_NOT_LIVE} wide="header" />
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
        wide="header"
      />
    );
  }

  const step = !status || status.step === 'done' ? null : status.step;

  return (
    <>
      {repair ? (
        <PhoneAlertSheet id="past-weeks-halves" wide="header" tone="warning" title="Two half weeks need a decision">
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
        <PhoneAlertSheet id="past-weeks-carried" wide="header" tone="warning" title={`Carried balance to fix for ${driverName}`}>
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
          wide="bell"
        />
      ) : showCleanup ? (
        <PhoneAlert
          id="past-weeks-cleanup"
          tone="warning"
          title={`Past-week clean-up for ${driverName}`}
          body={`${step ? `Step ${step} of 4: ${PAST_WEEK_STEP_TITLES[step]}. ` : ''}Old balances from before the system still need a decision. Continue to finish the clean-up.`}
          actionLabel={serverLive ? 'Continue' : undefined}
          onAction={serverLive ? () => openOn(step || 1) : undefined}
          wide="header"
        />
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
