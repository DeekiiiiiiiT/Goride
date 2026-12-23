/**
 * Expense Hub › Renewals. Insurance, registration, fitness, GPS, valuation: you pay once for one
 * car, it covers a stretch of time, and when it expires you pay again (often a new amount).
 * Each entry is one car + amount paid + covers from / expires on. Roam spreads the cost over the
 * days it covers (one-off bill cover period, FS-07) and warns before it expires.
 * Stored as an Expense Hub rule (frequency one_time, start = covers from, end = expires on).
 */
import React from 'react';
import { CalendarClock, CalendarX, ChevronDown, MoreVertical, Pencil, RotateCw, SlidersHorizontal, Undo2 } from 'lucide-react';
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
import { dayLabel } from '../bfUi';
import { btn, BusyLabel, DiscardChangesPopup, FailStrip, failReason, helpCls, jd, labelCls, MChip, MoneyDialog, MoneyPopup } from '../../bfLook';
import { cn } from '../../../ui/utils';
import { ListError, Pill, RowsSkeleton, Segmented, hub } from './hubParts';
import { cardCls, ChoicePill, IconBtn, ink, quiet, SearchBox, tonalBtn } from './hubLook';
import { daysUntil, todayYmd } from './hubUi';
import { useHubCars, type HubCar } from './hubData';
import { PAY_METHODS } from './ExpenseDetailPanel';
import { BarIcon, NotOnPhone, PhoneActions, PhoneHelp, PhoneSearch, usePhoneFrame } from '../../../phone/PhoneFrame';
import { PhoneActionSheet } from '../../../drivers/look/PhoneActionSheet';
import { PhoneRow, PhoneRowCard, PhoneRowGroup } from '../../PhoneRow';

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

const CHIP_TONE: Record<RenewalState['tone'], 'emerald' | 'amber' | 'rose' | 'neutral'> = {
  green: 'emerald',
  amber: 'amber',
  red: 'rose',
  grey: 'neutral',
};

function StateChip({ s }: { s: RenewalState }) {
  return <MChip tone={CHIP_TONE[s.tone]}>{s.label}</MChip>;
}

type FormMode = { kind: 'new' } | { kind: 'renew'; from: Renewal } | { kind: 'edit'; rule: Renewal };

