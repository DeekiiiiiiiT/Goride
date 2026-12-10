/**
 * New recurring bill (Stitch Screens 16, 17). Step 1 the bill, step 2 cars and preview.
 * Same server path as before: /rules/preview checks the cars, then /rules creates the bill.
 * "For all cars together" splits the amount across the cars (exact cents per car);
 * Permits › Fitness keeps the Jamaica fitness table step.
 */
import React from 'react';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useCreateExpenseRule, useExpenseHubCategories, useExpenseHubVendors } from '../../../../hooks/useExpenseHub';
import { expenseHubService } from '../../../../services/expenseHubService';
import type { ExpenseBulkPreview, ExpensePermitType } from '../../../../types/expenseHub';
import { useFleetTimezone } from '../../../../utils/timezoneDisplay';
import type { FitnessTierId } from '../../../../utils/jamaicaFitnessMatrix';
import { FitnessBucketAssign, type FitnessVehiclePlan } from '../../expense-hub/FitnessBucketAssign';
import { bf, dayLabel, jmd } from '../bfUi';
import { CloseButton, HubDialog, PlateBox, Segmented, StepBar, hub } from './hubParts';
import { evenSplit, nextDueDates, round2, todayYmd } from './hubUi';
import { useHubCars } from './hubData';

export const FREQ_OPTIONS: Array<[string, string]> = [
  ['monthly', 'Every month'],
  ['quarterly', 'Every 3 months'],
  ['annually', 'Every year'],
];

/** "every month" / "a month" wording for a cadence. */
export function freqWords(frequency: string): { every: string; per: string; perCar: string } {
  switch (String(frequency || '').toLowerCase()) {
    case 'daily':
      return { every: 'every day', per: 'a day', perCar: 'per car every day' };
    case 'weekly':
      return { every: 'every week', per: 'a week', perCar: 'per car every week' };
    case 'quarterly':
      return { every: 'every 3 months', per: 'every 3 months', perCar: 'per car every 3 months' };
    case 'annually':
    case 'yearly':
      return { every: 'every year', per: 'a year', perCar: 'per car every year' };
    case 'one_time':
      return { every: 'once', per: 'once', perCar: 'per car, once' };
    default:
      return { every: 'every month', per: 'a month', perCar: 'per car every month' };
  }
}

