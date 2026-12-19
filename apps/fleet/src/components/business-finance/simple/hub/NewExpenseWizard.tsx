/**
 * New expense (Stitch file 13 phone screens 31, 32). Phone: full-screen steps with a sticky bottom bar;
 * desktop: a centred card. The vendor is a typed name: there is no vendor list. Two steps: Details, then Cars.
 * Buttons: Save as draft / Submit for approval. "Already paid" (old "Paid now") stays as a tick
 * inside Submit for people who may pay, so an already-paid bill can still be recorded in one go.
 * Categories = the real Hub list minus Fuel and Tolls (those come only from the Fuel and Toll pages).
 */
import React from 'react';
import { AlertCircle, Check, CheckCircle2, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions } from '../../../../hooks/usePermissions';
import { useCreateExpenseDocument, useExpenseHubCategories } from '../../../../hooks/useExpenseHub';
import { btn, BusyLabel, DiscardChangesPopup, FailStrip, failReason, helpCls, jd, labelCls, MoneyDialog } from '../../bfLook';
import { cn } from '../../../ui/utils';
import { PlateBox, Segmented, StepBar, hub } from './hubParts';
import { ink, quiet, SearchBox } from './hubLook';
import { PAY_METHODS } from './ExpenseDetailPanel';
import { evenSplit, newExpenseCategories, round2, sharePercent, todayYmd } from './hubUi';
import { useHubCars } from './hubData';
import { ReceiptUpload, type ReceiptItem } from './ReceiptUpload';

/** Vendor: the user types the business name. There is no vendor list. */
export function VendorNameInput({ value, onChange, id = 'hub-exp-vendor' }: { value: string; onChange: (v: string) => void; id?: string }) {
  return (
    <input
      id={id}
      value={value}
      maxLength={120}
      autoComplete="off"
      placeholder="Who you paid, e.g. Advantage General"
      onChange={(e) => onChange(e.target.value)}
      className={hub.input}
    />
  );
}

