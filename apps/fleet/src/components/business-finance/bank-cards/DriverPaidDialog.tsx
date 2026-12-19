/**
 * Bank & Cards — "A driver paid me". Money from a driver is the cash they owed, already counted
 * when it is logged in the driver's cash wallet. So the bank line only ever links to that one
 * logged payment: pick it if it is there, or log it now (same Log cash step) and link it.
 */
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { bankCardsService, type DriverPaymentMatch, type StatementLine } from '../../../services/bankCardsService';
import { CashGateError, collectCashPayment, useCashCollection } from '../../../hooks/useCashCollection';
import { usePermissions } from '../../../hooks/usePermissions';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { errText } from './bcParts';
import { BcStep, InfoPanel, LoadError, SelectBox, bc, btn, headingFont, labelCls, rowBtn } from './bcLook';

const EPS = 0.005;

function weekOf(anchor: string): string {
  return `week of ${dayLabel(anchor)}`;
}

/** Unique per bank line, so the payment logged from here can be found again and never logged twice. */
export function bankLineReference(line: Pick<StatementLine, 'id' | 'postedOn'>): string {
  return `Bank ${line.postedOn} · ${line.id.slice(0, 8)}`;
}

export function DriverPaidDialog({
  line,
  onClose,
  onDone,
}: {
  line: StatementLine;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  // Logging a driver payment is the same step as Log cash, so it needs the same right.
  const canLog = can('settlements.collect');
  const amount = Math.abs(line.amount);
  const [busy, setBusy] = React.useState(false);
  const matches = useQuery({
    queryKey: ['bank-cards', 'driver-payments', line.id],
    queryFn: async () => (await bankCardsService.driverPayments(line.id)).data,
  });
  const cash = useCashCollection({ enabled: canLog, loadWhenOpen: false });
  const [driverId, setDriverId] = React.useState('');
  const [weekAnchor, setWeekAnchor] = React.useState('');
  const driver = cash.drivers.find((d) => d.driverId === driverId);
  const weeks = driver?.weeks.filter((w) => w.owedMajor > EPS) ?? [];
  const week = weeks.find((w) => w.periodAnchor === weekAnchor);
  const tooMuch = week ? amount > week.owedMajor + EPS : false;

  React.useEffect(() => {
    // Newest owing week on or before the bank date; else the newest owing week.
    const near = weeks.find((w) => w.periodAnchor <= line.postedOn) ?? weeks[0];
    setWeekAnchor(near?.periodAnchor || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverId]);

  const link = async (pay: DriverPaymentMatch) => {
    setBusy(true);
    try {
      await bankCardsService.driverPayment(line.id, pay.id);
      onDone(`Linked to ${pay.driverName}'s payment, ${weekOf(pay.weekAnchor)}`);
    } catch (e) {
      toast.error(errText(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const logAndLink = async () => {
    if (!driver || !week) return;
    setBusy(true);
    const reference = bankLineReference(line);
    try {
      // A payment logged from this line before (a lost answer) is linked, never logged again.
      let movementId = (await bankCardsService.driverPayments(line.id)).data.find((p) => p.reference === reference)?.id ?? null;
      if (!movementId) {
        // Fixed key per bank line: a retry returns the same payment instead of logging it twice.
        const res = await collectCashPayment(qc, {
          driverId: driver.driverId,
          weekAnchor: week.periodAnchor,
          amount,
          expectedOutstanding: week.owedMajor,
          method: 'Bank Transfer',
          reference,
          note: `From bank statement: ${line.description}`,
          idempotencyKey: `bank-line:${line.id}`,
        });
        movementId =
          res.movementId ??
          (await bankCardsService.driverPayments(line.id)).data.find((p) => p.reference === reference)?.id ??
          null;
      }
      if (!movementId) {
        toast.error('The payment was logged, but Roam could not link it yet. Open this payment again in a minute.');
        void matches.refetch();
        return;
      }
      await bankCardsService.driverPayment(line.id, movementId);
      onDone(`Logged and linked: ${driver.driverName}, ${weekOf(week.periodAnchor)}`);
    } catch (e) {
      if (e instanceof CashGateError && e.code === 'PERIOD_FROZEN') {
        toast.error('That week is closed. Reopen it in Close Week, or pick another week.');
      } else if (e instanceof CashGateError && e.code === 'STALE_RESIDUAL') {
        toast.error("The driver's balance just changed. Pick the week again.");
      } else {
        toast.error(errText(e, 'That did not work. Try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const list = matches.data ?? [];

  return (
    <BcStep
      title={`A driver paid me ${jd(amount)}`}
      titleId="bc-driver-paid"
      onClose={onClose}
      locked={busy}
      testId="bc-driver-paid-step"
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {canLog ? (
            <button
              type="button"
              className={btn.primary}
              disabled={busy || !driver || !week || tooMuch}
              onClick={() => void logAndLink()}
            >
              {busy ? 'Saving…' : 'Log it and link'}
            </button>
          ) : null}
        </>
      }
    >
      <p className={cn(bc.text, bc.body)}>
        This is cash the driver owed. Roam counts it once: in the driver's cash wallet. The bank line only links to it.
      </p>

      <section className="mt-6">
        <h3 className={bc.section} style={headingFont}>Already logged in Roam</h3>
        {matches.isLoading ? (
          <div className={cn(bc.skeleton, 'mt-3 h-16 w-full')} aria-hidden />
        ) : matches.isError ? (
          <LoadError message={errText(matches.error, "Couldn't load driver payments.")} onRetry={() => void matches.refetch()} />
        ) : list.length ? (
          <ul className="mt-3 space-y-3">
            {list.map((p) => (
              <li key={p.id} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
                <div className="min-w-0 flex-1">
                  <p className={cn('text-[15px] font-semibold', bc.ink)}>
                    {p.driverName} · {weekOf(p.weekAnchor)}
                  </p>
                  <p className={cn(bc.small, bc.muted)}>
                    {jd(p.amount)} · logged {dayLabel(p.loggedOn)}
                    {p.method ? ` · ${p.method}` : ''}
                    {p.reference ? ` · ${p.reference}` : ''}
                  </p>
                </div>
                <button type="button" className={cn(rowBtn.soft, 'w-full sm:w-auto')} disabled={busy} onClick={() => void link(p)}>
                  Link
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn(bc.text, bc.body, 'mt-3')}>
            No driver payment of {jd(amount)} was logged near {dayLabel(line.postedOn)}.
          </p>
        )}
      </section>

      {canLog ? (
        <section className={cn('mt-6 border-t pt-6', bc.line)}>
          <h3 className={bc.section} style={headingFont}>Not logged yet? Log it now</h3>
          <p className={cn(bc.small, bc.muted, 'mt-2')}>
            Saved in the driver's cash wallet as a Bank Transfer of {jd(amount)}, then linked here.
          </p>
          {cash.isLoading ? (
            <div className={cn(bc.skeleton, 'mt-3 h-[52px] w-full')} aria-hidden />
          ) : cash.drivers.length === 0 ? (
            <p className={cn(bc.text, bc.body, 'mt-3')}>No driver owes cash right now.</p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="bc-dp-driver" className={labelCls}>Driver</label>
                <SelectBox id="bc-dp-driver" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                  <option value="">Pick the driver</option>
                  {cash.drivers.map((d) => (
                    <option key={d.driverId} value={d.driverId}>
                      {d.driverName} · owes {jd(d.totalOwed)}
                    </option>
                  ))}
                </SelectBox>
              </div>
              <div>
                <label htmlFor="bc-dp-week" className={labelCls}>Week it pays for</label>
                <SelectBox id="bc-dp-week" value={weekAnchor} disabled={!driver} onChange={(e) => setWeekAnchor(e.target.value)}>
                  {!driver ? <option value="">Pick the driver first</option> : null}
                  {weeks.map((w) => (
                    <option key={w.periodAnchor} value={w.periodAnchor}>
                      {weekOf(w.periodAnchor)} · owes {jd(w.owedMajor)}
                    </option>
                  ))}
                </SelectBox>
              </div>
            </div>
          )}
          {tooMuch && week ? (
            <InfoPanel tone="rose" className="mt-3">
              This is more than the {jd(week.owedMajor)} owed for that week. Pick another week, or split it in the driver's cash wallet.
            </InfoPanel>
          ) : null}
          {!driver && cash.drivers.length > 0 ? <p className={cn(bc.small, bc.muted, 'mt-3')}>Pick the driver and the week to log it.</p> : null}
        </section>
      ) : null}
    </BcStep>
  );
}
