/**
 * Expense Hub › Renewals. Insurance, registration, fitness, GPS, valuation: you pay once for one
 * car, it covers a stretch of time, and when it expires you pay again (often a new amount).
 * Each entry is one car + amount paid + covers from / expires on. Roam spreads the cost over the
 * days it covers (one-off bill cover period, FS-07) and warns before it expires.
 * Stored as an Expense Hub rule (frequency one_time, start = covers from, end = expires on).
 */
import React from 'react';
import { CalendarClock, ChevronDown, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  useBulkExpenseRuleAction,
  useCreateExpenseRule,
  useExpenseHubRules,
  useRenewExpenseRule,
  useUpdateExpenseRule,
} from '../../../../hooks/useExpenseHub';
import { useFleetTimezone } from '../../../../utils/timezoneDisplay';
import { ExpenseHubRuleDetail } from '../../expense-hub/ExpenseHubRuleDetail';
import { bf, dayLabel, jmd } from '../bfUi';
import { CloseButton, HubDialog, ListError, Pill, RowsSkeleton, Segmented, hub } from './hubParts';
import { daysUntil, todayYmd } from './hubUi';
import { useHubCars } from './hubData';
import { PAY_METHODS } from './ExpenseDetailPanel';

export type Renewal = NonNullable<ReturnType<typeof useExpenseHubRules>['data']>['items'][number];

type KindId = 'insurance' | 'registration' | 'fitness' | 'gps' | 'valuation' | 'other';

const KINDS: Array<{ id: KindId; label: string; category: string; name: string }> = [
  { id: 'insurance', label: 'Insurance', category: 'Insurance', name: 'Insurance' },
  { id: 'registration', label: 'Registration', category: 'Permits', name: 'Registration' },
  { id: 'fitness', label: 'Fitness', category: 'Permits', name: 'Fitness' },
  { id: 'gps', label: 'GPS', category: 'Security', name: 'GPS' },
  { id: 'valuation', label: 'Valuation', category: 'ValuationReport', name: 'Valuation' },
  { id: 'other', label: 'Other', category: 'Other', name: '' },
];

/** Days before expiry when Roam starts warning. */
export const WARN_DAYS = 30;

export function kindOf(r: Pick<Renewal, 'category' | 'name' | 'permitType'>): KindId {
  const cat = String(r.category || '').toLowerCase();
  const name = String(r.name || '').toLowerCase();
  if (cat === 'insurance') return 'insurance';
  if (cat === 'security' || /gps|tracker/.test(name)) return 'gps';
  if (cat === 'valuationreport' || /valuation/.test(name)) return 'valuation';
  if (cat === 'permits') {
    if (r.permitType === 'fitness' || r.permitType === 'registration') return r.permitType;
    return /fitness/.test(name) ? 'fitness' : 'registration';
  }
  return 'other';
}

function permitTypeOf(k: KindId): 'fitness' | 'registration' | undefined {
  return k === 'fitness' ? 'fitness' : k === 'registration' ? 'registration' : undefined;
}

function ymd10(v: unknown): string {
  return String(v || '').slice(0, 10);
}

/** The day before the same date a year later: 15 Oct 2026 → 14 Oct 2027. */
export function yearLater(from: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return '';
  const [y, m, d] = from.split('-').map(Number);
  const t = new Date(Date.UTC(y + 1, m - 1, d, 12));
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

function dayAfter(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10);
}

function withYear(day: string): string {
  return day ? `${dayLabel(day)} ${day.slice(0, 4)}` : '—';
}

export function coverOf(r: Renewal): { from: string; to: string } {
  return { from: ymd10(r.coverFrom || r.startDate), to: ymd10(r.coverTo || r.endDate) };
}

/** Key for "the same thing on the same car" (a renewal replaces the one before it). */
function lineKey(r: Renewal): string {
  const car = (r.vehicleIds || [])[0] || '';
  return `${car}|${kindOf(r)}|${kindOf(r) === 'other' ? String(r.name || '').toLowerCase().trim() : ''}`;
}

/** latest = still current (shown under Current); last = newest entry for this car and kind. */
export type RenewalState = { tone: 'green' | 'amber' | 'red' | 'grey'; label: string; latest: boolean; last: boolean };