function withYear(ymd: string): string {
  return `${dayLabel(ymd)} ${ymd.slice(0, 4)}`;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center justify-between gap-4 min-h-[56px] px-5 rounded-xl bg-[#f2f4f6] border border-[#c7c4d8] cursor-pointer dark:bg-[#1f1f2a] dark:border-[#2a2a35]">
      <span className={`text-[16px] ${bf.text}`}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${on ? 'bg-[#4f46e5]' : 'bg-[#c7c4d8] dark:bg-[#2a2a35]'}`}
      >
        <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-[#ffffff] shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  );
}

export function RecurringBillWizard({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const createRule = useCreateExpenseRule();
  const vendorsQuery = useExpenseHubVendors();
  const categoriesQuery = useExpenseHubCategories();
  const carsQuery = useHubCars();
  const timeZone = useFleetTimezone();

  const [step, setStep] = React.useState<1 | 2>(1);
  const [name, setName] = React.useState('');
  const [category, setCategory] = React.useState('Insurance');
  const [permitType, setPermitType] = React.useState<ExpensePermitType>('other');
  const [vendorId, setVendorId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [together, setTogether] = React.useState(true);
  const [frequency, setFrequency] = React.useState('monthly');
  const [startDate, setStartDate] = React.useState(todayYmd());
  const [endDate, setEndDate] = React.useState('');
  const [autoRenew, setAutoRenew] = React.useState(false);
  const [description, setDescription] = React.useState('');
  const [carIds, setCarIds] = React.useState<string[]>([]);
  const [fitnessPlans, setFitnessPlans] = React.useState<FitnessVehiclePlan[]>([]);
  const [tierOverrides, setTierOverrides] = React.useState<Record<string, FitnessTierId>>({});
  const [preview, setPreview] = React.useState<ExpenseBulkPreview | null>(null);
  const [previewing, setPreviewing] = React.useState(false);
  const [previewError, setPreviewError] = React.useState('');

  const isFitness = category === 'Permits' && permitType === 'fitness';
  const amountN = Number(amount);
  const categoryVendors = (vendorsQuery.data?.items || [])
    .filter((v) => v.categoryDefault === category && v.isActive !== false)
    .sort((a, b) => a.name.localeCompare(b.name));
  const vendor = categoryVendors.find((v) => v.id === vendorId);
  const datesOk = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && (isFitness || !endDate || endDate >= startDate);
  const billProblem = !name.trim()
    ? 'Give the bill a name.'
    : !isFitness && !(amountN > 0)
      ? 'Enter the amount.'
      : !datesOk
        ? 'The end date must be after the start date.'
        : '';

  React.useEffect(() => {
    if (vendorId && !categoryVendors.some((v) => v.id === vendorId)) setVendorId('');
  }, [categoryVendors, vendorId]);
  React.useEffect(() => {
    if (category !== 'Permits') setPermitType('other');
  }, [category]);
  React.useEffect(() => {
    if (!isFitness) return;
    setAutoRenew(true);
    setFrequency('annually');
    const ita = categoryVendors.find((v) => /island\s*traffic|ita/i.test(v.name));
    if (ita) setVendorId(ita.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFitness]);

  /** Per-car amounts: split the total, or the same amount on every car. */
  const perCar: Record<string, number> = React.useMemo(() => {
    if (isFitness) return {};
    if (together) return evenSplit(amountN, carIds);
    return Object.fromEntries(carIds.map((id) => [id, round2(amountN)]));
  }, [isFitness, together, amountN, carIds]);
  const billTotal = isFitness
    ? round2(fitnessPlans.filter((p) => carIds.includes(p.vehicleId)).reduce((s, p) => s + p.tier.fee, 0))
    : round2(carIds.reduce((s, id) => s + (perCar[id] || 0), 0));
  const fitnessBase = React.useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of fitnessPlans) counts.set(p.tier.fee, (counts.get(p.tier.fee) || 0) + 1);
    let best = 4500;
    let n = 0;
    for (const [fee, c] of counts) if (c > n) [best, n] = [fee, c];
    return best;
  }, [fitnessPlans]);

  const body = React.useCallback(() => {
    const base = {
      startDate,
      startTime: '00:00',
      endTime: '23:59',
      timeZone,
      vehicleIds: carIds,
    };
    if (isFitness) {
      return {
        ...base,
        amount: fitnessBase,
        frequency: 'annually',
        permitType: 'fitness' as const,
        overrides: fitnessPlans.filter((p) => carIds.includes(p.vehicleId)).map((p) => p.override),
      };
    }
    const first = carIds.length ? perCar[carIds[0]] : round2(amountN);
    return {
      ...base,
      amount: first,
      frequency,
      endDate: endDate || undefined,
      overrides: together ? carIds.map((id) => ({ vehicleId: id, amount: perCar[id] })) : [],
    };
  }, [startDate, timeZone, carIds, isFitness, fitnessBase, fitnessPlans, perCar, amountN, frequency, endDate, together]);

  // The server checks the chosen cars before anything is created (same as the old "Preview impact").
  React.useEffect(() => {
    setPreview(null);
    setPreviewError('');
    if (step !== 2 || carIds.length === 0 || billProblem) return;
    let live = true;
    const t = setTimeout(() => {
      setPreviewing(true);
      expenseHubService
        .previewRule(body())
        .then((p) => live && setPreview(p))
        .catch((e: unknown) => live && setPreviewError(e instanceof Error ? e.message : 'Could not check these cars'))
        .finally(() => live && setPreviewing(false));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [step, carIds, billProblem, body]);

  const create = async () => {
    if (!preview) return;
    const b = body();
    const included = new Set(preview.includedVehicleIds);
    // "All cars together": the whole bill is shared by the cars that can take it, so a left-out
    // car's share moves to the others instead of disappearing.
    const keptSplit = !isFitness && together ? evenSplit(amountN, preview.includedVehicleIds) : null;
    const overrides = keptSplit
      ? preview.includedVehicleIds.map((id) => ({ vehicleId: id, amount: keptSplit[id] }))
      : (b.overrides as Array<{ vehicleId: string }>).filter((o) => included.has(o.vehicleId));
    try {
      const res = await createRule.mutateAsync({
        ...b,
        ...(keptSplit && preview.includedVehicleIds.length ? { amount: keptSplit[preview.includedVehicleIds[0]] } : {}),
        name: name.trim(),
        category,
        permitType: category === 'Permits' ? permitType : undefined,
        vendorId: vendor?.id,
        vendorName: vendor?.name,
        currency: 'JMD',
        autoRenew,
        description: description.trim() || undefined,
        vehicleIds: preview.includedVehicleIds,
        overrides,
      });
      toast.success(`Recurring bill added for ${res.assignments.length} car${res.assignments.length === 1 ? '' : 's'}`);
      onCreated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the recurring bill');
    }
  };

  const saving = createRule.isPending;
  const words = freqWords(isFitness ? 'annually' : frequency);
  const upcoming = nextDueDates(startDate, isFitness ? 'annually' : frequency, 3, todayYmd(), endDate || undefined);
  const cars = carsQuery.data || [];
  const select = `${hub.input} appearance-none pr-10`;
  const excluded = preview ? preview.excludedVehicleIds.length : 0;

  return (
    <HubDialog labelledBy="hub-bill-title" onClose={onClose} busy={saving} width="max-w-[900px]">
      <div className="flex items-center justify-between gap-4">
        <StepBar step={step} label={step === 1 ? 'The bill' : 'Cars and preview'} />
        <CloseButton onClick={onClose} disabled={saving} />
      </div>
      <h2 id="hub-bill-title" className={`${bf.text} text-[26px] leading-[34px] font-semibold mt-5`}>New recurring bill</h2>

      {step === 1 ? (
        <div className="mt-5 space-y-5">
          <div>
            <label htmlFor="hub-bill-name" className={hub.fieldLabel}>Name</label>
            <input id="hub-bill-name" value={name} onChange={(e) => setName(e.target.value)} className={hub.input} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="hub-bill-vendor" className={hub.fieldLabel}>Vendor</label>
              <div className="relative">
                <select id="hub-bill-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={select}>
                  <option value="">{vendorsQuery.isLoading ? 'Loading vendors…' : 'No vendor'}</option>
                  {categoryVendors.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
                <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
              </div>
              {vendorsQuery.isError ? <p className={`${bf.small} ${bf.red} mt-2`}>Vendors could not be loaded.</p> : null}
            </div>
            <div>
              <label htmlFor="hub-bill-category" className={hub.fieldLabel}>Category</label>
              <div className="relative">
                <select id="hub-bill-category" value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
                  {(categoriesQuery.data?.items || [])
                    .filter((c) => c.isActive !== false)
                    .map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                </select>
                <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
              </div>
            </div>
          </div>
          {category === 'Permits' ? (
            <div>
              <label htmlFor="hub-bill-permit" className={hub.fieldLabel}>Permit type</label>
              <div className="relative">
                <select id="hub-bill-permit" value={permitType} onChange={(e) => setPermitType(e.target.value as ExpensePermitType)} className={select}>
                  <option value="fitness">Fitness (Jamaica table)</option>
                  <option value="registration">Registration</option>
                  <option value="other">Other permit or licence</option>
                </select>
                <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
              </div>
              {isFitness ? (
                <p className={`${bf.small} ${bf.muted} mt-2`}>
                  The fee and how long it lasts (1, 3 or 5 years) come from the Jamaica fitness table for each car.
                </p>
              ) : null}
            </div>
          ) : null}
          {!isFitness ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="hub-bill-amount" className={hub.fieldLabel}>Amount</label>
                  <div className="relative">
                    <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
                    <input
                      id="hub-bill-amount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className={`${hub.input} pl-11 tabular-nums`}
                    />
                  </div>
                </div>
                <div>
                  <p className={hub.fieldLabel}>Applies to</p>
                  <Segmented
                    label="Applies to"
                    value={together ? 'together' : 'each'}
                    options={[
                      ['together', 'For all cars together'],
                      ['each', 'Per car'],
                    ]}
                    onChange={(v) => setTogether(v === 'together')}
                  />
                </div>
              </div>
              <div>
                <p className={hub.fieldLabel}>How often</p>
                <Segmented label="How often" value={frequency} options={FREQ_OPTIONS} onChange={setFrequency} />
              </div>
            </>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="hub-bill-start" className={hub.fieldLabel}>Starts</label>
              <input id="hub-bill-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={hub.input} />
            </div>
            {!isFitness ? (
              <div>
                <label htmlFor="hub-bill-end" className={hub.fieldLabel}>Ends</label>
                <input id="hub-bill-end" type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} className={hub.input} />
              </div>
            ) : null}
          </div>
          <Toggle on={autoRenew} onChange={setAutoRenew} label="Renew automatically when it ends" />
          <div>
            <label htmlFor="hub-bill-notes" className={hub.fieldLabel}>Notes (optional)</label>
            <textarea id="hub-bill-notes" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={`${hub.input} py-3`} />
          </div>
          {billProblem && (name || amount) ? <p className={`${bf.small} ${bf.muted}`}>{billProblem}</p> : null}
          <div className={`pt-5 border-t ${bf.divider} flex flex-col-reverse sm:flex-row justify-end gap-3`}>
            <button type="button" className={`${bf.btn} sm:min-h-[44px] px-6`} onClick={onClose} disabled={saving}>Cancel</button>
            <button type="button" className={`${bf.btnPrimary} px-6`} disabled={Boolean(billProblem)} onClick={() => setStep(2)}>
              Next: choose cars
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          <p className={`rounded-xl border border-[#c7c4d8] bg-[#f7f9fb] px-5 py-4 text-[16px] ${bf.text} dark:bg-[#0b0b14] dark:border-[#2a2a35]`}>
            {name.trim()}
            {vendor ? ` · ${vendor.name}` : ''} ·{' '}
            {isFitness ? (
              <span className="font-semibold">fee from the fitness table</span>
            ) : (
              <>
                <span className="font-semibold tabular-nums">{jmd(amountN, true)}</span> {together ? words.every : words.perCar}
              </>
            )}
          </p>

          <div>
            <p className={`text-[16px] font-medium ${bf.text}`}>Which cars?</p>
            {isFitness ? (
              <div className="mt-3">
                <FitnessBucketAssign
                  ruleStartDate={startDate}
                  startTime="00:00"
                  endTime="23:59"
                  selectedIds={carIds}
                  onChangeSelected={setCarIds}
                  tierOverrides={tierOverrides}
                  onTierOverride={(id, tierId) => {
                    setTierOverrides((prev) => {
                      const next = { ...prev };
                      if (tierId === 'none') delete next[id];
                      else next[id] = tierId;
                      return next;
                    });
                    if (tierId !== 'none' && !carIds.includes(id)) setCarIds((ids) => [...ids, id]);
                  }}
                  onPlansChange={setFitnessPlans}
                />
              </div>
            ) : carsQuery.isLoading ? (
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
                {cars.map((c) => {
                  const on = carIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCarIds((ids) => (ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id]))}
                      className={`w-full min-h-[64px] px-5 rounded-xl border flex items-center justify-between gap-4 text-left transition-colors ${
                        on ? 'border-[#4f46e5] bg-[#e2dfff]/50 dark:bg-[#1e1b4b]' : 'border-[#c7c4d8] bg-[#ffffff] hover:bg-[#f7f9fb] dark:bg-[#16161f] dark:border-[#2a2a35]'
                      }`}
                    >
                      <span className="flex items-center gap-4 min-w-0">
                        <span className={`w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0 ${on ? 'bg-[#4f46e5] border-[#4f46e5]' : 'border-[#c7c4d8]'}`} aria-hidden>
                          {on ? <Check className="w-4 h-4 text-[#ffffff]" /> : null}
                        </span>
                        <PlateBox plate={c.plate} />
                        <span className={`text-[16px] ${bf.text} truncate`}>{c.name}</span>
                      </span>
                      {on ? (
                        <span className={`${bf.body} ${bf.muted} tabular-nums whitespace-nowrap`}>
                          {jmd(perCar[c.id] || 0, true)} {words.per}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#c7c4d8] p-5 dark:border-[#2a2a35]">
            <p className={`text-[16px] font-medium ${bf.text}`}>Next 3 bills Roam will add</p>
            {upcoming.length === 0 ? (
              <p className={`mt-3 ${bf.body} ${bf.muted}`}>No bills fall between these dates.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
                {upcoming.map((d) => (
                  <li key={d} className={`py-2.5 flex items-center justify-between ${bf.body} ${bf.text}`}>
                    <span>{withYear(d)}</span>
                    <span className="tabular-nums">{jmd(billTotal, true)}</span>
                  </li>
                ))}
              </ul>
            )}
            {previewing ? (
              <p className={`mt-3 flex items-center gap-2 ${bf.small} ${bf.muted}`}>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Checking these cars…
              </p>
            ) : previewError ? (
              <p className={`mt-3 ${bf.small} ${bf.red}`} role="alert">{previewError}</p>
            ) : preview && excluded > 0 ? (
              <p className={`mt-3 ${bf.small} text-[#92400e] dark:text-[#fcd34d]`}>
                {excluded} car{excluded === 1 ? '' : 's'} can&apos;t take this bill and will be left out.
              </p>
            ) : carIds.length === 0 ? (
              <p className={`mt-3 ${bf.small} ${bf.muted}`}>Pick at least one car.</p>
            ) : null}
          </div>

          <div className={`pt-5 border-t ${bf.divider} flex flex-col-reverse sm:flex-row justify-end gap-3`}>
            <button type="button" className={`${bf.btn} sm:min-h-[44px] px-6`} onClick={() => setStep(1)} disabled={saving}>Back</button>
            <button
              type="button"
              className={`${bf.btnPrimary} px-6`}
              disabled={saving || !preview || preview.includedVehicleIds.length === 0}
              onClick={() => void create()}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
              Create recurring bill
            </button>
          </div>
        </div>
      )}
    </HubDialog>
  );
}
