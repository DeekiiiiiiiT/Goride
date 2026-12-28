/**
 * Bank & Cards — "I paid a driver" (F6). Lists payouts already logged near this day, and money kept for a
 * driver that this line may hand back. It never makes a payout: paying has its own limits and approval.
 */
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { bankCardsService, type DriverPayoutOption, type SentBackOption, type StatementLine } from '../../../services/bankCardsService';
import { invalidateSettlementQueries } from '../../../hooks/useSettlementCommands';
import { usePermissions } from '../../../hooks/usePermissions';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { errText } from './bcParts';
import { BcChip, BcStep, InfoPanel, LoadError, bc, btn, headingFont, rowBtn } from './bcLook';
import { DifferenceFields, ReasonChips, driverMoneyError, weekWords } from './driverMoney';

export function DriverPayoutDialog({
  line,
  onClose,
  onDone,
  onOpenSettlements,
}: {
  line: StatementLine;
  onClose: () => void;
  onDone: (message: string) => void;
  onOpenSettlements: () => void;
}) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canPay = can('settlements.pay');
  const canTakeBack = can('settlements.reverse');
  const amount = Math.abs(line.amount);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  /** A payout of another amount: say why before linking. */
  const [asking, setAsking] = React.useState<DriverPayoutOption | null>(null);
  /** A driver's payment the bank sent back: say what happens before it does. */
  const [bounced, setBounced] = React.useState<SentBackOption | null>(null);
  const [label, setLabel] = React.useState('');
  const [note, setNote] = React.useState('');
  const options = useQuery({
    queryKey: ['bank-cards', 'driver-options', line.id],
    queryFn: async () => (await bankCardsService.driverOptions(line.id)).data,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const data = options.data?.direction === 'out' ? options.data : null;
  const payouts = data?.payouts ?? [];
  const kept = data?.kept ?? [];
  const sentBack = data?.sentBack ?? [];

  const save = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setProblem('');
    try {
      await what();
      invalidateSettlementQueries(qc);
      onDone(done);
    } catch (e) {
      const message = driverMoneyError(e);
      setProblem(message);
      toast.error(message);
      setAsking(null);
      setBounced(null);
      void options.refetch();
    } finally {
      setBusy(false);
    }
  };

  const doneWords = (p: DriverPayoutOption) => `Linked to ${p.driverName}'s payout${p.waiting ? ' and marked cleared' : ''}`;
  const link = (p: DriverPayoutOption) => {
    if (p.gap !== 0) {
      setLabel('');
      setNote('');
      setAsking(p);
      return;
    }
    void save(() => bankCardsService.driverPayout(line.id, p.movementId), doneWords(p));
  };
  const ready = Boolean(label) && note.trim().length >= 3;

  return (
    <BcStep
      title="I paid a driver"
      subtitle={`−${jd(amount)} · ${dayLabel(line.postedOn)}`}
      titleId="bc-driver-payout"
      onClose={onClose}
      locked={busy}
      testId="bc-driver-payout-step"
      footer={
        bounced ? (
          <>
            <button type="button" className={btn.secondary} disabled={busy} onClick={() => setBounced(null)}>
              Back
            </button>
            <button
              type="button"
              className={btn.danger}
              disabled={busy}
              onClick={() => void save(() => bankCardsService.driverSentBack(line.id, bounced), `Taken back. ${bounced.driverName} was told`)}
            >
              {busy ? 'Saving…' : 'Take it back'}
            </button>
          </>
        ) : asking ? (
          <>
            <button type="button" className={btn.secondary} disabled={busy} onClick={() => setAsking(null)}>
              Back
            </button>
            <button
              type="button"
              className={btn.primary}
              disabled={busy || !ready}
              onClick={() =>
                void save(
                  () => bankCardsService.driverPayout(line.id, asking.movementId, { differenceLabel: label, differenceNote: note.trim() }),
                  doneWords(asking),
                )
              }
            >
              {busy ? 'Saving…' : 'Link with this reason'}
            </button>
          </>
        ) : (
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
        )
      }
    >
      {problem ? (
        <div role="alert" className="mb-5">
          <InfoPanel tone="rose">{problem}</InfoPanel>
        </div>
      ) : null}
      {options.isLoading ? (
        <div role="status" aria-label="Loading payouts…" className="space-y-3">
          <div className={cn(bc.skeleton, 'h-24 w-full')} />
          <div className={cn(bc.skeleton, 'h-24 w-full')} />
        </div>
      ) : !data ? (
        <LoadError message={errText(options.error, "Couldn't load payouts.")} onRetry={() => void options.refetch()} />
      ) : bounced ? (
        <div className="space-y-2" data-testid="bc-sent-back-check">
          <p className={cn(bc.section)} style={headingFont}>{bounced.driverName} owes {jd(amount)} again</p>
          <p className={cn(bc.text, bc.body)}>
            Their payment of {dayLabel(bounced.paidOn)} came back. {bounced.driverName} is told the bank sent it back.
          </p>
        </div>
      ) : asking ? (
        <div className="space-y-4">
          <p className={cn(bc.text, bc.body)}>
            {asking.driverName}'s payout is {jd(asking.amount)}. The bank says {jd(amount)}.
          </p>
          <DifferenceFields difference={asking.gap} label={label} note={note} onLabel={setLabel} onNote={setNote} />
        </div>
      ) : !payouts.length && !kept.length && !sentBack.length ? (
        <div className="flex flex-col items-start gap-4" data-testid="bc-payout-none">
          <p className={cn(bc.text, bc.body)}>
            No payout is logged near {dayLabel(line.postedOn)}. Log it from the week first, then come back.
          </p>
          <button type="button" className={cn(btn.secondary, 'w-full sm:w-auto')} onClick={onOpenSettlements}>
            Open Driver Settlements
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {!canPay ? <p className={cn(bc.text, bc.body)}>Linking a payout needs the right to pay drivers.</p> : null}
          {payouts.length ? (
            <section>
              <h3 className={bc.section} style={headingFont}>Payouts you logged</h3>
              <ul className="mt-3 space-y-3">
                {payouts.map((p) => (
                  <li key={p.movementId} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')} data-testid="bc-payout-row">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('text-[15px] font-semibold', bc.ink)}>{p.driverName}</span>
                        <BcChip tone={p.waiting ? 'amber' : 'emerald'}>{p.waiting ? 'Waiting for the bank' : 'Already cleared'}</BcChip>
                      </div>
                      <p className={cn(bc.small, bc.muted)}>
                        {jd(p.amount)} · {weekWords(p.week)} · logged {dayLabel(p.paidOn)}
                        {p.reference ? ` · ${p.reference}` : ''}
                      </p>
                      {p.gap !== 0 ? (
                        <p className={cn(bc.small, 'font-semibold', bc.warn)}>
                          The bank shows {jd(Math.abs(p.gap))} {p.gap < 0 ? 'less' : 'more'}
                        </p>
                      ) : null}
                      <ReasonChips reasons={p.reasons} />
                    </div>
                    {canPay ? (
                      <button type="button" className={cn(rowBtn.soft, 'w-full shrink-0 sm:w-auto')} disabled={busy} onClick={() => link(p)}>
                        {p.waiting ? 'Link and mark cleared' : 'Link'}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {sentBack.length ? (
            <section data-testid="bc-sent-back">
              <h3 className={bc.section} style={headingFont}>Did the bank send one back?</h3>
              <ul className="mt-3 space-y-3">
                {sentBack.map((b) => (
                  <li key={b.paymentId || b.movementIds.join()} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-[15px] font-semibold', bc.ink)}>{b.driverName}</p>
                      <p className={cn(bc.small, bc.muted)}>Paid you {jd(amount)} on {dayLabel(b.paidOn)}</p>
                    </div>
                    {canTakeBack ? (
                      <button type="button" className={cn(rowBtn.secondary, 'w-full shrink-0 sm:w-auto')} disabled={busy} onClick={() => setBounced(b)}>
                        The bank sent this back
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {kept.length ? (
            <section data-testid="bc-kept-back">
              <h3 className={bc.section} style={headingFont}>Money you kept for a driver</h3>
              <ul className="mt-3 space-y-3">
                {kept.map((k) => (
                  <li key={k.paymentId} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-[15px] font-semibold', bc.ink)}>{k.driverName}</p>
                      <p className={cn(bc.small, bc.muted)}>
                        {jd(k.kept)} kept since {dayLabel(k.paidOn)}
                      </p>
                    </div>
                    {canPay ? (
                      <button
                        type="button"
                        className={cn(rowBtn.secondary, 'w-full shrink-0 sm:w-auto')}
                        disabled={busy}
                        onClick={() =>
                          void save(() => bankCardsService.driverReturn(line.id, k.paymentId, k.kept), `Saved: ${jd(amount)} given back to ${k.driverName}`)
                        }
                      >
                        Given back
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </BcStep>
  );
}