/** Latest entry per car + kind; older ones were renewed. */
export function renewalStates(items: Renewal[], today = todayYmd()): Map<string, RenewalState> {
  const latestByKey = new Map<string, Renewal>();
  for (const r of items) {
    const k = lineKey(r);
    const cur = latestByKey.get(k);
    if (!cur || coverOf(r).from > coverOf(cur).from) latestByKey.set(k, r);
  }
  const out = new Map<string, RenewalState>();
  for (const r of items) {
    const latest = latestByKey.get(lineKey(r))?.id === r.id;
    const to = coverOf(r).to;
    if (!latest) {
      out.set(r.id, { tone: 'grey', label: 'Renewed', latest, last: latest });
      continue;
    }
    if (r.notRenewing) {
      out.set(r.id, { tone: 'grey', label: 'Not renewing', latest: false, last: true });
      continue;
    }
    if (!to) {
      out.set(r.id, { tone: 'amber', label: 'No expiry date', latest, last: latest });
      continue;
    }
    const left = daysUntil(to, today);
    if (left < 0) out.set(r.id, { tone: 'red', label: 'Expired', latest, last: latest });
    else if (left <= WARN_DAYS) out.set(r.id, { tone: 'amber', label: left === 0 ? 'Expires today' : `Expires in ${left} day${left === 1 ? '' : 's'}`, latest, last: latest });
    else out.set(r.id, { tone: 'green', label: 'Active', latest, last: latest });
  }
  return out;
}

const CHIP: Record<RenewalState['tone'], string> = {
  green: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]',
  amber: 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]',
  red: 'bg-[#ffdad6] text-[#93000a] dark:bg-[#3b1414] dark:text-[#ffb4ab]',
  grey: 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]',
};

