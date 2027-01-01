/**
 * Bank & Cards — payment panel (Stitch phone screens 43–51) and the Not business /
 * transfer pop-ups. docs/bank-and-cards-plan.md §6, §10.
 * Desktop: right-hand panel. Phone: full-screen step with Close at the top left and the
 * decision buttons stuck to the bottom; small pop-ups are bottom sheets.
 */
import React from 'react';
import { toast } from 'sonner';
import { Check, CheckCircle2, Sparkles } from 'lucide-react';
import {
  BankCardsError,
  bankCardsService,
  type DriverAlsoFits,
  type DriverChoice,
  type MoneyAccount,
  type StatementLine,
} from '../../../services/bankCardsService';
import { usePermissions } from '../../../hooks/usePermissions';
import { useExpenseHubCategories } from '../../../hooks/useExpenseHub';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { evenSplit, newExpenseCategories } from '../simple/hub/hubUi';
import { useHubCars } from '../simple/hub/hubData';
import { VendorNameInput } from '../simple/hub/NewExpenseWizard';
import { jd } from '../bfLook';
import { useLine } from './bankCardsData';
import { LinePill, SidePanel, SignedMoney, Tick, accountLong, errText } from './bcParts';
import { BcSheet, InfoPanel, LoadError, SelectBox, bc, btn, choiceCls, headingFont, helpCls, inputCls, labelCls, rowBtn } from './bcLook';
import { Initials } from '../../finance/ledgerPhone';
import { useQueryClient } from '@tanstack/react-query';
import { NoticeStop, amountDiffers, noticeSplit, withNoticeCheck } from '../../../services/driverNotices';
import { driverNoticesKey } from '../../fleet-financials/settlements/DriverNotices';
import { invalidateSettlementQueries } from '../../../hooks/useSettlementCommands';
import { jamaicaDay } from '../../toll-tags/tagDetail/tagActivityModel';
import { DriverPaidDialog } from './DriverPaidDialog';
import { DriverPayoutDialog } from './DriverPayoutDialog';
import { RentalMoneyDialog } from './RentalMoneyDialog';
import { useServiceLineScope } from '../../../contexts/ServiceLineScopeContext';
import {
  DifferenceFields,
  DriverChoiceCard,
  GapChip,
  KeptRow,
  ReasonChips,
  acceptBank,
  choiceGap,
  choiceKey,
  choiceLine,
  choiceRight,
  driverMoneyError,
  weekWords,
} from './driverMoney';

export type LinePanelNav = {
  openBill: (docId: string) => void;
  openWeek: (weekYmd: string) => void;
  /** Week Reconciliation, at the step that settles with drivers. */
  openDriverWeek: (weekYmd: string) => void;
  goTo: (page: string) => void;
};