/** Add / Renew / Edit a renewal (Stitch phone screens 38, 39, 40): full-screen step on phones, card on desktop. */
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
  const [tried, setTried] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [askDiscard, setAskDiscard] = React.useState(false);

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

  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    setDirty(true);
    set(v);
  };
  const pickKind = (k: KindId) => {
    const prev = KINDS.find((x) => x.id === kind)!;
    setDirty(true);
    setKind(k);
    if (!name.trim() || name === prev.name) setName(KINDS.find((x) => x.id === k)!.name);
  };
  const changeFrom = (d: string) => {
    setDirty(true);
    setFrom(d);
    if (!toTouched) setTo(yearLater(d));
  };
  const requestClose = () => {
    if (busy) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };

  const save = async () => {
    if (problem) {
      setTried(true);
      return;
    }
    setError(null);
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
      setError(failReason(e) || "Couldn't save. Check your connection and try again.");
    }
  };

  const cars = carsQuery.data || [];
  const select = `${hub.input} appearance-none pr-10`;
  const title = mode.kind === 'renew' ? `Renew ${base?.name}` : mode.kind === 'edit' ? `Edit ${base?.name}` : 'Add a renewal';
  const carLocked = mode.kind !== 'new';
  const days = daysUntil(to, from) + 1;
  const saveLabel = mode.kind === 'renew' ? 'Save renewal' : mode.kind === 'edit' ? 'Save' : 'Add';

  return (
    <>
      <MoneyDialog
        open
        onOpenChange={(o) => (!o ? requestClose() : undefined)}
        title={title}
        description={
          mode.kind === 'renew'
            ? 'Enter what you paid this time. The one before stays in your history.'
            : 'What you paid for one car, and how long it covers. Roam spreads the cost over those days.'
        }
        size="lg"
        locked={busy}
        testId="hub-renewal-form"
        footer={
          <div className="flex w-full flex-col-reverse gap-3 md:flex-row md:justify-end">
            <button type="button" className={cn(btn.secondary, 'hidden md:inline-flex')} onClick={requestClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className={cn(btn.primary, 'w-full md:w-auto')} onClick={() => void save()} disabled={busy}>
              <BusyLabel busy={busy}>{saveLabel}</BusyLabel>
            </button>
          </div>
        }
      >
        {mode.kind !== 'renew' ? (
          <div className="mb-5">
            <span className={labelCls}>What is it</span>
            <Segmented label="What is it" value={kind} options={KINDS.map((k) => [k.id, k.label] as [KindId, string])} onChange={pickKind} />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="hub-renewal-car" className={labelCls}>
              Car
            </label>
            <div className="relative">
              <select id="hub-renewal-car" value={car} disabled={carLocked} onChange={(e) => touch(setCar)(e.target.value)} className={select}>
                <option value="">{carsQuery.isLoading ? 'Loading cars…' : 'Pick a car'}</option>
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.plate}
                    {c.name ? ` · ${c.name}` : ''}
                  </option>
                ))}
                {car && !cars.some((c) => c.id === car) ? <option value={car}>{car}</option> : null}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" aria-hidden />
            </div>
          </div>
          <div>
            <label htmlFor="hub-renewal-name" className={labelCls}>
              Name
            </label>
            <input
              id="hub-renewal-name"
              value={name}
              disabled={mode.kind === 'renew'}
              maxLength={80}
              onChange={(e) => touch(setName)(e.target.value)}
              placeholder="e.g. Rideshare Comprehensive"
              className={hub.input}
            />
          </div>
          <div>
            <label htmlFor="hub-renewal-vendor" className={labelCls}>
              Vendor (optional)
            </label>
            <input
              id="hub-renewal-vendor"
              value={vendor}
              maxLength={120}
              autoComplete="off"
              onChange={(e) => touch(setVendor)(e.target.value)}
              placeholder="e.g. AutoSmart Insurance"
              className={hub.input}
            />
          </div>
          <div>
            <label htmlFor="hub-renewal-amount" className={labelCls}>
              Amount paid
            </label>
            <div className="relative">
              <span className={cn('absolute left-4 top-1/2 -translate-y-1/2 text-[15px]', quiet)}>J$</span>
              <input
                id="hub-renewal-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => touch(setAmount)(e.target.value)}
                className={cn(hub.input, 'pl-11 tabular-nums')}
              />
            </div>
          </div>
          <div>
            <label htmlFor="hub-renewal-from" className={labelCls}>
              Covers from
            </label>
            <input id="hub-renewal-from" type="date" value={from} onChange={(e) => changeFrom(e.target.value)} className={hub.input} />
          </div>
          <div>
            <label htmlFor="hub-renewal-to" className={labelCls}>
              Expires on
            </label>
            <input
              id="hub-renewal-to"
              type="date"
              value={to}
              min={from}
              onChange={(e) => {
                setDirty(true);
                setTo(e.target.value);
                setToTouched(true);
              }}
              className={hub.input}
            />
          </div>
        </div>

        <div className="mt-5">
          <span className={labelCls}>How was it paid</span>
          <Segmented label="How was it paid" value={method} options={PAY_METHODS} onChange={touch(setMethod)} />
          {method === 'Own Money' ? <p className={helpCls}>Counted as money you put into the business on the Statements.</p> : null}
        </div>

        <label htmlFor="hub-renewal-notes" className={cn(labelCls, 'mt-5')}>
          Notes (optional)
        </label>
        <input
          id="hub-renewal-notes"
          value={notes}
          maxLength={300}
          onChange={(e) => touch(setNotes)(e.target.value)}
          placeholder="Policy number, certificate number…"
          className={hub.input}
        />

        {!problem ? (
          <p className={cn('mt-4 text-[14px] tabular-nums', quiet)}>
            {jd(amountN)} over {days} days · about <strong className={ink}>{jd((amountN / days) * 30.4)}</strong> a month.
          </p>
        ) : tried ? (
          <p role="alert" className="mt-4 text-[14px] font-medium text-[#be123c] dark:text-rose-300">
            {problem}
          </p>
        ) : null}
        {error ? (
          <div className="mt-4">
            <FailStrip onRetry={() => void save()}>{error}</FailStrip>
          </div>
        ) : null}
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

