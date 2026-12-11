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
import { bf, dayLabel, jmd } from '../simple/bfUi';
import { HubDialog, hub } from '../simple/hub/hubParts';
import { errText } from './bcParts';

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
    <HubDialog labelledBy="bc-driver-paid" onClose={onClose} busy={busy}>
      <h2 id="bc-driver-paid" className={`${bf.h2} ${bf.text}`}>
        A driver paid me {jmd(amount, true)}
      </h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>
        This is cash the driver owed. Roam counts it once: in the driver's cash wallet. The bank line only links to it.
      </p>

      <section className="mt-6">
        <p className={hub.sectionHead}>Already logged in Roam</p>
        {matches.isLoading ? (
          <div className={`${bf.skeleton} h-14 w-full mt-3`} aria-hidden />
        ) : matches.isError ? (
          <div className="mt-3 flex items-center gap-3">
            <p className={`${bf.body} ${bf.red}`}>{errText(matches.error, "Couldn't load driver payments.")}</p>
            <button type="button" className={bf.btn} onClick={() => void matches.refetch()}>
              Try again
            </button>
          </div>
        ) : list.length ? (
          <ul className="mt-3 space-y-2">
            {list.map((p) => (
              <li key={p.id} className={`${bf.card} px-4 py-3 flex items-center gap-3`}>
                <div className="flex-1 min-w-0">
                  <p className={`${bf.body} font-semibold ${bf.text}`}>
                    {p.driverName} · {weekOf(p.weekAnchor)}
                  </p>
                  <p className={`${bf.small} ${bf.muted}`}>
                    {jmd(p.amount, true)} · logged {dayLabel(p.loggedOn)}
                    {p.method ? ` · ${p.method}` : ''}
                    {p.reference ? ` · ${p.reference}` : ''}
                  </p>
                </div>
                <button type="button" className={bf.btnPrimary} disabled={busy} onClick={() => void link(p)}>
                  Link
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`${bf.body} ${bf.muted} mt-3`}>
            No driver payment of {jmd(amount, true)} was logged near {dayLabel(line.postedOn)}.
          </p>
        )}
      </section>

      {canLog ? (
        <section className={`mt-6 pt-6 border-t ${bf.divider}`}>
          <p className={hub.sectionHead}>Not logged yet? Log it now</p>
          <p className={`${bf.small} ${bf.muted} mt-2`}>
            Saved in the driver's cash wallet as a Bank Transfer of {jmd(amount, true)}, then linked here.
          </p>
          {cash.isLoading ? (
            <div className={`${bf.skeleton} h-11 w-full mt-3`} aria-hidden />
          ) : cash.drivers.length === 0 ? (
            <p className={`${bf.body} ${bf.muted} mt-3`}>No driver owes cash right now.</p>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={hub.fieldLabel}>Driver</span>
                <select className={hub.input} value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                  <option value="">Pick the driver</option>
                  {cash.drivers.map((d) => (
                    <option key={d.driverId} value={d.driverId}>
                      {d.driverName} · owes {jmd(d.totalOwed, true)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={hub.fieldLabel}>Week it pays for</span>
                <select
                  className={hub.input}
                  value={weekAnchor}
                  disabled={!driver}
                  onChange={(e) => setWeekAnchor(e.target.value)}
                >
                  {!driver ? <option value="">Pick the driver first</option> : null}
                  {weeks.map((w) => (
                    <option key={w.periodAnchor} value={w.periodAnchor}>
                      {weekOf(w.periodAnchor)} · owes {jmd(w.owedMajor, true)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {tooMuch && week ? (
            <p className={`${bf.small} ${bf.red} mt-3`}>
              This is more than the {jmd(week.owedMajor, true)} owed for that week. Pick another week, or split it in the driver's cash wallet.
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>
          Cancel
        </button>
        {canLog ? (
          <button
            type="button"
            className={bf.btnPrimary}
            disabled={busy || !driver || !week || tooMuch}
            onClick={() => void logAndLink()}
          >
            Log it and link
          </button>
        ) : null}
      </div>
    </HubDialog>
  );
}
