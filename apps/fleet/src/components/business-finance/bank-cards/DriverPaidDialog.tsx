/**
 * Bank & Cards — "A driver paid me" (F5). The bank line links to money already logged, or logs it now
 * over the weeks the driver owes, oldest first. One save: logged and linked together, or not at all.
 * What no open week can take is kept for the driver's next week.
 */
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2 } from 'lucide-react';
import {
  bankCardsService,
  type DriverChoice,
  type DriverTransferBody,
  type EarlierPayment,
  type StatementLine,
} from '../../../services/bankCardsService';
import { NoticeStop, amountDiffers, noticeSplit, withNoticeCheck } from '../../../services/driverNotices';
import { invalidateSettlementQueries } from '../../../hooks/useSettlementCommands';
import { usePermissions } from '../../../hooks/usePermissions';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { errText } from './bcParts';
import { BcStep, InfoPanel, LoadError, SelectBox, bc, btn, headingFont, inputCls, labelCls, rowBtn } from './bcLook';
import { GapChip, KeptRow, ReasonChips, acceptBank, cents, choiceKey, choiceLine, driverMoneyError, weekWords } from './driverMoney';

type Logged = Extract<DriverChoice, { kind: 'logged' }>;
type Told = Extract<DriverChoice, { kind: 'notice' }>;
/** Payments that add up, or one logged within 5 days, are this money. Further away it can be last week's. */
const isThisMoney = (l: Logged, day: string) =>
  l.movementIds.length > 1 || Math.abs(Date.parse(l.paidOn.slice(0, 10)) - Date.parse(day.slice(0, 10))) <= 5 * 864e5;
const byCash = (l: Logged) => l.reasons.includes('Logged as cash');
/** "2,000.00" typed or pasted → 2000; anything that isn't a whole-cent amount → null. */
const readAmount = (text: string): number | null => {
  const t = text.replace(/[,\s]/g, '').replace(/^J?\$/i, '');
  if (!t) return 0;
  return /^\d+(\.\d{0,2})?$/.test(t) ? Number(t) : null;
};