export function NewExpenseWizard({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { can } = usePermissions();
  const createDoc = useCreateExpenseDocument();
  const categoriesQuery = useExpenseHubCategories();
  const carsQuery = useHubCars();

  const [step, setStep] = React.useState<1 | 2>(1);
  const [description, setDescription] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [vendor, setVendor] = React.useState('');
  const [incurredDate, setIncurredDate] = React.useState(todayYmd());
  const [dueDate, setDueDate] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [tax, setTax] = React.useState('');
  const [method, setMethod] = React.useState('Bank Transfer');
  const [receipts, setReceipts] = React.useState<ReceiptItem[]>([]);
  const [notes, setNotes] = React.useState('');
  const [carIds, setCarIds] = React.useState<string[]>([]);
  const [split, setSplit] = React.useState<Record<string, string>>({});
  const [carSearch, setCarSearch] = React.useState('');
  const [alreadyPaid, setAlreadyPaid] = React.useState(false);
  const [triedNext, setTriedNext] = React.useState(false);
  const [askDiscard, setAskDiscard] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  const categories = newExpenseCategories(categoriesQuery.data?.items || []);
  React.useEffect(() => {
    if (!category && categories.length) {
      setCategory((categories.find((c) => /^maint/i.test(c.value)) || categories[0]).value);
    }
  }, [category, categories]);

  const gross = Number(amount || 0);
  const taxN = Number(tax || 0);
  // Not GCT-registered: the whole bill is the cost; the GCT figure is a note only (TAX-02).
  const net = round2(gross);
  const uploading = receipts.some((r) => r.status === 'uploading');
  const detailsProblem = !description.trim()
    ? 'Say what it was for.'
    : !category
      ? 'Pick a category.'
      : !/^\d{4}-\d{2}-\d{2}$/.test(incurredDate)
        ? 'Pick the date of the bill.'
        : !(gross > 0)
          ? 'Enter the amount.'
          : taxN < 0 || !(taxN < gross)
            ? 'GCT must be less than the amount.'
            : uploading
              ? 'Wait for the receipt to finish uploading.'
              : '';

  const splitSum = round2(carIds.reduce((s, id) => s + Number(split[id] || 0), 0));
  const splitOk = carIds.length === 0 || Math.abs(splitSum - net) <= 0.01;

  const pickCars = (ids: string[]) => {
    setCarIds(ids);
    const even = evenSplit(net, ids);
    setSplit(Object.fromEntries(Object.entries(even).map(([k, v]) => [k, v.toFixed(2)])));
  };
  const toggleCar = (id: string) => pickCars(carIds.includes(id) ? carIds.filter((x) => x !== id) : [...carIds, id]);

  const save = async (mode: 'draft' | 'submit') => {
    if (detailsProblem || !splitOk) {
      setSaveError(detailsProblem || `The split must add up to ${jd(net)}.`);
      return;
    }
    setSaveError(null);
    const paidNow = mode === 'submit' && alreadyPaid && can('expenses.pay');
    try {
      await createDoc.mutateAsync({
        description: description.trim(),
        category,
        vendorName: vendor.trim() || undefined,
        incurredDate,
        dueDate: dueDate || undefined,
        currency: 'JMD',
        grossAmount: gross,
        taxAmount: taxN,
        netAmount: net,
        allocations: carIds.map((vehicleId) => ({ vehicleId, amount: Number(split[vehicleId] || 0) })),
        paymentMethod: method,
        receipts: receipts
          .filter((r) => r.status === 'done' && r.url)
          .map((r) => ({ url: r.url, fileName: r.fileName, uploadedAt: r.uploadedAt || new Date().toISOString() })),
        notes: notes.trim() || undefined,
        submit: mode === 'submit' && !paidNow,
        paidNow,
      });
      toast.success(mode === 'draft' ? 'Saved as a draft' : paidNow ? 'Expense saved and paid' : 'Sent for approval');
      onCreated();
    } catch (e) {
      setSaveError(failReason(e) || "Couldn't save this expense. Check your connection and try again.");
    }
  };

  const saving = createDoc.isPending;
  const dirty = Boolean(description.trim() || amount || vendor.trim() || notes.trim() || receipts.length || dueDate || tax);
  const requestClose = () => {
    if (saving) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };
  const cars = carsQuery.data || [];
  const needle = carSearch.trim().toLowerCase();
  const shownCars = needle ? cars.filter((c) => `${c.plate} ${c.name}`.toLowerCase().includes(needle)) : cars;
  const carById = new Map(cars.map((c) => [c.id, c]));
  const select = `${hub.input} appearance-none pr-10`;
  const submitLabel = alreadyPaid && can('expenses.pay') ? 'Submit as paid' : 'Submit for approval';

  const footer =
    step === 1 ? (
      <div className="flex w-full flex-col-reverse gap-3 md:flex-row md:justify-end">
        <button type="button" className={cn(btn.secondary, 'hidden md:inline-flex')} onClick={requestClose} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className={cn(btn.primary, 'w-full md:w-auto')}
          onClick={() => {
            if (detailsProblem) {
              setTriedNext(true);
              return;
            }
            pickCars(carIds);
            setStep(2);
          }}
        >
          Next: choose cars
        </button>
      </div>
    ) : (
      <div className="flex w-full flex-col gap-3 md:flex-row md:justify-end">
        <div className="grid grid-cols-2 gap-3 md:flex">
          <button type="button" className={btn.secondary} onClick={() => setStep(1)} disabled={saving}>
            Back
          </button>
          <button type="button" className={btn.secondary} onClick={() => void save('draft')} disabled={saving || !splitOk}>
            Save as draft
          </button>
        </div>
        <button type="button" className={cn(btn.primary, 'w-full md:w-auto')} onClick={() => void save('submit')} disabled={saving || !splitOk}>
          <BusyLabel busy={saving}>{submitLabel}</BusyLabel>
        </button>
      </div>
    );

  return (
    <>
      <MoneyDialog
        open
        onOpenChange={(o) => (!o ? requestClose() : undefined)}
        title="New expense"
        size="lg"
        phoneBack="Cancel"
        locked={saving}
        footer={footer}
        testId="hub-new-expense"
      >
        <StepBar step={step} label={step === 1 ? 'Details' : 'Cars'} />

        {step === 1 ? (
          <div className="mt-5 space-y-5">
            <div>
              <label htmlFor="hub-exp-what" className={labelCls}>
                What was it for?
              </label>
              <input id="hub-exp-what" value={description} onChange={(e) => setDescription(e.target.value)} className={hub.input} />
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="hub-exp-category" className={labelCls}>
                  Category
                </label>
                <div className="relative">
                  <select id="hub-exp-category" value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
                    {categoriesQuery.isLoading ? <option value="">Loading…</option> : null}
                    {categories.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" aria-hidden />
                </div>
                <p className={helpCls}>Fuel and tolls are added on the Fuel and Toll pages.</p>
              </div>
              <div>
                <label htmlFor="hub-exp-vendor" className={labelCls}>
                  Vendor (optional)
                </label>
                <VendorNameInput value={vendor} onChange={setVendor} />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="hub-exp-date" className={labelCls}>
                  Date of the bill
                </label>
                <input id="hub-exp-date" type="date" value={incurredDate} onChange={(e) => setIncurredDate(e.target.value)} className={hub.input} />
              </div>
              <div>
                <label htmlFor="hub-exp-due" className={labelCls}>
                  Due date
                </label>
                <input id="hub-exp-due" type="date" value={dueDate} min={incurredDate} onChange={(e) => setDueDate(e.target.value)} className={hub.input} />
                <p className={helpCls}>Optional</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="hub-exp-amount" className={labelCls}>
                  Amount
                </label>
                <div className="relative">
                  <span className={cn('absolute left-4 top-1/2 -translate-y-1/2 text-[15px]', quiet)}>J$</span>
                  <input
                    id="hub-exp-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className={cn(hub.input, 'pl-11 tabular-nums')}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="hub-exp-gct" className={labelCls}>
                  GCT in this amount (optional)
                </label>
                <input
                  id="hub-exp-gct"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={tax}
                  onChange={(e) => setTax(e.target.value)}
                  className={cn(hub.input, 'tabular-nums')}
                />
              </div>
            </div>
            <div>
              <p className={labelCls}>How will it be paid?</p>
              <Segmented label="How will it be paid?" value={method} options={PAY_METHODS} onChange={setMethod} />
            </div>
            <div>
              <p className={labelCls}>Receipt</p>
              <ReceiptUpload items={receipts} onChange={setReceipts} />
            </div>
            <div>
              <label htmlFor="hub-exp-notes" className={labelCls}>
                Notes (optional)
              </label>
              <textarea
                id="hub-exp-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add internal reference, PO number, or mechanic notes..."
                className={cn(hub.input, 'py-3')}
              />
            </div>
            {detailsProblem && (triedNext || description || amount) ? (
              <p role={triedNext ? 'alert' : undefined} className={cn('text-[14px] font-medium', triedNext ? 'text-[#be123c]' : quiet)}>
                {detailsProblem}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            <p className={cn('rounded-2xl bg-[#f5f6fe] px-4 py-3 text-[15px] dark:bg-slate-800/60', ink)}>
              {description.trim()}
              {vendor.trim() ? ` · ${vendor.trim()}` : ''} · <span className="font-semibold tabular-nums">{jd(net)}</span>
            </p>
            <div>
              <p className={cn('text-[17px] font-bold', ink)}>Which car is this for?</p>
              {cars.length > 8 ? <SearchBox value={carSearch} onChange={setCarSearch} placeholder="Find a car" className="mt-3" /> : null}
              {carsQuery.isLoading ? (
                <div className="mt-3 space-y-3" role="status" aria-label="Loading cars…">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-16 w-full animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60" />
                  ))}
                </div>
              ) : carsQuery.isError ? (
                <div className="mt-3">
                  <FailStrip onRetry={() => void carsQuery.refetch()}>Couldn&apos;t load your cars.</FailStrip>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  {shownCars.map((c) => {
                    const on = carIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleCar(c.id)}
                        className={cn(
                          'flex min-h-[64px] w-full items-center justify-between gap-4 rounded-2xl border-[1.5px] px-4 text-left transition-colors',
                          on
                            ? 'border-[#4f46e5] bg-[#eef2ff] dark:bg-indigo-950/50'
                            : 'border-[#d7dbe8] bg-white hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <PlateBox plate={c.plate} />
                          <span className={cn('truncate text-[15px]', ink)}>{c.name}</span>
                        </span>
                        <span
                          className={cn(
                            'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2',
                            on ? 'border-[#4f46e5] bg-[#4f46e5]' : 'border-[#d7dbe8] dark:border-slate-500',
                          )}
                          aria-hidden
                        >
                          {on ? <Check className="h-4 w-4 text-white" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <button type="button" aria-pressed={carIds.length === 0} className={cn(btn.secondary, 'mt-4 w-full md:w-auto')} onClick={() => pickCars([])}>
                Not for a car (office or company bill)
              </button>
            </div>

            <div>
              <p className={cn('text-[17px] font-bold', ink)}>Split</p>
              {carIds.length === 0 ? (
                <p className={cn('mt-3 text-[15px]', quiet)}>Not for a car (office or company bill) · {jd(net)}</p>
              ) : carIds.length === 1 ? (
                <p className={cn('mt-3 rounded-2xl border border-[#eef0f6] px-4 py-3 text-[15px] tabular-nums dark:border-slate-700', ink)}>
                  {carById.get(carIds[0])?.plate || carIds[0]} · {jd(net)} (100%)
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[#f0f2f8] rounded-2xl border border-[#eef0f6] dark:divide-slate-800 dark:border-slate-700">
                  {carIds.map((id) => (
                    <div key={id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <span className="flex items-center gap-2">
                        <PlateBox plate={carById.get(id)?.plate || id} />
                        <span className={cn('text-[13px] tabular-nums', quiet)}>{sharePercent(Number(split[id] || 0), net)}%</span>
                      </span>
                      <span className="relative w-40">
                        <span className={cn('absolute left-3 top-1/2 -translate-y-1/2 text-[13px]', quiet)}>J$</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Amount for ${carById.get(id)?.plate || id}`}
                          value={split[id] || ''}
                          onChange={(e) => setSplit((s) => ({ ...s, [id]: e.target.value }))}
                          className={cn(hub.input, 'pl-9 text-right tabular-nums')}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p
                className={cn('mt-3 flex items-center gap-2 text-[15px] font-medium', splitOk ? 'text-[#047857] dark:text-emerald-300' : 'text-[#be123c] dark:text-rose-300')}
                role="status"
              >
                {splitOk ? <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden /> : <AlertCircle className="h-[18px] w-[18px]" aria-hidden />}
                {splitOk ? `Adds up to ${jd(net)}` : `Adds up to ${jd(splitSum)} · it must be ${jd(net)}`}
              </p>
            </div>

            {can('expenses.pay') ? (
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
                <input type="checkbox" className="h-5 w-5 accent-[#4f46e5]" checked={alreadyPaid} onChange={(e) => setAlreadyPaid(e.target.checked)} />
                <span className={cn('text-[15px]', ink)}>Already paid. Approve it and record the payment now.</span>
              </label>
            ) : null}
            {saveError ? <FailStrip>{saveError}</FailStrip> : null}
          </div>
        )}
      </MoneyDialog>

      <DiscardChangesPopup
        open={askDiscard}
        onKeep={() => setAskDiscard(false)}
        onDiscard={() => {
          setAskDiscard(false);
          onClose();
        }}
      />
    </>
  );
}
