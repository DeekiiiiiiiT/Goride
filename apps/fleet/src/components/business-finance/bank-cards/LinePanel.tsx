/**
 * Bank & Cards — payment side panel (Stitch screens 2, 3, 4) and the Not business /
 * transfer dialogs (screen 6). docs/bank-and-cards-plan.md §6, §10.
 */
import React from 'react';
import { toast } from 'sonner';
import { AlertCircle, Check, ChevronDown, Info } from 'lucide-react';
import { BankCardsError, bankCardsService, type MoneyAccount, type StatementLine } from '../../../services/bankCardsService';
import { usePermissions } from '../../../hooks/usePermissions';
import { useExpenseHubCategories } from '../../../hooks/useExpenseHub';
import { bf, dayLabel, jmd } from '../simple/bfUi';
import { CloseButton, HubDialog, PlateBox, hub } from '../simple/hub/hubParts';
import { evenSplit, newExpenseCategories } from '../simple/hub/hubUi';
import { useHubCars } from '../simple/hub/hubData';
import { VendorNameInput } from '../simple/hub/NewExpenseWizard';
import { useLine } from './bankCardsData';
import { LinePill, SidePanel, SignedMoney, Tick, accountLong, errText } from './bcParts';
import { DriverPaidDialog } from './DriverPaidDialog';

const select = `${hub.input} appearance-none pr-10`;