/** The decision buttons: stuck to the bottom of the screen on a phone, inline on desktop. */
function Actions({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3',
        'max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-[#eef0f6] max-md:bg-white max-md:px-5 max-md:pt-4 max-md:pb-[max(16px,var(--safe-b))] max-md:dark:border-slate-800 max-md:dark:bg-slate-900',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function LinePanel({
  lineId,
  accounts,
  canEdit,
  onClose,
  onChanged,
  nav,
}: {
  lineId: string;
  accounts: MoneyAccount[];
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
  nav: LinePanelNav;
}) {
  const q = useLine(lineId);
  const line = q.data;
  const account = accounts.find((a) => a.id === line?.accountId);
  const [busy, setBusy] = React.useState(false);
  const [ask, setAsk] = React.useState<null | 'ignore' | 'transfer' | 'driver' | 'payout' | 'rental'>(null);
  const qc = useQueryClient();
  /** Where "A driver paid me" starts when it opens from a suggestion. */
  const [driverStart, setDriverStart] = React.useState<{ driverId: string; weeks: Array<{ week: string; amount: number }> } | undefined>();
  /** The suggestion was driver money, but the person says it is an expense (a saved rule also fits). */
  const [asExpense, setAsExpense] = React.useState(false);
  /** The amounts differ: ask why before linking (RECON-06). */
  const [diffAsk, setDiffAsk] = React.useState<null | { linkType: string; linkId: string; difference: number }>(null);
  const linkWithCheck = async (linkType: string, linkId: string, diff?: { differenceLabel: string; differenceNote: string }) => {
    if (!line) return;
    setBusy(true);
    try {
      await bankCardsService.link(line.id, linkType, linkId, diff);
      toast.success('Linked');
      setDiffAsk(null);
      onChanged();
      onClose();
    } catch (e) {
      if (e instanceof BankCardsError && e.payload?.code === 'DIFFERENCE_REASON_REQUIRED') {
        setDiffAsk({ linkType, linkId, difference: Number(e.payload.difference) || 0 });
      } else {
        toast.error(errText(e, 'That did not work. Try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const run = async (what: () => Promise<unknown>, ok: string, close = true) => {
    setBusy(true);
    try {
      await what();
      if (ok) toast.success(ok);
      onChanged();
      if (close) onClose();
      else void q.refetch();
    } catch (e) {
      if (e instanceof NoticeStop) return;
      toast.error(driverMoneyError(e));
      // It may have been settled or changed by someone else: show it as it is now.
      if (close) void q.refetch();
    } finally {
      setBusy(false);
    }
  };

  const acceptDriver = (choice: DriverChoice) => {
    if (!line) return;
    const id = line.id;
    void run(async () => {
      if (choice.kind === 'payout') {
        await bankCardsService.driverPayout(id, choice.movementId);
      } else if (choice.kind === 'differs') {
        const r = await bankCardsService.driverTransfer(id, acceptBank(choice, choice.said));
        void qc.invalidateQueries({ queryKey: driverNoticesKey });
        if (r.updating) toast.message('Saved. The week is still updating.');
      } else if (choice.kind === 'logged') {
        await bankCardsService.driverTransfer(id, choice.paymentId ? { paymentId: choice.paymentId } : { movementIds: choice.movementIds });
      } else {
        const weeks = choice.weeks.map((w) => ({ week: w.week, amount: w.amount, owed: w.owed ?? w.amount }));
        const told = choice.kind === 'notice' ? { noticeId: choice.noticeId, acceptAmount: Boolean(choice.gap) } : {};
        const r = await withNoticeCheck((otherMoney) => bankCardsService.driverTransfer(id, { driverId: choice.driverId, weeks, kept: choice.kept, ...told, otherMoney }), {
          amount: line.amount,
          onThat: (n, otherMoney) => {
            const s = noticeSplit(n, line.amount);
            return bankCardsService.driverTransfer(id, { driverId: choice.driverId, weeks: s.weeks, kept: s.kept, noticeId: n.id, otherMoney, acceptAmount: amountDiffers(n, line.amount) });
          },
          onEarlier: (p) => bankCardsService.driverTransfer(id, acceptBank(p, p.said)),
        });
        void qc.invalidateQueries({ queryKey: driverNoticesKey });
        if (r.updating) toast.message('Saved. The week is still updating.');
      }
      invalidateSettlementQueries(qc);
    }, choice.kind === 'payout' ? (choice.waiting ? 'Linked and marked cleared' : 'Linked') : choice.kind === 'logged' ? 'Linked' : choice.kind === 'differs' ? `${choice.driverName}'s payment is now ${jd(line.amount)}` : 'Logged and linked');
  };
  const openDriver = (choice?: DriverChoice) => {
    setDriverStart(choice?.kind === 'log' || choice?.kind === 'notice' ? { driverId: choice.driverId, weeks: choice.weeks } : undefined);
    setAsk('driver');
  };

  const closeBtn = (
    <div className="flex md:justify-end">
      <button type="button" className={cn(btn.secondary, '!h-11 !px-4')} onClick={onClose} disabled={busy}>
        Close
      </button>
    </div>
  );

  return (
    // While a pop-up is open on top, Escape and outside taps belong to that pop-up.
    <SidePanel labelledBy="bc-line-title" onClose={onClose} busy={busy || ask != null}>
      {q.isLoading ? (
        <div className="space-y-4 p-5 md:p-8" role="status" aria-label="Loading this payment…">
          <div className={cn(bc.skeleton, 'h-11 w-24')} />
          <div className={cn(bc.skeleton, 'h-7 w-48')} />
          <div className={cn(bc.skeleton, 'h-9 w-56')} />
          <div className={cn(bc.skeleton, 'mt-8 h-40 w-full')} />
        </div>
      ) : q.isError || !line ? (
        <div className="p-5 pt-[max(20px,var(--safe-t))] md:p-8">
          {closeBtn}
          <span id="bc-line-title" className="sr-only">Payment</span>
          <LoadError message={errText(q.error, "Couldn't load this payment.")} onRetry={() => void q.refetch()} />
        </div>
      ) : (
        <>
          <header className={cn('border-b px-5 pb-5 pt-[max(16px,var(--safe-t))] md:px-8 md:pb-6 md:pt-6', bc.line)}>
            {closeBtn}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 id="bc-line-title" className={cn('text-[20px] font-bold leading-7 md:text-[22px] md:leading-[30px]', bc.ink)} style={headingFont}>
                {line.displayText}
              </h2>
              <LinePill status={line.status} />
            </div>
            <p className="mt-2 text-[24px] leading-8 md:text-[28px] md:leading-9" style={headingFont}>
              <SignedMoney amount={line.amount} />
            </p>
            <p className={cn('mt-1', bc.text, bc.muted)}>
              {dayLabel(line.postedOn)} · {accountLong(account)}
            </p>
            {line.description !== line.displayText ? (
              <p className={cn('mt-2', bc.small, bc.muted)}>On the statement: {line.description}</p>
            ) : null}
            {line.reviewNote && (line.status === 'to_review' || line.status === 'suggested') ? (
              <InfoPanel tone="amber" className="mt-3" testId="bank-line-review-note">
                Back to review: {line.reviewNote}
              </InfoPanel>
            ) : null}
            {line.differenceLabel && line.differenceAmount && !line.driver?.gap ? (
              <p className={cn('mt-2', bc.small, bc.muted)} data-testid="bank-line-difference">
                {jd(Math.abs(line.differenceAmount))} different from the record ·{' '}
                {line.differenceLabel === 'timing' ? 'Timing' : line.differenceLabel === 'correction' ? 'Correction' : 'Look into it'}
                {line.differenceNote ? ` · ${line.differenceNote}` : ''}
              </p>
            ) : null}
          </header>

          <div className="flex flex-1 flex-col px-5 pt-6 md:px-8 md:pb-6">
            {diffAsk ? (
              // The amounts differ (screen 49): answer why, then it links. Cancel goes back to the payment.
              <DifferenceForm
                difference={diffAsk.difference}
                busy={busy}
                onCancel={() => setDiffAsk(null)}
                onSave={(label, note) => void linkWithCheck(diffAsk.linkType, diffAsk.linkId, { differenceLabel: label, differenceNote: note })}
              />
            ) : line.status === 'suggested' && line.suggestion?.type === 'link' ? (
              <SuggestedLink
                line={line}
                busy={busy}
                canEdit={canEdit}
                onLink={(linkId) => {
                  const sg = line.suggestion;
                  if (sg?.type === 'link') void linkWithCheck(sg.linkType, linkId ?? sg.linkId);
                }}
                onNotThis={() => run(() => bankCardsService.restore(line.id), 'Moved to To review', false)}
              />
            ) : line.status === 'suggested' && line.suggestion?.type === 'driver' && !asExpense ? (
              <SuggestedDriver
                suggestion={line.suggestion}
                amount={line.amount}
                busy={busy}
                canEdit={canEdit}
                onAccept={acceptDriver}
                onChangeWeeks={openDriver}
                onAlso={(a) => {
                  if (a.type === 'link') void linkWithCheck(a.linkType, a.linkId);
                  else if (a.action === 'record') setAsExpense(true);
                  else setAsk(a.action === 'transfer' ? 'transfer' : 'ignore');
                }}
                onNotThis={() => run(() => bankCardsService.restore(line.id), 'Moved to To review', false)}
              />
            ) : line.status === 'to_review' || line.status === 'suggested' ? (
              <RecordForm
                line={line}
                fromBank={account?.kind === 'bank'}
                onDriverPayout={() => setAsk('payout')}
                onRental={() => setAsk('rental')}
                accounts={accounts}
                busy={busy}
                canEdit={canEdit}
                onRecord={(body) =>
                  run(async () => {
                    const r = await bankCardsService.record(line.id, body);
                    toast.success(r.billStatus === 'paid' ? 'Saved as a paid expense' : 'Expense sent for approval');
                    if (r.alsoSuggested > 0) toast.message(`${r.alsoSuggested} more payments now suggested the same way`);
                  }, '')
                }
                onTransfer={() => setAsk('transfer')}
                onIgnore={() => setAsk('ignore')}
                onIncome={() => run(() => bankCardsService.income(line.id), 'Marked as business income')}
                onDriverPaid={() => openDriver()}
                onCashLodged={() => run(() => bankCardsService.cashLodged(line.id), 'Saved as cash you lodged')}
                onGasTopup={() =>
                  run(async () => {
                    const r = await bankCardsService.gasTopup(line.id);
                    toast.success(r.created ? 'Saved as a gas card top-up' : 'Linked to your gas card top-up');
                  }, '')
                }
              />
            ) : (
              <Settled line={line} busy={busy} canEdit={canEdit} nav={nav} onRestore={() =>
                  run(
                    async () => {
                      await bankCardsService.restore(line.id);
                      if (line.driver) invalidateSettlementQueries(qc);
                    },
                    'Moved back to To review',
                    false,
                  )
                } />
            )}
          </div>
        </>
      )}

      {ask === 'ignore' && line ? (
        <NotBusinessDialog
          line={line}
          onClose={() => setAsk(null)}
          onSave={(remember) =>
            run(async () => {
              const r = await bankCardsService.ignore(line.id, remember);
              if (r.alsoChanged > 0) toast.message(`${r.alsoChanged} more payments like it removed`);
            }, 'Payment removed')
          }
          busy={busy}
        />
      ) : null}
      {ask === 'driver' && line ? (
        <DriverPaidDialog
          line={line}
          start={driverStart}
          onClose={() => setAsk(null)}
          onDone={(message) => {
            setAsk(null);
            toast.success(message);
            onChanged();
            onClose();
          }}
        />
      ) : null}
      {ask === 'payout' && line ? (
        <DriverPayoutDialog
          line={line}
          onClose={() => setAsk(null)}
          onOpenSettlements={() => nav.goTo('driver-settlements')}
          onDone={(message) => {
            setAsk(null);
            toast.success(message);
            onChanged();
            onClose();
          }}
        />
      ) : null}
      {ask === 'rental' && line ? (
        <RentalMoneyDialog
          line={line}
          onClose={() => setAsk(null)}
          onDone={(message) => {
            setAsk(null);
            toast.success(message);
            onChanged();
            onClose();
          }}
        />
      ) : null}
      {ask === 'transfer' && line ? (
        <TransferDialog
          line={line}
          accounts={accounts}
          busy={busy}
          onClose={() => setAsk(null)}
          onSave={(otherId, remember) =>
            run(async () => {
              const r = await bankCardsService.transfer(line.id, remember, otherId);
              if (r.alsoChanged > 0) toast.message(`${r.alsoChanged} more payments marked as transfers`);
            }, 'Marked as a transfer')
          }
        />
      ) : null}
    </SidePanel>
  );
}

/* ───────────────────────────── record (screens 44, 45, 46, 47) ───────────────────────────── */

type RecordBody = Parameters<typeof bankCardsService.record>[1];

const VIEW_ONLY = 'You can look at this payment. Someone with edit rights decides what it is.';

function RecordForm({
  line,
  fromBank,
  onDriverPayout,
  onRental,
  accounts,
  busy,
  canEdit,
  onRecord,
  onTransfer,
  onIgnore,
  onIncome,
  onDriverPaid,
  onCashLodged,
  onGasTopup,
}: {
  line: StatementLine;
  /** Drivers are paid from a bank account, never a card. */
  fromBank: boolean;
  onDriverPayout: () => void;
  onRental: () => void;
  accounts: MoneyAccount[];
  busy: boolean;
  canEdit: boolean;
  onRecord: (body: RecordBody) => void;
  onTransfer: () => void;
  onIgnore: () => void;
  onIncome: () => void;
  onDriverPaid: () => void;
  onCashLodged: () => void;
  onGasTopup: () => void;
}) {
  const { can } = usePermissions();
  const { rentalVisible, rideshareVisible, rushVisible } = useServiceLineScope();
  const showRental = rentalVisible && can('rentals.money'), hasDrivers = rideshareVisible || rushVisible;
  const canRecord = canEdit && can('expenses.create');
  const categoriesQuery = useExpenseHubCategories();
  const carsQuery = useHubCars();
  const categories = newExpenseCategories(categoriesQuery.data?.items || []);
  const s = line.suggestion?.type === 'record' ? line.suggestion : null;

  const [category, setCategory] = React.useState(s?.category || '');
  const [vendor, setVendor] = React.useState(s?.vendorName || '');
  const [description, setDescription] = React.useState(line.displayText);
  const [cars, setCars] = React.useState<string[]>(s?.vehicleIds || []);
  const [note, setNote] = React.useState('');
  const [remember, setRemember] = React.useState(false);
  const [problem, setProblem] = React.useState<null | 'category' | 'description'>(null);
  // A JAA transfer is a gas card top-up, not an expense: the expense form stays hidden unless asked for.
  const [showExpense, setShowExpense] = React.useState(!line.looksLikeGasTopup);

  React.useEffect(() => {
    if (!category && categories.length) setCategory(categories[0].value);
  }, [categories, category]);

  const moneyIn = line.amount > 0;
  const amount = Math.abs(line.amount);
  const split = evenSplit(amount, cars);
  const each = cars.length > 1 ? split[cars[0]] : null;
  const catLabel = categories.find((c) => c.value === category)?.label || category;
  const otherAccounts = accounts.filter((a) => a.id !== line.accountId && a.isActive);

  if (moneyIn) {
    return (
      <div className="flex flex-1 flex-col gap-5">
        <InfoPanel>{hasDrivers ? 'Money came in that Roam could not match to an Uber, InDrive or Roam week. Tell Roam what it is.' : 'Money came in. Tell Roam what it is.'}</InfoPanel>
        {canEdit ? (
          <div className="flex flex-col gap-3 pb-6">
            {showRental ? (
              <button type="button" className={btn.secondary} disabled={busy} onClick={onRental}>
                Rental money
              </button>
            ) : null}
            {hasDrivers ? (
              <button type="button" className={btn.secondary} disabled={busy} onClick={onDriverPaid}>
                A driver paid me
              </button>
            ) : null}
            <button type="button" className={btn.secondary} disabled={busy} onClick={onCashLodged}>
              Cash I lodged
            </button>
            <p className={cn(helpCls, '-mt-1')}>
              Cash you lodged was already counted when you logged it from the driver, so it is not counted again.
            </p>
            <button type="button" className={btn.secondary} disabled={busy} onClick={onIncome}>
              It's other business income
            </button>
            {otherAccounts.length ? (
              <button type="button" className={btn.secondary} disabled={busy} onClick={onTransfer}>
                It's a transfer
              </button>
            ) : null}
            <button type="button" className={btn.secondary} disabled={busy} onClick={onIgnore}>
              Not business
            </button>
          </div>
        ) : (
          <p className={cn(bc.text, bc.body)}>{VIEW_ONLY}</p>
        )}
      </div>
    );
  }

  const submit = () => {
    if (!category) {
      setProblem('category');
      document.getElementById('bc-rec-cat')?.focus();
      return toast.error('Pick what it was for.');
    }
    if (description.trim().length < 2) {
      setProblem('description');
      document.getElementById('bc-rec-what')?.focus();
      return toast.error('Say what you bought.');
    }
    setProblem(null);
    onRecord({
      category,
      vendorId: null,
      vendorName: vendor.trim() || null,
      description: description.trim(),
      vehicleIds: cars,
      note: note.trim() || undefined,
      remember,
    });
  };

  if (!showExpense) {
    return (
      <div className="flex flex-1 flex-col gap-5">
        <InfoPanel>
          This is money for your gas card (JAA). It isn't an expense: the fills on the gas card are the spending, so recording it here
          would count your fuel twice.
        </InfoPanel>
        <div className="flex-1" />
        {canEdit ? (
          <Actions>
            <button type="button" className={btn.primary} disabled={busy} onClick={onGasTopup}>
              {busy ? 'Saving…' : "It's a gas card top-up"}
            </button>
            <p className={helpCls}>
              Links it to the top-up already saved for this amount. If there isn't one, Roam saves it on your gas card balance.
            </p>
            <button type="button" className={btn.secondary} disabled={busy} onClick={() => setShowExpense(true)}>
              It's something else
            </button>
          </Actions>
        ) : (
          <p className={cn(bc.text, bc.body)}>{VIEW_ONLY}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      {s ? (
        <InfoPanel icon={<Sparkles className="h-[18px] w-[18px]" />}>
          {s.source === 'rule' ? 'Filled in from a rule you saved. Check it, then record it.' : 'This looks like a bank fee. Check it, then record it.'}
        </InfoPanel>
      ) : (
        <InfoPanel tone="rose">Roam couldn't find this payment in your books. Record it as a paid expense, or tell Roam what it is.</InfoPanel>
      )}
      {canEdit && showRental ? (
        <button type="button" className={cn(btn.secondary, 'w-full')} disabled={busy} onClick={onRental}>
          Money given back to a renter
        </button>
      ) : null}
      {canEdit && fromBank && hasDrivers ? (
        <button type="button" className={cn(btn.secondary, 'w-full')} disabled={busy} onClick={onDriverPayout}>
          I paid a driver
        </button>
      ) : null}

      {!canRecord ? (
        <p className={cn(bc.text, bc.body)}>
          {canEdit ? 'You can mark this payment, but recording expenses needs the "create expenses" right.' : VIEW_ONLY}
        </p>
      ) : (
        <section className="space-y-5" aria-labelledby="bc-rec-head">
          <h3 id="bc-rec-head" className={cn(bc.section, 'text-[20px]')} style={headingFont}>
            Record as an expense
          </h3>
          <div>
            <label htmlFor="bc-rec-cat" className={labelCls}>What was it for</label>
            <SelectBox
              id="bc-rec-cat"
              value={category}
              aria-invalid={problem === 'category'}
              onChange={(e) => {
                setCategory(e.target.value);
                setProblem(null);
              }}
            >
              {categoriesQuery.isLoading ? <option value="">Loading…</option> : null}
              {s && s.category && !categories.some((c) => c.value === s.category) ? <option value={s.category}>{s.category}</option> : null}
              {categories.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </SelectBox>
            {problem === 'category' ? <p className={cn(bc.small, bc.bad, 'mt-1.5')}>Pick what it was for.</p> : null}
            <p className={helpCls}>Fuel and tolls are added on the Fuel and Toll pages.</p>
          </div>
          <div>
            <label htmlFor="hub-exp-vendor" className={labelCls}>Vendor (optional)</label>
            <VendorNameInput value={vendor} onChange={setVendor} />
          </div>
          <div>
            <label htmlFor="bc-rec-what" className={labelCls}>What did you buy</label>
            <input
              id="bc-rec-what"
              value={description}
              aria-invalid={problem === 'description'}
              onChange={(e) => {
                setDescription(e.target.value);
                setProblem(null);
              }}
              className={inputCls}
              maxLength={200}
            />
            {problem === 'description' ? <p className={cn(bc.small, bc.bad, 'mt-1.5')}>Say what you bought.</p> : null}
          </div>
          <div>
            <p className={labelCls}>Which cars</p>
            <div className="flex flex-wrap gap-2">
              {carsQuery.isLoading ? <span className={cn(bc.small, bc.muted)}>Loading cars…</span> : null}
              {(carsQuery.data || []).map((car) => {
                const on = cars.includes(car.id);
                return (
                  <button
                    key={car.id}
                    type="button"
                    aria-pressed={on}
                    title={car.name}
                    aria-label={`${car.plate} ${car.name}`}
                    onClick={() => setCars((prev) => (on ? prev.filter((x) => x !== car.id) : [...prev, car.id]))}
                    className={choiceCls(on, 'tabular-nums')}
                  >
                    {on ? <Check className="h-4 w-4" aria-hidden /> : null}
                    {car.plate}
                  </button>
                );
              })}
              <button type="button" aria-pressed={cars.length === 0} onClick={() => setCars([])} className={choiceCls(cars.length === 0)}>
                Not for a car
              </button>
            </div>
            {each != null ? <p className={helpCls}>Split evenly · {jd(each)} each</p> : null}
          </div>
          <div>
            <label htmlFor="bc-rec-note" className={labelCls}>Note (optional)</label>
            <textarea
              id="bc-rec-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="Add a note"
              className={cn(inputCls, '!h-auto min-h-[88px] py-3')}
            />
          </div>
          <Tick id="bc-rec-remember" checked={remember} onChange={setRemember}>
            Remember this: payments that say "{(line.ruleWords || line.displayText).slice(0, 60)}" go to{' '}
            <strong>{[catLabel, vendor.trim()].filter(Boolean).join(' · ')}</strong>
          </Tick>
          <p className={cn(bc.small, bc.muted)}>This saves a paid bill in Expense Hub, with this statement line as the receipt.</p>
        </section>
      )}

      <div className="flex-1" />
      {canEdit ? (
        <Actions className="md:flex-row md:border-t md:pt-5 md:dark:border-slate-800">
          {canRecord ? (
            <button type="button" className={cn(btn.primary, 'md:flex-1')} disabled={busy} onClick={submit}>
              {busy ? 'Saving…' : 'Record expense'}
            </button>
          ) : null}
          <div className={cn('grid gap-3 md:flex', otherAccounts.length ? 'grid-cols-2' : 'grid-cols-1')}>
            {otherAccounts.length ? (
              <button type="button" className={btn.secondary} disabled={busy} onClick={onTransfer}>
                It's a transfer
              </button>
            ) : null}
            <button type="button" className={btn.secondary} disabled={busy} onClick={onIgnore}>
              Not business
            </button>
          </div>
        </Actions>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── amounts differ (RECON-06, screen 49) ───────────────────────────── */

function DifferenceForm({
  difference,
  busy,
  onCancel,
  onSave,
}: {
  difference: number;
  busy: boolean;
  onCancel: () => void;
  onSave: (label: string, note: string) => void;
}) {
  const [label, setLabel] = React.useState('');
  const [note, setNote] = React.useState('');
  const ready = Boolean(label) && note.trim().length >= 3;
  return (
    <div className="flex flex-1 flex-col gap-5" data-testid="bank-difference-form">
      <DifferenceFields difference={difference} label={label} note={note} onLabel={setLabel} onNote={setNote} />
      <div className="flex-1" />
      <Actions className="md:flex-row">
        <button type="button" className={cn(btn.primary, 'md:flex-1')} disabled={busy || !ready} onClick={() => onSave(label, note.trim())}>
          {busy ? 'Saving…' : 'Link with this reason'}
        </button>
        <button type="button" className={btn.secondary} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </Actions>
    </div>
  );
}

/* ───────────────────────────── suggested link (screen 43) ───────────────────────────── */

function SuggestedLink({
  line,
  busy,
  canEdit,
  onLink,
  onNotThis,
}: {
  line: StatementLine;
  busy: boolean;
  canEdit: boolean;
  onLink: (linkId?: string) => void;
  onNotThis: () => void;
}) {
  const s = line.suggestion?.type === 'link' ? line.suggestion : null;
  if (!s) return null;
  const isBill = s.linkType === 'expense_doc';
  return (
    <div className="flex flex-1 flex-col gap-6">
      <h3 className={cn(bc.section, 'text-[20px]')} style={headingFont}>
        {isBill ? 'This looks like a bill you already have' : 'This looks like something already in Roam'}
      </h3>
      <div className={cn(bc.card, 'p-5')}>
        <p className={cn('text-[16px] font-semibold', bc.ink)}>{s.title}</p>
        {s.detail ? <p className={cn(bc.text, bc.muted, 'mt-1')}>{s.detail}</p> : null}
        <ul className="mt-4 space-y-2">
          {s.reasons.map((r) => (
            <li key={r} className={cn('flex items-center gap-2', bc.text, bc.ink)}>
              <Check className={cn('h-4 w-4 shrink-0', bc.good)} aria-hidden />
              {r}
            </li>
          ))}
        </ul>
      </div>
      {s.ambiguous && (s.others || []).length ? (
        <div className={cn(bc.card, 'p-5')} data-testid="bank-suggest-others">
          <p className={cn('font-semibold', bc.text, bc.ink)}>These also match. Pick the right one.</p>
          <ul className="mt-3 space-y-3">
            {(s.others || []).map((o) => (
              <li key={o.linkId} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <span className="min-w-0">
                  <span className={cn('block truncate', bc.text, bc.ink)}>{o.title}</span>
                  {o.detail ? <span className={cn('block', bc.small, bc.muted)}>{o.detail}</span> : null}
                </span>
                {canEdit ? (
                  <button type="button" className={cn(rowBtn.secondary, 'shrink-0')} disabled={busy} onClick={() => onLink(o.linkId)}>
                    Link to this one
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className={cn(bc.small, bc.muted)}>
        {isBill
          ? "Linking doesn't add a new expense. It shows which bill this payment was for. If the bill isn't paid yet, pay it in Expense Hub."
          : "Linking doesn't add anything new. It shows where this payment is already in your books."}
      </p>
      <div className="flex-1" />
      {canEdit ? (
        <Actions className="md:flex-row">
          <button type="button" className={cn(btn.primary, 'md:flex-1')} disabled={busy} onClick={() => onLink()}>
            {busy ? 'Saving…' : isBill ? 'Link to this bill' : 'Link to this'}
          </button>
          <button type="button" className={btn.secondary} disabled={busy} onClick={onNotThis}>
            Not this one
          </button>
        </Actions>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── driver money (F3) ───────────────────────────── */

function alsoWords(a: DriverAlsoFits): { title: string; detail: string; button: string } {
  if (a.type === 'link') return { title: a.title, detail: a.detail, button: 'Link this' };
  const what = a.action === 'ignore' ? 'Not business' : a.action === 'transfer' ? "It's a transfer" : 'Record expense';
  return { title: `Your rule for "${a.matchWords}"`, detail: a.action === 'record' && a.category ? a.category : what, button: what };
}

function SuggestedDriver({
  suggestion,
  amount,
  busy,
  canEdit,
  onAccept,
  onChangeWeeks,
  onAlso,
  onNotThis,
}: {
  suggestion: Extract<NonNullable<StatementLine['suggestion']>, { type: 'driver' }>;
  /** What the bank shows. */
  amount: number;
  busy: boolean;
  canEdit: boolean;
  onAccept: (choice: DriverChoice) => void;
  onChangeWeeks: (choice: DriverChoice) => void;
  onAlso: (a: DriverAlsoFits) => void;
  onNotThis: () => void;
}) {
  const { can } = usePermissions();
  const { choice, others, also, note } = suggestion;
  const allowed = canEdit && can(choiceRight(choice));
  const clears = choice.kind === 'payout' && choice.waiting;
  return (
    <div className="flex flex-1 flex-col gap-5" data-testid="bank-suggest-driver">
      {note ? <InfoPanel tone="amber">{note}</InfoPanel> : null}
      <DriverChoiceCard choice={choice} />
      {clears ? (
        <InfoPanel tone="emerald" icon={<CheckCircle2 className="h-[18px] w-[18px]" />}>
          Confirming also marks this payout cleared.
        </InfoPanel>
      ) : choice.kind === 'logged' ? (
        <p className={cn(bc.small, bc.muted)}>This payment is already counted. Linking only shows it on the bank statement.</p>
      ) : null}
      {!allowed ? (
        <p className={cn(bc.text, bc.body)}>
          {canEdit ? `Confirming this needs the right to ${choice.kind === 'payout' ? 'pay' : 'collect from'} drivers.` : VIEW_ONLY}
        </p>
      ) : null}
      {others.length || also.length ? (
        <section className="pb-5" data-testid="bank-suggest-driver-others">
          <h3 className={cn('mb-3 text-[15px] font-semibold', bc.body)}>Also matches</h3>
          <ul className="space-y-3">
            {others.map((o) => (
              <li key={choiceKey(o)} className={cn(bc.card, 'flex items-start gap-3 p-4')}>
                <Initials name={o.driverName} size={40} />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className={cn('text-[15px] font-semibold', bc.ink)}>{o.driverName}</p>
                  <p className={cn(bc.small, bc.muted)}>{choiceLine(o)}</p>
                  {choiceGap(o) ? <GapChip gap={choiceGap(o)} /> : <ReasonChips reasons={o.reasons} />}
                </div>
                {canEdit && can(choiceRight(o)) ? (
                  <button
                    type="button"
                    className={cn(rowBtn.secondary, 'shrink-0 !px-4')}
                    disabled={busy}
                    aria-label={`Link this: ${o.driverName}`}
                    // New money is always seen week by week before it is logged.
                    onClick={() => (o.kind === 'log' || o.kind === 'notice' ? onChangeWeeks(o) : onAccept(o))}
                  >
                    Link this
                  </button>
                ) : null}
              </li>
            ))}
            {also.map((a) => {
              const w = alsoWords(a);
              return (
                <li key={a.type === 'link' ? a.linkId : a.ruleId} className={cn(bc.card, 'flex items-start gap-3 p-4')}>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-[15px] font-semibold', bc.ink)}>{w.title}</p>
                    {w.detail ? <p className={cn(bc.small, bc.muted, 'mt-0.5')}>{w.detail}</p> : null}
                  </div>
                  {canEdit ? (
                    <button type="button" className={cn(rowBtn.secondary, 'shrink-0 !px-4')} disabled={busy} onClick={() => onAlso(a)}>
                      {w.button}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <div className="flex-1 md:hidden" />
      {canEdit ? (
        <Actions>
          {allowed ? (
            <button type="button" className={btn.primary} disabled={busy} onClick={() => onAccept(choice)}>
              {busy ? 'Saving…' : clears ? 'Link and mark cleared' : choice.kind === 'differs' || choiceGap(choice) ? `Accept ${jd(amount)}` : 'Confirm'}
            </button>
          ) : null}
          <div className={cn('grid gap-3', choice.kind === 'log' && allowed ? 'grid-cols-2' : 'grid-cols-1')}>
            {choice.kind === 'log' && allowed ? (
              <button type="button" className={btn.secondary} disabled={busy} onClick={() => onChangeWeeks(choice)}>
                Change weeks
              </button>
            ) : null}
            <button type="button" className={btn.secondary} disabled={busy} onClick={onNotThis}>
              Not this one
            </button>
          </div>
        </Actions>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── linked / done (screen 48) ───────────────────────────── */

function Settled({
  line,
  busy,
  canEdit,
  nav,
  onRestore,
}: {
  line: StatementLine;
  busy: boolean;
  canEdit: boolean;
  nav: LinePanelNav;
  onRestore: () => void;
}) {
  const recorded = line.status === 'recorded';
  const linkId = line.linkId || '';
  const open = (() => {
    if (line.linkType === 'expense_doc' && linkId && linkId !== 'pending') return { label: 'Open bill', go: () => nav.openBill(linkId) };
    if (line.linkType === 'fuel_entry') return { label: 'Open fuel fill', go: () => nav.goTo('fuel-logs') };
    if (line.linkType === 'toll_topup') return { label: 'Open toll tags', go: () => nav.goTo('tag-inventory') };
    if (line.linkType === 'fuel_topup') return { label: 'Open gas card', go: () => nav.goTo('fuel-management') };
    if (line.linkType === 'deposit_week') return { label: 'Open week', go: () => nav.openWeek(linkId.split('|')[0]) };
    return null;
  })();
  const heading =
    line.linkType === 'cash_lodged' || line.linkType === 'rental_money'
      ? line.linkType === 'rental_money' ? 'Rental money' : 'Cash you lodged'
      : line.linkType === 'driver_transfer'
        ? 'Driver payment'
        : line.linkType === 'driver_payout'
          ? 'Driver payout'
          : line.linkType === 'driver_return'
            ? 'Kept money given back'
        : line.linkType === 'driver_sent_back'
          ? 'Payment the bank sent back'
        : line.status === 'transfer'
          ? 'Transfer between your accounts'
          : line.status === 'income'
            ? 'Business income'
            : recorded
              ? 'Recorded as an expense'
              : 'Linked to';
  const restoreLabel = line.status === 'linked' ? 'Unlink' : 'Put back to review';
  const restoreHint = recorded
    ? 'To undo this, void the bill in Expense Hub first.'
    : line.linkType === 'driver_transfer'
      ? 'The payment goes back to To review. The logged payment stays; reverse it in Driver Settlements if it was wrong.'
      : line.linkType === 'driver_sent_back'
        ? 'The payment goes back to To review. The driver still owes this money.'
      : line.linkType === 'driver_payout'
        ? 'The payment goes back to To review. The payout stays cleared; reverse it in Driver Settlements if it was wrong.'
        : line.linkType === 'driver_return'
          ? 'The payment goes back to To review, and the money is kept for the driver again.'
      : line.status === 'linked'
        ? 'The payment goes back to To review. The linked item is not changed.'
        : 'The payment goes back to To review.';
  return (
    <div className="space-y-6 pb-6">
      <div className={cn(bc.card, 'p-5')}>
        <p className={cn(bc.section)} style={headingFont}>
          {heading}
        </p>
        {line.driver ? (
          <div className="mt-2" data-testid="bank-line-driver">
            <p className={cn('text-[16px] font-semibold', bc.ink)}>{line.driver.driverName}</p>
            {line.driver.weeks.length ? (
              <ul className="mt-2 divide-y divide-[#eef0f6] dark:divide-slate-800">
                {line.driver.weeks.map((w) => (
                  <li key={w.week} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className={cn('block', bc.text, bc.ink)}>{weekWords(w.week)}</span>
                      <span className={cn('block text-[15px] font-semibold tabular-nums', bc.ink)}>{jd(w.amount)}</span>
                    </span>
                    <button
                      type="button"
                      className={rowBtn.secondary}
                      aria-label={`Open week ${weekWords(w.week)}`}
                      onClick={() => nav.openDriverWeek(w.week)}
                    >
                      Open week
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {line.driver.gap && line.driver.said != null ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <GapChip gap={line.driver.gap} />
                <span className={cn(bc.small, bc.muted)}>{jd(line.driver.said)} was logged or said</span>
              </div>
            ) : null}
            {line.driver.sentBack ? <p className={cn('mt-3', bc.text, bc.body)}>The bank sent this payment back.</p> : null}
            {line.driver.kept > 0 ? <KeptRow amount={line.driver.kept} className="mt-3" /> : null}
            {line.driver.givenBack > 0 ? (
              <p className={cn('mt-3', bc.text, bc.body)}>{jd(line.driver.givenBack)} given back</p>
            ) : null}
          </div>
        ) : line.linkLabel && line.linkType !== 'rental_money' ? (
          <p className={cn('mt-2 text-[16px] font-semibold', bc.ink)}>{line.linkLabel}</p>
        ) : null}
        {line.billStatus ? <p className={cn('mt-1', bc.small, bc.muted)}>Bill status: {line.billStatus}</p> : null}
        {open ? (
          <button type="button" className={cn(btn.secondary, 'mt-4 w-full sm:w-auto')} onClick={open.go}>
            {open.label}
          </button>
        ) : null}
      </div>
      {line.decidedAt ? (
        <p className={cn(bc.small, bc.muted)}>
          {line.decidedBy === 'roam' ? 'Linked by Roam' : 'Decided'} on {dayLabel(jamaicaDay(line.decidedAt))}.
        </p>
      ) : (
        <p className={cn(bc.small, bc.muted)}>Linked by Roam when the statement was saved.</p>
      )}
      {canEdit ? (
        <div>
          <button type="button" className={cn(btn.danger, 'w-full sm:w-auto')} disabled={busy} onClick={onRestore}>
            {busy ? 'Saving…' : restoreLabel}
          </button>
          <p className={helpCls}>{restoreHint}</p>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── pop-ups (screens 50, 51) ───────────────────────────── */

export function NotBusinessDialog({
  line,
  busy,
  onClose,
  onSave,
}: {
  line: StatementLine;
  busy: boolean;
  onClose: () => void;
  onSave: (remember: boolean) => void;
}) {
  const [remember, setRemember] = React.useState(false);
  return (
    <BcSheet
      onClose={onClose}
      busy={busy}
      title="Not a business payment"
      description={`${line.displayText} · ${jd(Math.abs(line.amount))} is removed from Roam. To see it again, upload its statement again.`}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} disabled={busy} onClick={() => onSave(remember)}>
            {busy ? 'Removing…' : 'Remove payment'}
          </button>
        </>
      }
    >
      <Tick id="bc-ignore-remember" checked={remember} onChange={setRemember}>
        Always leave out payments like this
      </Tick>
    </BcSheet>
  );
}

function TransferDialog({
  line,
  accounts,
  busy,
  onClose,
  onSave,
}: {
  line: StatementLine;
  accounts: MoneyAccount[];
  busy: boolean;
  onClose: () => void;
  onSave: (otherAccountId: string | null, remember: boolean) => void;
}) {
  const others = accounts.filter((a) => a.id !== line.accountId && a.isActive);
  const [other, setOther] = React.useState(others[0]?.id || '');
  const [remember, setRemember] = React.useState(false);
  return (
    <BcSheet
      onClose={onClose}
      busy={busy}
      title="Money moved between your accounts"
      description="A transfer is not spending, so it is left out of Money in and Money out."
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} disabled={busy} onClick={() => onSave(other || null, remember)}>
            {busy ? 'Saving…' : 'Mark as transfer'}
          </button>
        </>
      }
    >
      <label htmlFor="bc-transfer-other" className={labelCls}>{line.amount < 0 ? 'Where did it go?' : 'Where did it come from?'}</label>
      <SelectBox id="bc-transfer-other" value={other} onChange={(e) => setOther(e.target.value)}>
        {others.map((a) => (
          <option key={a.id} value={a.id}>{accountLong(a)}</option>
        ))}
      </SelectBox>
      <div className="mt-3">
        <Tick id="bc-transfer-remember" checked={remember} onChange={setRemember}>
          Always treat payments like this as transfers
        </Tick>
      </div>
    </BcSheet>
  );
}
