/**
 * Pay / Collect / Write off over Week Reconciliation step 7. Same forms and the same server commands as
 * Driver Settlements, for the one week that is open. The week page listens for the save and refreshes itself.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { parseISO } from 'date-fns';
import { toast } from 'sonner';
import { LogCashPaymentModal } from '../../drivers/LogCashPaymentModal';
import { RecordPayoutModal } from '../../drivers/RecordPayoutModal';
import { CashWriteOffModal } from '../../drivers/CashWriteOffModal';
import { CashGateError, collectCashPayment, payDriverWeek } from '../../../hooks/useCashCollection';
import { invalidateSettlementQueries, newIdempotencyKey } from '../../../hooks/useSettlementCommands';
import {
  isMoneyLockedError,
  isPeriodFrozenError,
  isSettlementCommandUnavailable,
  settlementCommandsApi,
  SettlementCommandApiError,
} from '../../../services/settlementCommandsApi';
import { NoticeStop } from '../../../services/driverNotices';
import { RECON_WEEK_CHANGED_EVENT } from '../../../services/reconWeekContext';
import { formatJMD } from '../../../utils/formatJMD';

export type WeekMoneyAction = {
  kind: 'collect' | 'pay' | 'write_off';
  driverId: string;
  driverName: string;
  weekKey: string;
  weekEnd: string;
  /** Amount to start with (what the row shows). */
  amount: number;
  /** What the server should still have open for this week; it refuses when this moved. */
  expected: number;
  /** Words beside the amount, as on the row. */
  label: string;
};

/** Plain words for a refusal. `close`: the numbers on the form are no longer right. */
function refusal(err: unknown): { message: string; close: boolean } {
  const code = err instanceof CashGateError || err instanceof SettlementCommandApiError ? String(err.code || '') : '';
  if (code === 'PERIOD_FROZEN' || isPeriodFrozenError(err)) {
    return { message: 'This week is closed. Re-open it first, then try again.', close: true };
  }
  if (code === 'STALE_RESIDUAL') {
    return { message: 'The amount changed since you opened this. Check it and try again.', close: true };
  }
  if (isMoneyLockedError(err)) {
    return { message: 'Finish this week’s fuel and tolls first.', close: false };
  }
  if (code === 'SERVER_STALE' || isSettlementCommandUnavailable(err)) {
    return { message: "Couldn't save. Check your connection and try again.", close: false };
  }
  return { message: err instanceof Error && err.message ? err.message : "Couldn't save. Try again.", close: false };
}

export function WeekMoneyDialogs({ action, onClose }: { action: WeekMoneyAction | null; onClose: () => void }) {
  const qc = useQueryClient();
  // Keep the last action while the form closes, so its words don't blank out on the way.
  const [last, setLast] = useState<WeekMoneyAction | null>(action);
  useEffect(() => {
    if (action) setLast(action);
  }, [action]);
  const a = action ?? last;
  // One key per opened form and amount: pressing Confirm again after a lost answer never records it twice.
  const keys = useRef(new Map<number, string>());
  useEffect(() => {
    keys.current = new Map();
  }, [action]);
  const keyFor = (amount: number) => {
    const known = keys.current.get(amount);
    if (known) return known;
    const made = newIdempotencyKey();
    keys.current.set(amount, made);
    return made;
  };
  const saving = useRef(false);
  /** The form stays up until its save has finished, so it can't close another driver's form later. */
  const closeForm = () => {
    if (!saving.current) onClose();
  };

  // "This week changed — Reload week" shows on the page; don't leave a form on top of it.
  useEffect(() => {
    if (!action) return;
    window.addEventListener(RECON_WEEK_CHANGED_EVENT, onClose);
    return () => window.removeEventListener(RECON_WEEK_CHANGED_EVENT, onClose);
  }, [action, onClose]);

  const periods = useMemo(
    () =>
      a
        ? [
            {
              start: parseISO(`${a.weekKey}T12:00:00`),
              end: parseISO(`${a.weekEnd}T12:00:00`),
              amountOwed: a.amount,
              amountPaid: 0,
              balance: a.amount,
              status: 'Unpaid',
            },
          ]
        : [],
    [a],
  );
  if (!a) return null;

  const refresh = async () => {
    invalidateSettlementQueries(qc);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['recon-settlement-movements'] }),
      qc.refetchQueries({ queryKey: ['settlements', 'queue'] }),
    ]);
  };
  const run = async (save: () => Promise<void>) => {
    saving.current = true;
    try {
      await save();
      // The money is saved: a failed refresh must not read as a failed save.
      await refresh().catch(() => {});
    } catch (err) {
      if (err instanceof NoticeStop) {
        if (err.closeForm) void refresh();
        throw err;
      }
      const { message, close } = refusal(err);
      if (close) {
        onClose();
        void refresh();
      }
      throw new Error(message);
    } finally {
      saving.current = false;
    }
  };
  const open = (kind: WeekMoneyAction['kind']) => action?.kind === kind;

  return (
    <>
      <LogCashPaymentModal
        isOpen={open('collect')}
        onClose={closeForm}
        driverName={a.driverName}
        cashOwed={a.amount}
        initialAmount={a.amount}
        initialWorkPeriodStart={`${a.weekKey}T12:00:00.000Z`}
        initialWorkPeriodEnd={`${a.weekEnd}T12:00:00.000Z`}
        periods={periods}
        allowedTypes={['payment']}
        fixedWeekLabel={a.label}
        suppressSuccessToast
        onSave={async (p) => {
          await run(async () => {
            await collectCashPayment(qc, {
              driverId: a.driverId,
              weekAnchor: a.weekKey,
              amount: p.amount,
              method: p.paymentMethod,
              reference: p.referenceNumber,
              note: p.notes,
              expectedOutstanding: a.expected,
              idempotencyKey: keyFor(p.amount),
            });
          });
          toast.success(`${formatJMD(p.amount, 2)} collected from ${a.driverName}`);
        }}
      />
      <RecordPayoutModal
        isOpen={open('pay')}
        onClose={closeForm}
        driverId={a.driverId}
        driverName={a.driverName}
        maxAmount={a.amount}
        workPeriodStart={a.weekKey}
        workPeriodEnd={a.weekEnd}
        onSave={(p) =>
          run(async () => {
            const { needsApproval } = await payDriverWeek(qc, {
              driverId: a.driverId,
              weekAnchor: a.weekKey,
              amount: p.amount,
              method: p.paymentMethod,
              reference: p.referenceNumber,
              note: p.notes,
              expectedOutstanding: a.expected,
              idempotencyKey: keyFor(p.amount),
            });
            if (needsApproval) toast.info('Sent for approval');
          })
        }
      />
      <CashWriteOffModal
        isOpen={open('write_off')}
        onClose={closeForm}
        driverName={a.driverName}
        maxAmount={a.amount}
        workPeriodStart={a.weekKey}
        workPeriodEnd={a.weekEnd}
        onSave={(p) =>
          run(async () => {
            await settlementCommandsApi.writeOff({
              driverId: a.driverId,
              weekAnchor: a.weekKey,
              amount: p.amount,
              reason: p.reason,
              idempotencyKey: keyFor(p.amount),
              expectedOutstanding: a.expected,
            });
          })
        }
      />
    </>
  );
}