function StateChip({ s }: { s: RenewalState }) {
  return <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[13px] font-medium ${CHIP[s.tone]}`}>{s.label}</span>;
}

type FormMode = { kind: 'new' } | { kind: 'renew'; from: Renewal } | { kind: 'edit'; rule: Renewal };

export function RenewalForm({ mode, onClose, onDone }: { mode: FormMode; onClose: () => void; onDone: () => void }) {
  const create = useCreateExpenseRule();
  const renew = useRenewExpenseRule();
  const update = useUpdateExpenseRule();
  const carsQuery = useHubCars();
  const timeZone = useFleetTimezone();
  const base = mode.kind === 'renew' ? mode.from : mode.kind === 'edit' ? mode.rule : null;
  const baseCover = base ? coverOf(base) : null;

  const startFrom = mode.kind === 'renew' && baseCover?.to ? dayAfter(baseCover.to) : mode.kind === 'edit' ? baseCover!.from : todayYmd();
  const [kind, setKind] = React.useState<KindId>(base ? kindOf(base) : 'insurance');
  const [name, setName] = React.useState(base ? String(base.name || '') : 'Insurance');
  const [car, setCar] = React.useState(base ? (base.vehicleIds || [])[0] || '' : '');
  const [vendor, setVendor] = React.useState(base ? String(base.vendorName || '') : '');
  const [amount, setAmount] = React.useState(mode.kind === 'edit' ? String(mode.rule.amountPaid ?? mode.rule.amount ?? '') : '');
  const [from, setFrom] = React.useState(startFrom);
  const [to, setTo] = React.useState(mode.kind === 'edit' ? baseCover!.to : yearLater(startFrom));
  const [toTouched, setToTouched] = React.useState(mode.kind === 'edit');
  const [method, setMethod] = React.useState(base?.paymentMethod || 'Bank Transfer');
  const [notes, setNotes] = React.useState(mode.kind === 'edit' ? String(mode.rule.description || '') : '');

  const busy = create.isPending || renew.isPending || update.isPending;
  const amountN = Number(amount);
  const dateOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const problem = !car
    ? 'Pick the car.'
    : !name.trim()
      ? 'Give it a name.'
      : !(amountN > 0)
        ? 'Enter the amount you paid.'
        : !dateOk(from) || !dateOk(to)
          ? 'Enter both dates.'
          : to < from
            ? 'It must expire after it starts.'
            : '';

  const pickKind = (k: KindId) => {
    const prev = KINDS.find((x) => x.id === kind)!;
    setKind(k);
    if (!name.trim() || name === prev.name) setName(KINDS.find((x) => x.id === k)!.name);
  };
  const changeFrom = (d: string) => {
    setFrom(d);
    if (!toTouched) setTo(yearLater(d));
  };

  const save = async () => {
    if (problem) return toast.error(problem);
    const k = KINDS.find((x) => x.id === kind)!;
    try {
      if (mode.kind === 'renew') {
        await renew.mutateAsync({
          id: mode.from.id,
          amount: amountN,
          startDate: from,
          endDate: to,
          vendorName: vendor.trim(),
          paymentMethod: method,
          description: notes.trim(),
        });
        toast.success('Renewed');
      } else if (mode.kind === 'edit') {
        await update.mutateAsync({
          id: mode.rule.id,
          renewal: true,
          name: name.trim(),
          category: k.category,
          permitType: permitTypeOf(kind),
          vendorName: vendor.trim(),
          amount: amountN,
          frequency: 'one_time',
          autoRenew: false,
          startDate: from,
          endDate: to,
          description: notes.trim(),
          paymentMethod: method,
        });
        toast.success('Saved');
      } else {
        await create.mutateAsync({
          name: name.trim(),
          category: k.category,
          permitType: permitTypeOf(kind),
          vendorName: vendor.trim() || undefined,
          amount: amountN,
          currency: 'JMD',
          frequency: 'one_time',
          startDate: from,
          startTime: '00:00',
          endDate: to,
          endTime: '23:59',
          timeZone,
          autoRenew: false,
          description: notes.trim() || undefined,
          paymentMethod: method,
          vehicleIds: [car],
          overrides: [],
        });
        toast.success('Added');
      }
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    }
  };

  const cars = carsQuery.data || [];
  const select = `${hub.input} appearance-none pr-10`;
  const title = mode.kind === 'renew' ? `Renew ${base?.name}` : mode.kind === 'edit' ? `Edit ${base?.name}` : 'Add a renewal';
  const carLocked = mode.kind !== 'new';

  return (
    <HubDialog labelledBy="hub-renewal-title" onClose={onClose} busy={busy} width="max-w-[720px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.indigo}`}>
          <CalendarClock className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={busy} />
      </div>
      <h2 id="hub-renewal-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>{title}</h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>
        {mode.kind === 'renew'
          ? 'Enter what you paid this time. The one before stays in your history.'
          : 'What you paid for one car, and how long it covers. Roam spreads the cost over those days.'}
      </p>

      {mode.kind !== 'renew' ? (
        <div className="mt-6">
          <span className={hub.fieldLabel}>What is it</span>
          <Segmented label="What is it" value={kind} options={KINDS.map((k) => [k.id, k.label] as [KindId, string])} onChange={pickKind} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mt-5">
        <div>
          <label htmlFor="hub-renewal-car" className={hub.fieldLabel}>Car</label>
          <div className="relative">
            <select id="hub-renewal-car" value={car} disabled={carLocked} onChange={(e) => setCar(e.target.value)} className={select}>
              <option value="">{carsQuery.isLoading ? 'Loading cars…' : 'Pick a car'}</option>
              {cars.map((c) => (
                <option key={c.id} value={c.id}>{c.plate}{c.name ? ` · ${c.name}` : ''}</option>
              ))}
              {car && !cars.some((c) => c.id === car) ? <option value={car}>{car}</option> : null}
            </select>
            <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
          </div>
        </div>
        <div>
          <label htmlFor="hub-renewal-name" className={hub.fieldLabel}>Name</label>
          <input id="hub-renewal-name" value={name} disabled={mode.kind === 'renew'} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rideshare Comprehensive" className={hub.input} />
        </div>
        <div>
          <label htmlFor="hub-renewal-vendor" className={hub.fieldLabel}>Vendor (optional)</label>
          <input id="hub-renewal-vendor" value={vendor} maxLength={120} autoComplete="off" onChange={(e) => setVendor(e.target.value)} placeholder="e.g. AutoSmart Insurance" className={hub.input} />
        </div>
        <div>
          <label htmlFor="hub-renewal-amount" className={hub.fieldLabel}>Amount paid</label>
          <div className="relative">
            <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
            <input id="hub-renewal-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${hub.input} pl-11 tabular-nums`} />
          </div>
        </div>
        <div>
          <label htmlFor="hub-renewal-from" className={hub.fieldLabel}>Covers from</label>
          <input id="hub-renewal-from" type="date" value={from} onChange={(e) => changeFrom(e.target.value)} className={hub.input} />
        </div>
        <div>
          <label htmlFor="hub-renewal-to" className={hub.fieldLabel}>Expires on</label>
          <input
            id="hub-renewal-to"
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              setTo(e.target.value);
              setToTouched(true);
            }}
            className={hub.input}
          />
        </div>
      </div>

      <div className="mt-5">
        <span className={hub.fieldLabel}>How was it paid</span>
        <Segmented label="How was it paid" value={method} options={PAY_METHODS} onChange={setMethod} />
        {method === 'Own Money' ? (
          <p className={`${bf.small} ${bf.muted} mt-2`}>Counted as money you put into the business on the Statements.</p>
        ) : null}
      </div>

      <label htmlFor="hub-renewal-notes" className={`${hub.fieldLabel} mt-5`}>Notes (optional)</label>
      <input id="hub-renewal-notes" value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} placeholder="Policy number, certificate number…" className={hub.input} />

      {!problem ? (
        <p className={`${bf.small} ${bf.muted} mt-4`}>
          {jmd(amountN, true)} over {daysUntil(to, from) + 1} days · about <strong>{jmd((amountN / (daysUntil(to, from) + 1)) * 30.4, true)}</strong> a month.
        </p>
      ) : null}

      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`${bf.btnPrimary} px-7`} onClick={save} disabled={busy || Boolean(problem)} title={problem || undefined}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          {mode.kind === 'renew' ? 'Save renewal' : mode.kind === 'edit' ? 'Save' : 'Add'}
        </button>
      </div>
    </HubDialog>
  );
}