export function DriverPaidDialog({
  line,
  start,
  onClose,
  onDone,
}: {
  line: StatementLine;
  /** Opened from a suggestion with "Change weeks": that driver, split as suggested. */
  start?: { driverId: string; weeks: Array<{ week: string; amount: number }> };
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canLog = can('settlements.collect');
  const amount = Math.abs(line.amount);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const options = useQuery({
    queryKey: ['bank-cards', 'driver-options', line.id],
    queryFn: async () => (await bankCardsService.driverOptions(line.id)).data,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const data = options.data?.direction === 'in' ? options.data : null;
  const logged = data?.logged ?? [];
  const drivers = data?.drivers ?? [];
  const [driverId, setDriverId] = React.useState(start?.driverId ?? '');
  const [typed, setTyped] = React.useState<Record<string, string>>({});
  const driver = drivers.find((d) => d.id === driverId);
  // Another amount is only ever this money once the person says who paid.
  const told = (data?.notices ?? []).filter((n) => !n.gap || n.driverId === driverId);
  const unseen = (data?.unseen ?? []).filter((p) => p.driverId === driverId);
  const weeks = driver?.weeks ?? [];

  // Fill the weeks oldest first (or as the suggestion split them) when the driver or their weeks change.
  const filledFor = React.useRef('');
  React.useEffect(() => {
    if (!data) return;
    if (!driverId) {
      if (data.suggestedDriverId) setDriverId(data.suggestedDriverId);
      return;
    }
    const d = data.drivers.find((x) => x.id === driverId);
    const stamp = `${driverId}|${(d?.weeks || []).map((w) => `${w.week}:${w.owed}`).join(',')}`;
    if (filledFor.current === stamp) return;
    const asSuggested = !filledFor.current && start?.driverId === driverId ? new Map(start.weeks.map((w) => [w.week, w.amount])) : null;
    filledFor.current = stamp;
    let left = cents(amount);
    const next: Record<string, string> = {};
    for (const w of d?.weeks || []) {
      const take = asSuggested ? Math.min(cents(asSuggested.get(w.week) ?? 0), cents(w.owed)) : Math.min(left, cents(w.owed));
      left -= take;
      next[w.week] = take ? (take / 100).toFixed(2) : '';
    }
    setTyped(next);
  }, [data, driverId, amount, start]);

  const owedTotal = weeks.reduce((t, w) => t + cents(w.owed), 0);
  const parts = weeks.map((w) => {
    const value = readAmount(typed[w.week] ?? '');
    return { ...w, value: value == null ? null : cents(value), over: value != null && cents(value) > cents(w.owed) };
  });
  const kept = Math.max(0, cents(amount) - owedTotal);
  const used = parts.reduce((t, p) => t + (p.value ?? 0), 0);
  const left = cents(amount) - used - kept;
  const badWeek = parts.find((p) => p.value == null || p.over);
  const mine = logged.filter((l) => l.driverId === driverId);
  const alreadyLogged = mine.some((l) => !byCash(l) && isThisMoney(l, line.postedOn));
  const older = alreadyLogged ? undefined : mine.find((l) => !byCash(l));
  const why = !driver
    ? 'Pick the driver.'
    : badWeek
      ? badWeek.over
        ? `${weekWords(badWeek.week)} owes ${jd(badWeek.owed)}. Put that or less.`
        : 'Type each amount in dollars and cents.'
      : left > 0
        ? `${jd(left / 100)} is not on a week yet.`
        : left < 0
          ? `The weeks add up to ${jd(-left / 100)} too much.`
          : '';

  const save = async (body: DriverTransferBody, done: string) => {
    setBusy(true);
    setProblem('');
    try {
      const r =
        'weeks' in body
          ? await withNoticeCheck((otherMoney) => bankCardsService.driverTransfer(line.id, { ...body, otherMoney }), {
              amount,
              onThat: (n, otherMoney) => {
                const s = noticeSplit(n, amount);
                return bankCardsService.driverTransfer(line.id, { driverId: n.driverId, weeks: s.weeks, kept: s.kept, noticeId: n.id, otherMoney, acceptAmount: amountDiffers(n, amount) });
              },
              onEarlier: (p) => bankCardsService.driverTransfer(line.id, acceptBank(p, p.said)),
            })
          : await bankCardsService.driverTransfer(line.id, body);
      invalidateSettlementQueries(qc);
      onDone(r.updating ? `${done}. The week is still updating.` : done);
    } catch (e) {
      if (e instanceof NoticeStop) return;
      const message = driverMoneyError(e);
      setProblem(message);
      toast.error(message);
      // What they owe or what is logged may have moved: show it as it is now.
      void options.refetch();
    } finally {
      setBusy(false);
    }
  };

  const link = (l: Logged) =>
    save(l.paymentId ? { paymentId: l.paymentId } : { movementIds: l.movementIds }, `Linked to ${l.driverName}'s payment`);

  /** The same money, logged with another amount: it becomes what the bank shows. */
  const accept = (p: EarlierPayment) => save(acceptBank(p, p.said), `${p.driverName}'s payment is now ${jd(amount)}`);

  /** The driver told us about this money: log it, link it and answer them, in one save. */
  const answer = (n: Told) =>
    save(
      { driverId: n.driverId, noticeId: n.noticeId, kept: n.kept, ...(n.gap ? { acceptAmount: true } : {}), weeks: n.weeks.map((w) => ({ week: w.week, amount: w.amount, owed: w.owed ?? w.amount })) },
      `Received and linked: ${n.driverName}`,
    );

  const logAndLink = () => {
    if (!driver || why) return;
    void save(
      {
        driverId: driver.id,
        weeks: parts
          .filter((p) => (p.value ?? 0) > 0)
          .map((p) => ({ week: p.week, amount: (p.value ?? 0) / 100, owed: p.owed, rowVersion: p.rowVersion })),
        kept: kept / 100,
      },
      `Logged and linked: ${driver.name}`,
    );
  };

  const showForm = canLog && Boolean(data) && !alreadyLogged;

  return (
    <BcStep
      title="A driver paid me"
      subtitle={`+${jd(amount)} · ${dayLabel(line.postedOn)}`}
      titleId="bc-driver-paid"
      onClose={onClose}
      locked={busy}
      testId="bc-driver-paid-step"
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {showForm ? (
            <button type="button" className={btn.primary} disabled={busy || Boolean(why)} aria-describedby="bc-dp-left" onClick={logAndLink}>
              {busy ? 'Saving…' : 'Log it and link'}
            </button>
          ) : null}
        </>
      }
    >
      {problem ? (
        <div role="alert" className="mb-5">
          <InfoPanel tone="rose">{problem}</InfoPanel>
        </div>
      ) : null}
      {options.isLoading ? (
        <div role="status" aria-label="Loading driver payments…" className="space-y-3">
          <div className={cn(bc.skeleton, 'h-[52px] w-full')} />
          <div className={cn(bc.skeleton, 'h-20 w-full')} />
          <div className={cn(bc.skeleton, 'h-20 w-full')} />
        </div>
      ) : !data ? (
        <LoadError message={errText(options.error, "Couldn't load driver payments.")} onRetry={() => void options.refetch()} />
      ) : (
        <>
          {told.length ? (
            <section className="mb-6" data-testid="bc-dp-told">
              <h3 className={bc.section} style={headingFont}>Drivers say they sent this</h3>
              <ul className="mt-3 space-y-3">
                {told.map((n) => (
                  <li key={n.noticeId} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className={cn('text-[15px] font-semibold', bc.ink)}>{n.driverName}</p>
                      <p className={cn(bc.small, bc.muted)}>{choiceLine(n)}</p>
                      {n.gap ? <GapChip gap={n.gap} /> : null}
                      <ul className={cn(bc.small, bc.body)}>
                        {n.weeks.map((w) => (
                          <li key={w.week} className="tabular-nums">{weekWords(w.week)}: {jd(w.amount)}</li>
                        ))}
                      </ul>
                    </div>
                    {canLog ? (
                      <button type="button" className={cn(rowBtn.soft, 'w-full shrink-0 sm:w-auto')} disabled={busy} onClick={() => void answer(n)}>
                        This is that money
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {unseen.length ? (
            <section className="mb-6" data-testid="bc-dp-unseen">
              <h3 className={bc.section} style={headingFont}>Not in the bank yet</h3>
              <ul className="mt-3 space-y-3">
                {unseen.map((p) => (
                  <li key={choiceKey(p)} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className={cn('text-[15px] font-semibold', bc.ink)}>{p.driverName}</p>
                      <p className={cn(bc.small, bc.muted)}>{choiceLine(p)}</p>
                      <GapChip gap={p.gap} />
                    </div>
                    {canLog ? (
                      <button type="button" className={cn(rowBtn.soft, 'w-full shrink-0 sm:w-auto')} disabled={busy} onClick={() => void accept(p)}>
                        This is that money
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {logged.length ? (
            <section className="mb-6" data-testid="bc-dp-logged">
              <h3 className={bc.section} style={headingFont}>Already logged</h3>
              <ul className="mt-3 space-y-3">
                {logged.map((l) => (
                  <li key={choiceKey(l)} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className={cn('text-[15px] font-semibold', bc.ink)}>{l.driverName}</p>
                      <p className={cn(bc.small, bc.muted)}>{choiceLine(l)}</p>
                      {l.weeks.length > 1 ? (
                        <ul className={cn(bc.small, bc.body)}>
                          {l.weeks.map((w) => (
                            <li key={w.week} className="tabular-nums">{weekWords(w.week)}: {jd(w.amount)}</li>
                          ))}
                        </ul>
                      ) : null}
                      <ReasonChips reasons={l.reasons} />
                    </div>
                    {canLog ? (
                      <button type="button" className={cn(rowBtn.soft, 'w-full shrink-0 sm:w-auto')} disabled={busy} onClick={() => void link(l)}>
                        {l.movementIds.length > 1 ? 'Link these' : 'Link'}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!canLog ? (
            <p className={cn(bc.text, bc.body)}>Logging or linking a driver payment needs the right to collect from drivers.</p>
          ) : drivers.length === 0 ? (
            <p className={cn(bc.text, bc.body)}>There are no drivers in your company yet.</p>
          ) : (
            <section>
              {logged.length || told.length || unseen.length ? (
                <h3 className={cn(bc.section, 'mb-4')} style={headingFont}>Not logged yet? Log it now</h3>
              ) : null}
              <label htmlFor="bc-dp-driver" className={labelCls}>Driver</label>
              <SelectBox
                id="bc-dp-driver"
                value={driverId}
                disabled={busy}
                onChange={(e) => {
                  setDriverId(e.target.value);
                  setProblem('');
                }}
              >
                <option value="">Pick the driver</option>
                {drivers.map((d) => {
                  const owes = d.weeks.reduce((t, w) => t + w.owed, 0);
                  return (
                    <option key={d.id} value={d.id}>
                      {d.name} · {owes > 0 ? `owes ${jd(owes)}` : 'owes nothing'}
                    </option>
                  );
                })}
              </SelectBox>

              {driver && alreadyLogged ? (
                <InfoPanel className="mt-4" testId="bc-dp-already">
                  {driver.name}'s payment of this amount is already logged. Link it above, so it isn't counted twice.
                </InfoPanel>
              ) : driver ? (
                <>
                  {older ? (
                    <InfoPanel tone="amber" className="mt-4" testId="bc-dp-older">
                      {driver.name} also has {jd(amount)} logged on {dayLabel(older.paidOn)}. If it is this money, link it above. Log it here only if it is new money.
                    </InfoPanel>
                  ) : mine.length ? (
                    <InfoPanel tone="amber" className="mt-4">
                      Cash of the same amount is logged for {driver.name}. If it is this money, link it above. Log it here only if it is other money.
                    </InfoPanel>
                  ) : null}
                  {weeks.length ? (
                    <fieldset className="mt-5" disabled={busy}>
                      <legend className={labelCls}>Which weeks</legend>
                      <ul className="max-md:space-y-3 md:divide-y md:divide-[#eef0f6] md:border-y md:border-[#eef0f6] md:dark:divide-slate-800 md:dark:border-slate-800">
                        {parts.map((p) => (
                          <li
                            key={p.week}
                            className={cn(
                              'flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:py-3',
                              'max-md:rounded-[20px] max-md:border max-md:border-[#eef0f6] max-md:bg-white max-md:p-4 max-md:shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] max-md:dark:border-slate-800 max-md:dark:bg-slate-900',
                            )}
                          >
                            <label htmlFor={`bc-dp-w-${p.week}`} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 md:block">
                              <span className={cn('block text-[15px] font-semibold', bc.ink)}>{weekWords(p.week)}</span>
                              <span className={cn('block', bc.small, bc.muted)}>Owes {jd(p.owed)}</span>
                            </label>
                            <div className="relative md:w-[180px]">
                              <span aria-hidden className={cn('pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px]', bc.muted)}>J$</span>
                              <input
                                id={`bc-dp-w-${p.week}`}
                                inputMode="decimal"
                                autoComplete="off"
                                placeholder="0.00"
                                value={typed[p.week] ?? ''}
                                aria-invalid={p.value == null || p.over}
                                onChange={(e) => setTyped((t) => ({ ...t, [p.week]: e.target.value }))}
                                onBlur={() => {
                                  if (p.value != null) setTyped((t) => ({ ...t, [p.week]: p.value ? (p.value / 100).toFixed(2) : '' }));
                                }}
                                className={cn(inputCls, '!pl-11 tabular-nums md:text-right', (p.value == null || p.over) && '!border-[#e11d48]')}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </fieldset>
                  ) : (
                    <p className={cn('mt-4', bc.text, bc.body)}>{driver.name} owes nothing on an open week, so all of it is kept.</p>
                  )}
                  {kept > 0 ? <KeptRow amount={kept / 100} className="mt-4" /> : null}
                </>
              ) : null}

              {showForm ? (
                <div id="bc-dp-left" className="mt-4" aria-live="polite">
                  {driver ? (
                    <p className={cn('flex items-center justify-between', bc.text, bc.body)}>
                      <span>Left over</span>
                      <strong className={cn('inline-flex items-center gap-2 text-[16px] tabular-nums', left === 0 && !badWeek ? bc.good : bc.bad)}>
                        {jd(left / 100)}
                        {left === 0 && !badWeek ? <CheckCircle2 className="h-5 w-5" aria-hidden /> : null}
                      </strong>
                    </p>
                  ) : null}
                  {why ? <p className={cn('mt-1', bc.small, driver ? bc.bad : bc.muted)}>{why}</p> : null}
                </div>
              ) : null}
            </section>
          )}
        </>
      )}
    </BcStep>
  );
}
