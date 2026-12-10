/**
 * New expense (Stitch Screens 12, 13, 14). Two steps: Details, then Cars.
 * Buttons: Save as draft / Submit for approval. "Already paid" (old "Paid now") stays as a tick
 * inside Submit for people who may pay, so an already-paid bill can still be recorded in one go.
 * Categories = the real Hub list minus Fuel and Tolls (those come only from the Fuel and Toll pages).
 */
import React from 'react';
import { Check, CheckCircle2, ChevronDown, Loader2, Search, Store, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions } from '../../../../hooks/usePermissions';
import {
  useCreateExpenseDocument,
  useExpenseHubCategories,
  useExpenseHubVendors,
  useRequestExpenseVendor,
} from '../../../../hooks/useExpenseHub';
import type { ExpenseVendor } from '../../../../types/expenseHub';
import { bf, jmd } from '../bfUi';
import { CloseButton, HubDialog, PlateBox, Segmented, StepBar, hub } from './hubParts';
import { PAY_METHODS } from './ExpenseDetailPanel';
import { evenSplit, newExpenseCategories, PARISHES, round2, sharePercent, todayYmd } from './hubUi';
import { useHubCars } from './hubData';
import { ReceiptUpload, type ReceiptItem } from './ReceiptUpload';

/** Screen 14 — ask Roam to add a vendor (uses the existing vendor request). */
export function VendorRequestDialog({
  onClose,
  onRequested,
}: {
  onClose: () => void;
  onRequested: (vendor: ExpenseVendor) => void;
}) {
  const requestVendor = useRequestExpenseVendor();
  const categoriesQuery = useExpenseHubCategories();
  const [name, setName] = React.useState('');
  const [parish, setParish] = React.useState<string>('Kingston');
  const [phone, setPhone] = React.useState('');
  const [sells, setSells] = React.useState('');
  const categories = (categoriesQuery.data?.items || []).filter((c) => c.isActive !== false);

  const send = async () => {
    if (!name.trim()) return;
    try {
      const res = await requestVendor.mutateAsync({
        name: name.trim(),
        categoryDefault: sells || undefined,
        notes: [`Parish: ${parish}`, phone.trim() ? `Phone: ${phone.trim()}` : ''].filter(Boolean).join(' · '),
      });
      toast.success(res.data.status === 'pending' ? 'Sent to Roam. You can use this vendor now.' : 'This vendor is already on the list.');
      onRequested(res.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send the request');
    }
  };

  const select = `${hub.input} appearance-none pr-10`;
  return (
    <HubDialog labelledBy="hub-vendor-title" onClose={onClose} busy={requestVendor.isPending} width="max-w-[560px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.indigo}`}>
          <Store className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={requestVendor.isPending} />
      </div>
      <h2 id="hub-vendor-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>Ask Roam to add a vendor</h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>
        Tell us who they are. We&apos;ll add them for everyone in Jamaica, usually within a day. You can save your expense as
        a draft meanwhile.
      </p>
      <label htmlFor="hub-vendor-name" className={`${hub.fieldLabel} mt-6`}>Business name</label>
      <input id="hub-vendor-name" value={name} onChange={(e) => setName(e.target.value)} className={hub.input} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
        <div>
          <label htmlFor="hub-vendor-parish" className={hub.fieldLabel}>Parish</label>
          <div className="relative">
            <select id="hub-vendor-parish" value={parish} onChange={(e) => setParish(e.target.value)} className={select}>
              {PARISHES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
          </div>
        </div>
        <div>
          <label htmlFor="hub-vendor-phone" className={hub.fieldLabel}>Phone (optional)</label>
          <input id="hub-vendor-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={hub.input} />
        </div>
      </div>
      <label htmlFor="hub-vendor-sells" className={`${hub.fieldLabel} mt-5`}>What do they sell?</label>
      <div className="relative">
        <select id="hub-vendor-sells" value={sells} onChange={(e) => setSells(e.target.value)} className={select}>
          <option value="">Pick one</option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
        <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={requestVendor.isPending}>Cancel</button>
        <button type="button" className={`${bf.btnPrimary} px-7`} onClick={send} disabled={!name.trim() || requestVendor.isPending}>
          {requestVendor.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          Send request
        </button>
      </div>
    </HubDialog>
  );
}

export function VendorPicker({
  vendors,
  loading,
  failed,
  value,
  onChange,
}: {
  vendors: ExpenseVendor[];
  loading: boolean;
  failed: boolean;
  value: ExpenseVendor | null;
  onChange: (v: ExpenseVendor | null) => void;
}) {
  const [text, setText] = React.useState(value?.name || '');
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => setText(value?.name || ''), [value]);
  const needle = text.trim().toLowerCase();
  const matches = vendors
    .filter((v) => v.isActive !== false && v.status !== 'rejected')
    .filter((v) => !needle || v.name.toLowerCase().includes(needle))
    .slice(0, 8);
  return (
    <div className="relative">
      <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
      <input
        id="hub-exp-vendor"
        role="combobox"
        aria-expanded={open}
        aria-controls="hub-exp-vendor-list"
        autoComplete="off"
        value={text}
        placeholder={loading ? 'Loading vendors…' : 'Search vendors'}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (value && e.target.value !== value.name) onChange(null);
        }}
        className={`${hub.input} pl-11 pr-10`}
      />
      <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
      {open && !loading ? (
        <ul id="hub-exp-vendor-list" role="listbox" className={`${bf.card} absolute z-10 mt-1 w-full max-h-64 overflow-y-auto py-1`}>
          {failed ? <li className={`px-4 py-3 ${bf.small} ${bf.red}`}>Vendors could not be loaded.</li> : null}
          {!failed && matches.length === 0 ? <li className={`px-4 py-3 ${bf.small} ${bf.muted}`}>No vendor with that name.</li> : null}
          {matches.map((v) => (
            <li key={v.id} role="option" aria-selected={value?.id === v.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(v);
                  setText(v.name);
                  setOpen(false);
                }}
                className={`w-full min-h-[44px] px-4 text-left ${bf.body} ${bf.text} hover:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a] flex items-center justify-between gap-2`}
              >
                {v.name}
                {v.status === 'pending' ? <span className={`${bf.small} text-[#92400e] dark:text-[#fcd34d]`}>Waiting for Roam</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function NewExpenseWizard({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { can } = usePermissions();
  const createDoc = useCreateExpenseDocument();
  const vendorsQuery = useExpenseHubVendors();
  const categoriesQuery = useExpenseHubCategories();
  const carsQuery = useHubCars();

  const [step, setStep] = React.useState<1 | 2>(1);
  const [description, setDescription] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [vendor, setVendor] = React.useState<ExpenseVendor | null>(null);
  const [vendorAsk, setVendorAsk] = React.useState(false);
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

  const categories = newExpenseCategories(categoriesQuery.data?.items || []);
  React.useEffect(() => {
    if (!category && categories.length) {
      setCategory((categories.find((c) => /^maint/i.test(c.value)) || categories[0]).value);
    }
  }, [category, categories]);

  const gross = Number(amount || 0);
  const taxN = Number(tax || 0);
  const net = round2(gross - taxN);
  const uploading = receipts.some((r) => r.status === 'uploading');
  const detailsProblem = !description.trim()
    ? 'Say what it was for.'
    : !category
      ? 'Pick a category.'
      : !/^\d{4}-\d{2}-\d{2}$/.test(incurredDate)
        ? 'Pick the date of the bill.'
        : !(gross > 0)
          ? 'Enter the amount.'
          : taxN < 0 || !(net > 0)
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
      toast.error(detailsProblem || `The split must add up to ${jmd(net, true)}.`);
      return;
    }
    const paidNow = mode === 'submit' && alreadyPaid && can('expenses.pay');
    try {
      await createDoc.mutateAsync({
        description: description.trim(),
        category,
        vendorId: vendor?.id,
        vendorName: vendor?.name,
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
      toast.error(e instanceof Error ? e.message : 'Could not save this expense');
    }
  };

  const saving = createDoc.isPending;
  const cars = carsQuery.data || [];
  const needle = carSearch.trim().toLowerCase();
  const shownCars = needle ? cars.filter((c) => `${c.plate} ${c.name}`.toLowerCase().includes(needle)) : cars;
  const carById = new Map(cars.map((c) => [c.id, c]));
  const select = `${hub.input} appearance-none pr-10`;

  return (
    <>
      <HubDialog labelledBy="hub-new-title" onClose={onClose} busy={saving || vendorAsk} width="max-w-[900px]">
        <div className="flex items-center justify-between gap-4">
          <StepBar step={step} label={step === 1 ? 'Details' : 'Cars'} />
          <CloseButton onClick={onClose} disabled={saving} />
        </div>
        <h2 id="hub-new-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-5`}>New expense</h2>

        {step === 1 ? (
          <div className="mt-5 space-y-5">
            <div>
              <label htmlFor="hub-exp-what" className={hub.fieldLabel}>What was it for?</label>
              <input id="hub-exp-what" value={description} onChange={(e) => setDescription(e.target.value)} className={hub.input} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="hub-exp-category" className={hub.fieldLabel}>Category</label>
                <div className="relative">
                  <select id="hub-exp-category" value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
                    {categoriesQuery.isLoading ? <option value="">Loading…</option> : null}
                    {categories.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                  <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
                </div>
                <p className={`${bf.small} ${bf.muted} mt-2`}>Fuel and tolls are added on the Fuel and Toll pages.</p>
              </div>
              <div>
                <label htmlFor="hub-exp-vendor" className={hub.fieldLabel}>Vendor</label>
                <VendorPicker
                  vendors={vendorsQuery.data?.items || []}
                  loading={vendorsQuery.isLoading}
                  failed={vendorsQuery.isError}
                  value={vendor}
                  onChange={setVendor}
                />
                {can('expenses.create') ? (
                  <button type="button" className={`${bf.btn} mt-2`} onClick={() => setVendorAsk(true)}>
                    Vendor not listed?
                  </button>
                ) : null}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="hub-exp-date" className={hub.fieldLabel}>Date of the bill</label>
                <input id="hub-exp-date" type="date" value={incurredDate} onChange={(e) => setIncurredDate(e.target.value)} className={hub.input} />
              </div>
              <div>
                <label htmlFor="hub-exp-due" className={hub.fieldLabel}>Due date</label>
                <input id="hub-exp-due" type="date" value={dueDate} min={incurredDate} onChange={(e) => setDueDate(e.target.value)} className={hub.input} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label htmlFor="hub-exp-amount" className={hub.fieldLabel}>Amount</label>
                <div className="relative">
                  <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
                  <input
                    id="hub-exp-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className={`${hub.input} pl-11 tabular-nums`}
                  />
                </div>
                <label htmlFor="hub-exp-gct" className={`${bf.small} ${bf.muted} block mt-3 mb-1`}>GCT in this amount (optional)</label>
                <input
                  id="hub-exp-gct"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={tax}
                  onChange={(e) => setTax(e.target.value)}
                  className={`${hub.input} tabular-nums`}
                />
              </div>
              <div>
                <p className={hub.fieldLabel}>How will it be paid?</p>
                <Segmented label="How will it be paid?" value={method} options={PAY_METHODS} onChange={setMethod} />
              </div>
            </div>
            <div>
              <p className={hub.fieldLabel}>Receipt</p>
              <ReceiptUpload items={receipts} onChange={setReceipts} />
            </div>
            <div>
              <label htmlFor="hub-exp-notes" className={hub.fieldLabel}>Notes (optional)</label>
              <textarea
                id="hub-exp-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add internal reference, PO number, or mechanic notes..."
                className={`${hub.input} py-3`}
              />
            </div>
            {detailsProblem && (description || amount) ? <p className={`${bf.small} ${bf.muted}`}>{detailsProblem}</p> : null}
            <div className={`pt-5 border-t ${bf.divider} flex flex-col-reverse sm:flex-row justify-end gap-3`}>
              <button type="button" className={`${bf.btn} sm:min-h-[44px] px-6`} onClick={onClose} disabled={saving}>Cancel</button>
              <button
                type="button"
                className={`${bf.btnPrimary} px-6`}
                disabled={Boolean(detailsProblem)}
                onClick={() => {
                  pickCars(carIds);
                  setStep(2);
                }}
              >
                Next: choose cars
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <p className={`rounded-xl border border-[#c7c4d8] bg-[#f7f9fb] px-5 py-4 text-[16px] ${bf.text} dark:bg-[#0b0b14] dark:border-[#2a2a35]`}>
              {description.trim()}
              {vendor ? ` · ${vendor.name}` : ''} · <span className="font-semibold tabular-nums">{jmd(net, true)}</span>
            </p>
            <div>
              <p className={`text-[16px] font-medium ${bf.text}`}>Which car is this for?</p>
              {cars.length > 8 ? (
                <label className="relative block mt-3">
                  <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
                  <input
                    value={carSearch}
                    onChange={(e) => setCarSearch(e.target.value)}
                    placeholder="Find a car"
                    aria-label="Find a car"
                    className={`${hub.input} pl-11`}
                  />
                </label>
              ) : null}
              {carsQuery.isLoading ? (
                <div className="mt-3 space-y-3" aria-hidden>
                  {[0, 1, 2].map((i) => <div key={i} className={`${bf.skeleton} h-16 w-full`} />)}
                </div>
              ) : carsQuery.isError ? (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className={`${bf.body} ${bf.red}`}>Couldn&apos;t load your cars.</p>
                  <button type="button" className={bf.btn} onClick={() => void carsQuery.refetch()}>Try again</button>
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
                        className={`w-full min-h-[64px] px-5 rounded-xl border flex items-center justify-between gap-4 text-left transition-colors ${
                          on ? 'border-[#4f46e5] bg-[#e2dfff]/50 dark:bg-[#1e1b4b]' : 'border-[#c7c4d8] bg-[#ffffff] hover:bg-[#f7f9fb] dark:bg-[#16161f] dark:border-[#2a2a35]'
                        }`}
                      >
                        <span className="flex items-center gap-4 min-w-0">
                          <PlateBox plate={c.plate} />
                          <span className={`text-[16px] ${bf.text} truncate`}>{c.name}</span>
                        </span>
                        <span className={`w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0 ${on ? 'bg-[#4f46e5] border-[#4f46e5]' : 'border-[#c7c4d8]'}`} aria-hidden>
                          {on ? <Check className="w-4 h-4 text-[#ffffff]" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <button type="button" aria-pressed={carIds.length === 0} className={`${bf.btn} mt-4`} onClick={() => pickCars([])}>
                Not for a car (office or company bill)
              </button>
            </div>

            <div>
              <p className={`text-[16px] font-medium ${bf.text}`}>Split</p>
              {carIds.length === 0 ? (
                <p className={`mt-3 ${bf.body} ${bf.muted}`}>Not for a car (office or company bill) · {jmd(net, true)}</p>
              ) : carIds.length === 1 ? (
                <p className={`mt-3 rounded-xl border border-[#c7c4d8] px-5 py-4 text-[16px] ${bf.text} tabular-nums dark:border-[#2a2a35]`}>
                  {carById.get(carIds[0])?.plate || carIds[0]} · {jmd(net, true)} (100%)
                </p>
              ) : (
                <div className="mt-3 rounded-xl border border-[#c7c4d8] divide-y divide-[#c7c4d8] dark:border-[#2a2a35] dark:divide-[#2a2a35]">
                  {carIds.map((id) => (
                    <div key={id} className="px-5 py-3 flex items-center justify-between gap-4">
                      <span className="flex items-center gap-3">
                        <PlateBox plate={carById.get(id)?.plate || id} />
                        <span className={`${bf.small} ${bf.muted} tabular-nums`}>{sharePercent(Number(split[id] || 0), net)}%</span>
                      </span>
                      <span className="relative w-44">
                        <span className={`absolute left-3 top-1/2 -translate-y-1/2 ${bf.muted} ${bf.small}`}>J$</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Amount for ${carById.get(id)?.plate || id}`}
                          value={split[id] || ''}
                          onChange={(e) => setSplit((s) => ({ ...s, [id]: e.target.value }))}
                          className={`${hub.input} pl-9 text-right tabular-nums`}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className={`mt-3 flex items-center gap-2 ${bf.body} ${splitOk ? bf.green : bf.red}`} role="status">
                {splitOk ? <CheckCircle2 className="w-[18px] h-[18px]" aria-hidden /> : <AlertCircle className="w-[18px] h-[18px]" aria-hidden />}
                {splitOk ? `Adds up to ${jmd(net, true)}` : `Adds up to ${jmd(splitSum, true)} · it must be ${jmd(net, true)}`}
              </p>
            </div>

            {can('expenses.pay') ? (
              <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
                <input type="checkbox" className="w-5 h-5 accent-[#4f46e5]" checked={alreadyPaid} onChange={(e) => setAlreadyPaid(e.target.checked)} />
                <span className={`${bf.body} ${bf.text}`}>Already paid. Approve it and record the payment now.</span>
              </label>
            ) : null}

            <div className={`pt-5 border-t ${bf.divider} flex flex-col-reverse sm:flex-row justify-end gap-3`}>
              <button type="button" className={`${bf.btn} sm:min-h-[44px] px-6`} onClick={() => setStep(1)} disabled={saving}>Back</button>
              <button type="button" className={`${bf.btn} sm:min-h-[44px] px-6`} onClick={() => void save('draft')} disabled={saving || !splitOk}>
                Save as draft
              </button>
              <button type="button" className={`${bf.btnPrimary} px-6`} onClick={() => void save('submit')} disabled={saving || !splitOk}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
                {alreadyPaid && can('expenses.pay') ? 'Submit as paid' : 'Submit for approval'}
              </button>
            </div>
          </div>
        )}
      </HubDialog>

      {vendorAsk ? (
        <VendorRequestDialog
          onClose={() => setVendorAsk(false)}
          onRequested={(v) => {
            setVendor(v);
            setVendorAsk(false);
          }}
        />
      ) : null}
    </>
  );
}