type Filter = 'current' | 'all';

export function RenewalsTab({ canManage, onAdd, onChanged }: { canManage: boolean; onAdd: () => void; onChanged: () => void }) {
  const rules = useExpenseHubRules();
  const carsQuery = useHubCars();
  const [filter, setFilter] = React.useState<Filter>('current');
  const [search, setSearch] = React.useState('');
  const [form, setForm] = React.useState<FormMode | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const bulk = useBulkExpenseRuleAction();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const setNotRenewing = async (r: Renewal, notRenewing: boolean) => {
    setBusyId(r.id);
    try {
      await bulk.mutateAsync({ id: r.id, action: 'not_renewing', notRenewing });
      toast.success(notRenewing ? `${r.name} moved to history` : `${r.name} is back in Current`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusyId(null);
    }
  };

  const items = rules.data?.items || [];
  const states = renewalStates(items);
  const plate = (id: string) => carsQuery.data?.find((c) => c.id === id)?.plate || id || 'No car';
  const needle = search.trim().toLowerCase();
  const shown = items
    .filter((r) => filter === 'all' || states.get(r.id)?.latest)
    .filter((r) => !needle || [r.name, r.vendorName, plate((r.vehicleIds || [])[0] || '')].some((v) => String(v || '').toLowerCase().includes(needle)));
  const byCar = new Map<string, Renewal[]>();
  for (const r of shown) {
    const k = (r.vehicleIds || [])[0] || '';
    byCar.set(k, [...(byCar.get(k) || []), r]);
  }
  const carKeys = [...byCar.keys()].sort((a, b) => plate(a).localeCompare(plate(b)));
  const detailRule = items.find((r) => r.id === detailId) || null;

  return (
    <div className="space-y-5">
      <p className={`text-[16px] ${bf.text}`}>
        Insurance, registration, fitness, GPS and other things you pay for a car that run out. Roam spreads each cost over the time it covers.
      </p>

      <section className={`${bf.card} overflow-hidden`}>
        <div className={`p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b ${bf.divider}`}>
          <label className="relative block md:w-[400px]">
            <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search car, name or vendor"
              aria-label="Search car, name or vendor"
              className={`${hub.input} pl-11`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Pill soft on={filter === 'current'} onClick={() => setFilter('current')}>Current</Pill>
            <Pill soft on={filter === 'all'} onClick={() => setFilter('all')}>With history</Pill>
          </div>
        </div>

        {rules.isLoading ? (
          <RowsSkeleton rows={4} />
        ) : rules.isError && !rules.data ? (
          <ListError message="Couldn't load your renewals." onRetry={() => void rules.refetch()} />
        ) : items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className={`${bf.body} ${bf.muted}`}>Nothing added yet. Add your insurance, registration and fitness for each car.</p>
            {canManage ? (
              <button type="button" className={`${bf.btnPrimary} mt-4 px-6`} onClick={onAdd}>
                Add a renewal
              </button>
            ) : null}
          </div>
        ) : shown.length === 0 ? (
          <p className={`px-6 py-10 text-center ${bf.body} ${bf.muted}`}>Nothing matches.</p>
        ) : (
          carKeys.map((carId) => (
            <div key={carId || 'none'} className={`border-b last:border-b-0 ${bf.divider}`}>
              <p className={`px-4 sm:px-6 pt-5 pb-1 ${hub.sectionHead}`}>{plate(carId)}</p>
              <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
                {byCar
                  .get(carId)!
                  .sort((a, b) => coverOf(b).from.localeCompare(coverOf(a).from))
                  .map((r) => {
                    const s = states.get(r.id)!;
                    const c = coverOf(r);
                    const paid = r.amountPaid ?? r.amount;
                    const parts = [
                      r.vendorName || '',
                      jmd(paid, true),
                      `${withYear(c.from)} to ${withYear(c.to)}`,
                      r.paymentMethod === 'Own Money' ? 'my own money' : '',
                    ].filter(Boolean);
                    return (
                      <div key={r.id} className="px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <button type="button" className="text-left min-w-0 min-h-[44px]" onClick={() => setDetailId(r.id)} aria-label={`Open ${r.name}`}>
                          <span className="flex flex-wrap items-center gap-3">
                            <span className={`text-[17px] font-semibold ${bf.text}`}>{r.name}</span>
                            <StateChip s={s} />
                          </span>
                          <span className={`block mt-1 text-[16px] ${bf.text}`}>{parts.join('  ·  ')}</span>
                        </button>
                        {canManage ? (
                          <div className="flex flex-wrap items-center gap-3 shrink-0">
                            <button type="button" className={`${bf.btn} px-5`} onClick={() => setForm({ kind: 'edit', rule: r })}>
                              Edit
                            </button>
                            {s.latest ? (
                              <button
                                type="button"
                                className={`${bf.btn} px-5`}
                                disabled={busyId === r.id}
                                onClick={() => void setNotRenewing(r, true)}
                              >
                                {busyId === r.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
                                Not renewing
                              </button>
                            ) : null}
                            {r.notRenewing && s.last ? (
                              <button
                                type="button"
                                className={`${bf.btn} px-5`}
                                disabled={busyId === r.id}
                                onClick={() => void setNotRenewing(r, false)}
                              >
                                {busyId === r.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
                                Undo
                              </button>
                            ) : null}
                            {s.latest || (r.notRenewing && s.last) ? (
                              <button type="button" className={`${bf.btnPrimary} px-5`} onClick={() => setForm({ kind: 'renew', from: r })}>
                                Renew
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            </div>
          ))
        )}
      </section>

      {form ? (
        <RenewalForm
          mode={form}
          onClose={() => setForm(null)}
          onDone={() => {
            setForm(null);
            onChanged();
          }}
        />
      ) : null}
      <ExpenseHubRuleDetail
        ruleId={detailId}
        onClose={() => setDetailId(null)}
        canManage={canManage}
        onEdit={
          detailRule
            ? () => {
                setDetailId(null);
                setForm({ kind: 'edit', rule: detailRule });
              }
            : undefined
        }
      />
    </div>
  );
}