export type LinePanelNav = {
  openBill: (docId: string) => void;
  openWeek: (weekYmd: string) => void;
  goTo: (page: string) => void;
};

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
  const [ask, setAsk] = React.useState<null | 'ignore' | 'transfer' | 'driver'>(null);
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
      toast.error(errText(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel labelledBy="bc-line-title" onClose={onClose} busy={busy}>
      {q.isLoading ? (
        <div className="p-8 space-y-4" aria-hidden>
          <div className={`${bf.skeleton} h-7 w-48`} />
          <div className={`${bf.skeleton} h-11 w-56`} />
          <div className={`${bf.skeleton} h-40 w-full mt-8`} />
        </div>
      ) : q.isError || !line ? (
        <div className="p-8">
          <div className="flex justify-end">
            <CloseButton onClick={onClose} />
          </div>
          <p className={`flex items-center gap-2 mt-6 ${bf.body} ${bf.text}`}>
            <AlertCircle className={`w-[18px] h-[18px] ${bf.red}`} aria-hidden />
            {errText(q.error, "Couldn't load this payment.")}
          </p>
          <button type="button" className={`${bf.btn} mt-3`} onClick={() => void q.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <header className={`px-6 sm:px-8 pt-6 pb-6 border-b ${bf.divider}`}>
            <div className="flex justify-end">
              <CloseButton onClick={onClose} disabled={busy} />
            </div>
            <h2 id="bc-line-title" className={`mt-2 text-[22px] leading-[30px] font-semibold ${bf.text}`}>
              {line.displayText}
            </h2>
            <p className="mt-2 text-[28px] leading-[36px]">
              <SignedMoney amount={line.amount} />
            </p>
            <p className={`mt-2 ${bf.body} ${bf.muted} flex flex-wrap items-center gap-2`}>
              <span>{dayLabel(line.postedOn)}</span>
              <span aria-hidden>·</span>
              <span>{accountLong(account)}</span>
              <span aria-hidden>·</span>
              <LinePill status={line.status} />
            </p>
            {line.description !== line.displayText ? (
              <p className={`mt-2 ${bf.small} ${bf.muted}`}>On the statement: {line.description}</p>
            ) : null}
            {line.reviewNote && (line.status === 'to_review' || line.status === 'suggested') ? (
              <p
                className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-[14px] bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]"
                data-testid="bank-line-review-note"
              >
                <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
                <span>Back to review: {line.reviewNote}</span>
              </p>
            ) : null}
            {line.differenceLabel && line.differenceAmount ? (
              <p className={`mt-2 ${bf.small} ${bf.muted}`} data-testid="bank-line-difference">
                {jmd(Math.abs(line.differenceAmount), true)} different from the record ·{' '}
                {line.differenceLabel === 'timing' ? 'Timing' : line.differenceLabel === 'correction' ? 'Correction' : 'Look into it'}
                {line.differenceNote ? ` · ${line.differenceNote}` : ''}
              </p>
            ) : null}
          </header>
          {diffAsk ? (
            <DifferenceForm
              difference={diffAsk.difference}
              busy={busy}
              onCancel={() => setDiffAsk(null)}
              onSave={(label, note) => void linkWithCheck(diffAsk.linkType, diffAsk.linkId, { differenceLabel: label, differenceNote: note })}
            />
          ) : null}

          <div className="px-6 sm:px-8 py-6 flex-1">
            {line.status === 'suggested' && line.suggestion?.type === 'link' ? (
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
            ) : line.status === 'to_review' || line.status === 'suggested' ? (
              <RecordForm
                line={line}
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
                onDriverPaid={() => setAsk('driver')}
                onCashLodged={() => run(() => bankCardsService.cashLodged(line.id), 'Saved as cash you lodged')}
                onGasTopup={() =>
                  run(async () => {
                    const r = await bankCardsService.gasTopup(line.id);
                    toast.success(r.created ? 'Saved as a gas card top-up' : 'Linked to your gas card top-up');
                  }, '')
                }
              />
            ) : (
              <Settled line={line} busy={busy} canEdit={canEdit} nav={nav} onRestore={() => run(() => bankCardsService.restore(line.id), 'Moved back to To review', false)} />
            )}
          </div>
        </>
      )}

      {ask === 'ignore' && line ? (
        <NotBusinessDialog
          line={line}
          onClose={() => setAsk(null)}
          onSave={(reason, remember) =>
            run(async () => {
              const r = await bankCardsService.ignore(line.id, reason, remember);
              if (r.alsoChanged > 0) toast.message(`${r.alsoChanged} more payments marked the same way`);
            }, 'Marked as not business')
          }
          busy={busy}
        />
      ) : null}
      {ask === 'driver' && line ? (
        <DriverPaidDialog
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

/* ───────────────────────────── record (screen 2) ───────────────────────────── */

type RecordBody = Parameters<typeof bankCardsService.record>[1];

function RecordForm({
  line,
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
      <div className="space-y-5">
        <p className="flex items-start gap-3 rounded-xl px-4 py-3 bg-[#e2dfff]/50 text-[#191c1e] dark:bg-[#1e1b4b] dark:text-[#f8fafc] text-[14px]">
          <Info className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${bf.indigo}`} aria-hidden />
          Money came in that Roam could not match to an Uber, InDrive or Roam week. Tell Roam what it is.
        </p>
        {canEdit ? (
          <div className="flex flex-col gap-3">
            <button type="button" className={bf.btn} disabled={busy} onClick={onDriverPaid}>
              A driver paid me
            </button>
            <button type="button" className={bf.btn} disabled={busy} onClick={onCashLodged}>
              Cash I lodged
            </button>
            <p className={`${bf.small} ${bf.muted} -mt-1`}>
              Cash you lodged was already counted when you logged it from the driver, so it is not counted again.
            </p>
            <button type="button" className={bf.btn} disabled={busy} onClick={onIncome}>
              It's other business income
            </button>
            {otherAccounts.length ? (
              <button type="button" className={bf.btn} disabled={busy} onClick={onTransfer}>
                It's a transfer
              </button>
            ) : null}
            <button type="button" className={bf.btn} disabled={busy} onClick={onIgnore}>
              Not business
            </button>
          </div>
        ) : (
          <p className={`${bf.body} ${bf.muted}`}>You can look at this payment. Someone with edit rights decides what it is.</p>
        )}
      </div>
    );
  }

  const submit = () => {
    if (!category) return toast.error('Pick what it was for.');
    if (description.trim().length < 2) return toast.error('Say what you bought.');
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
      <div className="space-y-5">
        <p className="flex items-start gap-3 rounded-xl px-4 py-3 bg-[#e2dfff]/50 text-[#191c1e] dark:bg-[#1e1b4b] dark:text-[#f8fafc] text-[14px]">
          <Info className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${bf.indigo}`} aria-hidden />
          This is money for your gas card (JAA). It isn't an expense: the fills on the gas card are the spending, so recording it here
          would count your fuel twice.
        </p>
        {canEdit ? (
          <div className="flex flex-col gap-3">
            <button type="button" className={bf.btnPrimary} disabled={busy} onClick={onGasTopup}>
              It's a gas card top-up
            </button>
            <p className={`${bf.small} ${bf.muted}`}>
              Links it to the top-up already saved for this amount. If there isn't one, Roam saves it on your gas card balance.
            </p>
            <button type="button" className={bf.btn} disabled={busy} onClick={() => setShowExpense(true)}>
              It's something else
            </button>
          </div>
        ) : (
          <p className={`${bf.body} ${bf.muted}`}>You can look at this payment. Someone with edit rights decides what it is.</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {s ? (
        <p className="flex items-start gap-3 rounded-xl px-4 py-3 bg-[#e2dfff]/50 text-[#191c1e] dark:bg-[#1e1b4b] dark:text-[#f8fafc] text-[14px]">
          <Info className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${bf.indigo}`} aria-hidden />
          {s.source === 'rule' ? 'Filled in from a rule you saved. Check it, then record it.' : 'This looks like a bank fee. Check it, then record it.'}
        </p>
      ) : (
        <p className="flex items-start gap-3 rounded-xl px-4 py-3 bg-[#ffdad6]/60 text-[#191c1e] dark:bg-[#3b1414] dark:text-[#f8fafc] text-[14px]">
          <AlertCircle className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${bf.red}`} aria-hidden />
          Roam couldn't find this payment in your books. Record it as a paid expense, or tell Roam what it is.
        </p>
      )}

      {!canRecord ? (
        <p className={`${bf.body} ${bf.muted}`}>
          {canEdit ? 'You can mark this payment, but recording expenses needs the "create expenses" right.' : 'You can look at this payment. Someone with edit rights decides what it is.'}
        </p>
      ) : (
        <section className="space-y-5" aria-labelledby="bc-rec-head">
          <h3 id="bc-rec-head" className={hub.sectionHead}>Record as an expense</h3>
          <div>
            <label htmlFor="bc-rec-cat" className={hub.fieldLabel}>What was it for</label>
            <div className="relative">
              <select id="bc-rec-cat" value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
                {categoriesQuery.isLoading ? <option value="">Loading…</option> : null}
                {s && s.category && !categories.some((c) => c.value === s.category) ? <option value={s.category}>{s.category}</option> : null}
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
              <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
            </div>
            <p className={`${bf.small} ${bf.muted} mt-2`}>Fuel and tolls are added on the Fuel and Toll pages.</p>
          </div>
          <div>
            <label htmlFor="hub-exp-vendor" className={hub.fieldLabel}>Vendor (optional)</label>
            <VendorNameInput value={vendor} onChange={setVendor} />
          </div>
          <div>
            <label htmlFor="bc-rec-what" className={hub.fieldLabel}>What did you buy</label>
            <input id="bc-rec-what" value={description} onChange={(e) => setDescription(e.target.value)} className={hub.input} maxLength={200} />
          </div>
          <div>
            <p className={hub.fieldLabel}>Which cars</p>
            <div className="flex flex-wrap gap-2">
              {carsQuery.isLoading ? <span className={`${bf.small} ${bf.muted}`}>Loading cars…</span> : null}
              {(carsQuery.data || []).map((car) => {
                const on = cars.includes(car.id);
                return (
                  <button
                    key={car.id}
                    type="button"
                    aria-pressed={on}
                    title={car.name}
                    onClick={() => setCars((prev) => (on ? prev.filter((x) => x !== car.id) : [...prev, car.id]))}
                    className={`min-h-[44px] px-2 rounded-lg border inline-flex items-center gap-1.5 ${on ? 'border-[#4f46e5] bg-[#e2dfff]/60 dark:bg-[#1e1b4b]' : 'border-transparent hover:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a]'}`}
                  >
                    {on ? <Check className={`w-4 h-4 ${bf.indigo}`} aria-hidden /> : null}
                    <PlateBox plate={car.plate} />
                  </button>
                );
              })}
              <button type="button" aria-pressed={cars.length === 0} onClick={() => setCars([])} className={`${bf.btn} ${cars.length === 0 ? 'border-[#4f46e5] text-[#3525cd]' : ''}`}>
                Not for a car
              </button>
            </div>
            {each != null ? <p className={`${bf.small} ${bf.muted} mt-2`}>Split evenly · {jmd(each, true)} each</p> : null}
          </div>
          <div>
            <label htmlFor="bc-rec-note" className={hub.fieldLabel}>Note (optional)</label>
            <textarea id="bc-rec-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={`${hub.input} py-3`} />
          </div>
          <Tick id="bc-rec-remember" checked={remember} onChange={setRemember}>
            Remember this: payments that say "{(line.ruleWords || line.displayText).slice(0, 60)}" go to{' '}
            <strong>{[catLabel, vendor.trim()].filter(Boolean).join(' · ')}</strong>
          </Tick>
          <p className={`${bf.small} ${bf.muted}`}>This saves a paid bill in Expense Hub, with this statement line as the receipt.</p>
        </section>
      )}

      {canEdit ? (
        <div className={`pt-5 border-t ${bf.divider} flex flex-col sm:flex-row gap-3`}>
          {canRecord ? (
            <button type="button" className={`${bf.btnPrimary} sm:flex-1`} disabled={busy} onClick={submit}>
              Record expense
            </button>
          ) : null}
          {otherAccounts.length ? (
            <button type="button" className={bf.btn} disabled={busy} onClick={onTransfer}>
              It's a transfer
            </button>
          ) : null}
          <button type="button" className={bf.btn} disabled={busy} onClick={onIgnore}>
            Not business
          </button>
        </div>
      ) : null}

    </div>
  );
}

/* ───────────────────────────── amounts differ (RECON-06) ───────────────────────────── */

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
    <div className={`mx-6 sm:mx-8 mt-6 ${bf.card} p-5 space-y-4`} data-testid="bank-difference-form">
      <p className={`${bf.body} ${bf.text} font-semibold`}>
        The amounts are {jmd(Math.abs(difference), true)} apart. Why?
      </p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Why the amounts differ">
        {[
          ['timing', 'Timing'],
          ['correction', 'Correction'],
          ['look_into', 'Look into it'],
        ].map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={label === v}
            className={`${label === v ? bf.btnPrimary : bf.btn} min-h-[44px]`}
            onClick={() => setLabel(v)}
          >
            {l}
          </button>
        ))}
      </div>
      <label className="block">
        <span className={`${bf.small} ${bf.muted}`}>A few words</span>
        <input className={`${hub.input} mt-1`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="flex flex-col sm:flex-row gap-3">
        <button type="button" className={`${bf.btnPrimary} sm:flex-1`} disabled={busy || !ready} onClick={() => onSave(label, note.trim())}>
          Link with this reason
        </button>
        <button type="button" className={bf.btn} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────────── suggested link (screen 3) ───────────────────────────── */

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
    <div className="space-y-6">
      <h3 className={`${bf.h2} ${bf.text}`}>{isBill ? 'This looks like a bill you already have' : 'This looks like something already in Roam'}</h3>
      <div className={`${bf.card} p-5`}>
        <p className={`text-[16px] font-semibold ${bf.text}`}>{s.title}</p>
        {s.detail ? <p className={`${bf.body} ${bf.muted} mt-1`}>{s.detail}</p> : null}
        <ul className="mt-4 space-y-2">
          {s.reasons.map((r) => (
            <li key={r} className={`flex items-center gap-2 ${bf.body} ${bf.text}`}>
              <Check className={`w-4 h-4 ${bf.green}`} aria-hidden />
              {r}
            </li>
          ))}
        </ul>
      </div>
      {s.ambiguous && (s.others || []).length ? (
        <div className={`${bf.card} p-5`} data-testid="bank-suggest-others">
          <p className={`${bf.body} ${bf.text} font-semibold`}>These also match. Pick the right one.</p>
          <ul className="mt-3 space-y-2">
            {(s.others || []).map((o) => (
              <li key={o.linkId} className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className={`${bf.body} ${bf.text} block truncate`}>{o.title}</span>
                  {o.detail ? <span className={`${bf.small} ${bf.muted} block`}>{o.detail}</span> : null}
                </span>
                {canEdit ? (
                  <button type="button" className={`${bf.btn} min-h-[44px]`} disabled={busy} onClick={() => onLink(o.linkId)}>
                    Link to this one
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {canEdit ? (
        <div className="flex flex-col sm:flex-row gap-3">
          <button type="button" className={`${bf.btnPrimary} sm:flex-1`} disabled={busy} onClick={() => onLink()}>
            {isBill ? 'Link to this bill' : 'Link to this'}
          </button>
          <button type="button" className={bf.btn} disabled={busy} onClick={onNotThis}>
            Not this one
          </button>
        </div>
      ) : null}
      <p className={`${bf.small} ${bf.muted}`}>
        {isBill
          ? "Linking doesn't add a new expense. It shows which bill this payment was for. If the bill isn't paid yet, pay it in Expense Hub."
          : "Linking doesn't add anything new. It shows where this payment is already in your books."}
      </p>
    </div>
  );
}

/* ───────────────────────────── linked / done (screen 4) ───────────────────────────── */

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
    line.linkType === 'cash_lodged'
      ? 'Cash you lodged'
      : line.linkType === 'driver_payment'
        ? 'Driver payment'
        : line.status === 'not_business'
      ? 'Not business'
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
    : line.linkType === 'driver_payment'
      ? "The payment goes back to To review. The driver's logged payment stays; reverse it in the driver's cash wallet if it was wrong."
      : line.status === 'linked'
      ? 'The payment goes back to To review. The linked item is not changed.'
      : 'The payment goes back to To review.';
  return (
    <div className="space-y-6">
      <div className={`${bf.card} p-5`}>
        <p className={`${hub.sectionHead}`}>{heading}</p>
        {line.linkLabel ? <p className={`mt-2 text-[16px] font-semibold ${bf.text}`}>{line.linkLabel}</p> : null}
        {line.status === 'not_business' && line.ignoreReason ? <p className={`mt-2 ${bf.body} ${bf.text}`}>"{line.ignoreReason}"</p> : null}
        {line.billStatus ? <p className={`mt-1 ${bf.small} ${bf.muted}`}>Bill status: {line.billStatus}</p> : null}
        {open ? (
          <button type="button" className={`${bf.btn} mt-4`} onClick={open.go}>
            {open.label}
          </button>
        ) : null}
      </div>
      {line.decidedAt ? (
        <p className={`${bf.small} ${bf.muted}`}>
          {line.decidedBy === 'roam' ? 'Linked by Roam' : 'Decided'} on {dayLabel(line.decidedAt.slice(0, 10))}.
        </p>
      ) : (
        <p className={`${bf.small} ${bf.muted}`}>Linked by Roam when the statement was saved.</p>
      )}
      {canEdit ? (
        <div>
          <button type="button" className={hub.danger} disabled={busy} onClick={onRestore}>
            {restoreLabel}
          </button>
          <p className={`${bf.small} ${bf.muted} mt-2`}>{restoreHint}</p>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── dialogs (screen 6) ───────────────────────────── */

export function NotBusinessDialog({
  line,
  busy,
  onClose,
  onSave,
}: {
  line: StatementLine;
  busy: boolean;
  onClose: () => void;
  onSave: (reason: string, remember: boolean) => void;
}) {
  const [reason, setReason] = React.useState('');
  const [remember, setRemember] = React.useState(false);
  const ok = reason.trim().length >= 3;
  return (
    <HubDialog labelledBy="bc-ignore-title" onClose={onClose} busy={busy} width="max-w-[520px]">
      <h2 id="bc-ignore-title" className={`${bf.h2} ${bf.text}`}>Not a business payment</h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>
        {line.displayText} · {jmd(Math.abs(line.amount), true)} stays on the statement but is left out of your business totals.
      </p>
      <label htmlFor="bc-ignore-reason" className={`${hub.fieldLabel} mt-5`}>Why? (needed)</label>
      <input id="bc-ignore-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={hub.input} maxLength={300} placeholder="e.g. Personal lunch" />
      <div className="mt-3">
        <Tick id="bc-ignore-remember" checked={remember} onChange={setRemember}>
          Always treat payments like this as not business
        </Tick>
      </div>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={bf.btnPrimary} disabled={busy || !ok} onClick={() => onSave(reason.trim(), remember)}>
          Mark as not business
        </button>
      </div>
    </HubDialog>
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
    <HubDialog labelledBy="bc-transfer-title" onClose={onClose} busy={busy} width="max-w-[520px]">
      <h2 id="bc-transfer-title" className={`${bf.h2} ${bf.text}`}>Money moved between your accounts</h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>A transfer is not spending, so it is left out of Money in and Money out.</p>
      <label htmlFor="bc-transfer-other" className={`${hub.fieldLabel} mt-5`}>{line.amount < 0 ? 'Where did it go?' : 'Where did it come from?'}</label>
      <div className="relative">
        <select id="bc-transfer-other" value={other} onChange={(e) => setOther(e.target.value)} className={select}>
          {others.map((a) => (
            <option key={a.id} value={a.id}>{accountLong(a)}</option>
          ))}
        </select>
        <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
      </div>
      <div className="mt-3">
        <Tick id="bc-transfer-remember" checked={remember} onChange={setRemember}>
          Always treat payments like this as transfers
        </Tick>
      </div>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={bf.btnPrimary} disabled={busy} onClick={() => onSave(other || null, remember)}>
          Mark as transfer
        </button>
      </div>
    </HubDialog>
  );
}