type Filter = 'current' | 'all';

/** One renewal: name + chip, one line, and its buttons. Card on phones, row on desktop. */
function RenewalItem({
  r,
  s,
  canManage,
  busy,
  onOpen,
  onEdit,
  onNotRenewing,
  onUndo,
  onRenew,
}: {
  r: Renewal;
  s: RenewalState;
  canManage: boolean;
  busy: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onNotRenewing: () => void;
  onUndo: () => void;
  onRenew: () => void;
}) {
  const onPhone = usePhoneFrame() !== null;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const c = coverOf(r);
  const paid = r.amountPaid ?? r.amount;
  const parts = [r.vendorName || '', jd(paid), `${withYear(c.from)} to ${withYear(c.to)}`, r.paymentMethod === 'Own Money' ? 'my own money' : ''].filter(Boolean);
  const showNotRenewing = s.latest;
  const showUndo = Boolean(r.notRenewing && s.last);
  const showRenew = s.latest || (r.notRenewing && s.last);
  if (onPhone) {
    return (
      <>
        <PhoneRow
          title={r.name}
          sub={[`${withYear(c.from)} to ${withYear(c.to)}`, r.vendorName, r.paymentMethod === 'Own Money' ? 'my own money' : ''].filter(Boolean).join(' · ')}
          value={jd(paid)}
          under={<StateChip s={s} />}
          openLabel={`Open ${r.name}`}
          onOpen={onOpen}
          trail={
            canManage ? (
              <button type="button" aria-label={`More actions for ${r.name}`} aria-haspopup="dialog" disabled={busy} onClick={() => setMenuOpen(true)} className="flex h-12 w-12 shrink-0 items-center justify-center text-[#475569] disabled:opacity-50">
                <MoreVertical className="h-5 w-5" aria-hidden />
              </button>
            ) : null
          }
        />
        <PhoneActionSheet
          open={menuOpen}
          onOpenChange={setMenuOpen}
          title={r.name || 'Renewal'}
          actions={[
            ...(showRenew ? [{ key: 'renew', label: 'Renew', icon: <RotateCw className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: onRenew }] : []),
            { key: 'edit', label: 'Edit', icon: <Pencil className="h-5 w-5" />, onSelect: onEdit },
            ...(showNotRenewing ? [{ key: 'stop', label: 'Not renewing', icon: <CalendarX className="h-5 w-5" />, onSelect: onNotRenewing }] : []),
            ...(showUndo ? [{ key: 'undo', label: 'Undo', icon: <Undo2 className="h-5 w-5" />, onSelect: onUndo }] : []),
          ]}
        />
      </>
    );
  }
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <button type="button" className="min-h-[44px] min-w-0 text-left" onClick={onOpen} aria-label={`Open ${r.name}`}>
        <span className="flex items-start justify-between gap-3 lg:justify-start">
          <span className={cn('text-[17px] font-semibold leading-6', ink)}>{r.name}</span>
          <StateChip s={s} />
        </span>
        <span className={cn('mt-1 block text-[14px] leading-5 tabular-nums', quiet)}>{parts.join(' · ')}</span>
      </button>
      {canManage ? (
        <div className={cn('grid gap-2 lg:flex lg:shrink-0 lg:items-center lg:gap-3', showNotRenewing || showUndo ? 'grid-cols-3' : 'grid-cols-1')}>
          <button type="button" className={cn(btn.secondary, '!px-3 !text-[14px] lg:!px-5 lg:!text-[15px]')} onClick={onEdit}>
            Edit
          </button>
          {showNotRenewing ? (
            <button type="button" className={cn(btn.secondary, '!px-2 !text-[14px] lg:!px-5 lg:!text-[15px]')} disabled={busy} onClick={onNotRenewing}>
              <BusyLabel busy={busy} busyText="Saving…">
                Not renewing
              </BusyLabel>
            </button>
          ) : null}
          {showUndo ? (
            <button type="button" className={cn(btn.secondary, '!px-3 !text-[14px] lg:!px-5 lg:!text-[15px]')} disabled={busy} onClick={onUndo}>
              <BusyLabel busy={busy} busyText="Saving…">
                Undo
              </BusyLabel>
            </button>
          ) : null}
          {showRenew ? (
            <button type="button" className={cn(tonalBtn, '!px-3 !text-[14px] lg:!px-5 lg:!text-[15px]')} onClick={onRenew}>
              Renew
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function RenewalsTab({ canManage, onAdd, onChanged }: { canManage: boolean; onAdd: () => void; onChanged: () => void }) {
  const rules = useExpenseHubRules();
  const onPhone = usePhoneFrame() !== null;
  const carsQuery = useHubCars();
  const [filter, setFilter] = React.useState<Filter>('current');
  const [search, setSearch] = React.useState('');
  const [form, setForm] = React.useState<FormMode | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const bulk = useBulkExpenseRuleAction();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const setNotRenewing = async (r: Renewal, notRenewing: boolean) => {
    setBusyId(r.id);
    try {
      await bulk.mutateAsync({ id: r.id, action: 'not_renewing', notRenewing });
      if (notRenewing) {
        toast.success(`${r.name} moved to history`, {
          action: { label: 'Undo', onClick: () => void setNotRenewing(r, false) },
        });
      } else {
        toast.success(`${r.name} is back in Current`);
      }
      onChanged();
    } catch (e) {
      toast.error(failReason(e) || "Couldn't save. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  };

  const items = rules.data?.items || [];
  const states = renewalStates(items);
  const carMap = new Map<string, HubCar>((carsQuery.data || []).map((c) => [c.id, c]));
  const plate = (id: string) => carMap.get(id)?.plate || id || 'No car';
  const carHeading = (id: string) => {
    const c = carMap.get(id);
    return c ? `${c.plate}${c.name ? ` ${c.name}` : ''}` : id || 'No car';
  };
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

  const itemFor = (r: Renewal) => (
    <RenewalItem
      r={r}
      s={states.get(r.id)!}
      canManage={canManage}
      busy={busyId === r.id}
      onOpen={() => setDetailId(r.id)}
      onEdit={() => setForm({ kind: 'edit', rule: r })}
      onNotRenewing={() => void setNotRenewing(r, true)}
      onUndo={() => void setNotRenewing(r, false)}
      onRenew={() => setForm({ kind: 'renew', from: r })}
    />
  );
  const sorted = (carId: string) => byCar.get(carId)!.sort((a, b) => coverOf(b).from.localeCompare(coverOf(a).from));

  const stateBlock = rules.isLoading ? (
    <div className={cn(cardCls, 'overflow-hidden lg:rounded-none lg:border-0 lg:shadow-none')} role="status" aria-label="Loading renewals…">
      <span className="sr-only">Loading renewals…</span>
      <RowsSkeleton rows={4} />
    </div>
  ) : rules.isError && !rules.data ? (
    <div className={cn(cardCls, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
      <ListError message="Couldn't load your renewals." onRetry={() => void rules.refetch()} />
    </div>
  ) : items.length === 0 ? (
    <div className={cn(cardCls, 'flex flex-col items-center gap-3 px-6 py-12 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
      <span aria-hidden className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#e0e7ff] to-[#e0f2fe] text-[#4f46e5]">
        <CalendarClock className="h-7 w-7" />
      </span>
      <p className={cn('max-w-md text-[15px]', quiet)}>Nothing added yet. Add your insurance, registration and fitness for each car.</p>
      {canManage ? (
        <NotOnPhone>
          <button type="button" className={btn.secondary} onClick={onAdd}>
            Add a renewal
          </button>
        </NotOnPhone>
      ) : null}
    </div>
  ) : shown.length === 0 ? (
    <div className={cn(cardCls, 'flex flex-col items-center gap-3 px-6 py-10 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
      <p className={cn('text-[15px]', quiet)}>Nothing matches.</p>
      {needle || filter !== 'current' ? (
        <button
          type="button"
          className={btn.secondary}
          onClick={() => {
            setSearch('');
            setFilter('current');
          }}
        >
          Clear search and filters
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="space-y-5">
      <PhoneHelp>
        <p className={cn('text-[15px] leading-[22px] lg:text-[16px]', ink)}>
          Insurance, registration, fitness, GPS and other things you pay for a car that run out. Roam spreads each cost over the time it covers.
        </p>
      </PhoneHelp>

      {/* Phone + tablet (Stitch screens 11, 12): search + Current/With history sheet, cards grouped by car */}
      <section className="space-y-4 lg:hidden">
        <PhoneSearch value={search} onChange={setSearch} label="Search car, name or vendor">
        <div className="flex items-center gap-2.5">
          <SearchBox value={search} onChange={setSearch} placeholder="Search car, name or vendor" />
          <IconBtn kind="filter" label="Show current or with history" dot={filter === 'all'} onClick={() => setFiltersOpen(true)} />
        </div>
        </PhoneSearch>
        <PhoneActions>
          <BarIcon label="Show current or with history" icon={SlidersHorizontal} dot={filter === 'all'} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)} />
        </PhoneActions>
        {filter === 'all' && !onPhone ? (
          <div className="flex flex-wrap gap-2">
            <Pill soft on={filter === 'all'} onClick={() => setFilter('all')}>
              With history
            </Pill>
            <Pill soft on={false} onClick={() => setFilter('current')}>
              Current
            </Pill>
          </div>
        ) : null}
        {stateBlock ??
          (onPhone ? (
            <PhoneRowCard>
              {carKeys.map((carId) => (
                <React.Fragment key={carId || 'none'}>
                  <PhoneRowGroup>{carHeading(carId)}</PhoneRowGroup>
                  {sorted(carId).map((r) => (
                    <React.Fragment key={r.id}>{itemFor(r)}</React.Fragment>
                  ))}
                </React.Fragment>
              ))}
            </PhoneRowCard>
          ) : carKeys.map((carId) => (
            <div key={carId || 'none'} className="space-y-3">
              <h3 className="pt-2 text-[13px] font-semibold text-[#64748b] dark:text-slate-400">{carHeading(carId)}</h3>
              {sorted(carId).map((r) => (
                <article key={r.id} className={cn(cardCls, 'p-5')}>
                  {itemFor(r)}
                </article>
              ))}
            </div>
          )))}
      </section>

      {/* Desktop (same layout as before): one card with toolbar + rows grouped by car */}
      <section className={cn(cardCls, 'hidden overflow-hidden lg:block')}>
        <div className="flex flex-row items-center justify-between gap-4 border-b border-[#f0f2f8] p-6 dark:border-slate-800">
          <SearchBox value={search} onChange={setSearch} placeholder="Search car, name or vendor" className="max-w-[400px]" />
          <div className="flex flex-wrap items-center gap-2">
            <Pill soft on={filter === 'current'} onClick={() => setFilter('current')}>
              Current
            </Pill>
            <Pill soft on={filter === 'all'} onClick={() => setFilter('all')}>
              With history
            </Pill>
          </div>
        </div>
        {stateBlock ??
          carKeys.map((carId) => (
            <div key={carId || 'none'} className="border-b border-[#f0f2f8] last:border-b-0 dark:border-slate-800">
              <p className="px-6 pb-1 pt-5 text-[13px] font-semibold text-[#64748b] dark:text-slate-400">{carHeading(carId)}</p>
              <div className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {sorted(carId).map((r) => (
                  <div key={r.id} className="px-6 py-4">
                    {itemFor(r)}
                  </div>
                ))}
              </div>
            </div>
          ))}
      </section>

      {/* Phone Current / With history sheet */}
      <MoneyPopup
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Show"
        footer={
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={() => setFiltersOpen(false)}>
            Done
          </button>
        }
      >
        <div className="flex flex-wrap gap-2">
          <ChoicePill on={filter === 'current'} onClick={() => setFilter('current')}>
            Current
          </ChoicePill>
          <ChoicePill on={filter === 'all'} onClick={() => setFilter('all')}>
            With history
          </ChoicePill>
        </div>
        <p className={helpCls}>With history also shows renewals you replaced or stopped.</p>
      </MoneyPopup>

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
