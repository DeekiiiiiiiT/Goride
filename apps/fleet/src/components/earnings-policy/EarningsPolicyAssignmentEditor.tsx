import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import type { EarningsPolicy, EarningsPolicyDriverAssignment, EarningsPolicyVersion } from '../../types/earningsPolicy';
import {
  findDriverWindowCollision,
  mondayYmdForDate,
  upcomingMondayOptions,
  upsertDriverAssignment,
} from '../../utils/earningsPolicyVersion';
import { nextMondayYmd } from '../../utils/fuelPolicyVersion';
import { useFleetTimezone } from '../../utils/timezoneDisplay';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import {
  BusyLabel,
  DiscardChangesPopup,
  DriverAvatar,
  FailStrip,
  failReason,
  MoneyDialog,
  PlateBox,
  btn,
  helpCls,
  inputCls,
  labelCls,
  periodLabel,
} from '../money/moneyLook';

function driverDisplayName(d: any): string {
  return d?.name || [d?.firstName, d?.lastName].filter(Boolean).join(' ') || 'Driver';
}

const NEVER = '__never__';

/** Assign or edit one driver’s Monday window on a frozen version. */
export function EarningsPolicyAssignmentEditor({
  isOpen,
  onClose,
  onSave,
  policy,
  allPolicies,
  version,
  editingAssignment,
  drivers,
  vehicles,
}: {
  isOpen: boolean;
  onClose: () => void;
  /** Throws on failure (stays open). */
  onSave: (policy: EarningsPolicy) => Promise<void>;
  policy: EarningsPolicy;
  allPolicies: EarningsPolicy[];
  version: EarningsPolicyVersion;
  editingAssignment: EarningsPolicyDriverAssignment | null;
  drivers: any[];
  vehicles: any[];
}) {
  const phone = useIsMobile();
  const fleetTz = useFleetTimezone();
  const [driverId, setDriverId] = useState('');
  const [effectiveFromMonday, setEffectiveFromMonday] = useState('');
  const [effectiveUntilMonday, setEffectiveUntilMonday] = useState<string>(NEVER);
  const [search, setSearch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);
  const [initial, setInitial] = useState({ driverId: '', from: '', until: NEVER });

  const tz = fleetTz || undefined;
  const thisMonday = useMemo(() => mondayYmdForDate(new Date(), tz), [tz]);
  const nextMonday = useMemo(() => nextMondayYmd(new Date(), tz), [tz]);
  /** Includes a saved past start Monday so editing never loses it. */
  const weekOptions = useMemo(() => {
    const opts = upcomingMondayOptions(16, tz, new Date(), editingAssignment?.effectiveFrom);
    const savedUntil = editingAssignment?.effectiveUntil;
    if (savedUntil && !opts.some((o) => o.value === savedUntil)) {
      {
        const [y, m, d] = savedUntil.split('-').map(Number);
        const sun = new Date(y!, (m ?? 1) - 1, (d ?? 1) + 6);
        const sunYmd = `${sun.getFullYear()}-${String(sun.getMonth() + 1).padStart(2, '0')}-${String(sun.getDate()).padStart(2, '0')}`;
        opts.push({ value: savedUntil, label: periodLabel(savedUntil, sunYmd) });
      }
      opts.sort((a, b) => a.value.localeCompare(b.value));
    }
    return opts;
  }, [tz, editingAssignment]);
  const untilOptions = useMemo(
    () => weekOptions.filter((o) => !effectiveFromMonday || o.value > effectiveFromMonday),
    [weekOptions, effectiveFromMonday],
  );

  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    setError(null);
    setAskDiscard(false);
    const next = editingAssignment
      ? { driverId: editingAssignment.driverId, from: editingAssignment.effectiveFrom, until: editingAssignment.effectiveUntil || NEVER }
      : { driverId: '', from: nextMondayYmd(new Date(), tz), until: NEVER };
    setDriverId(next.driverId);
    setEffectiveFromMonday(next.from);
    setEffectiveUntilMonday(next.until);
    setInitial(next);
  }, [isOpen, editingAssignment, tz]);

  useEffect(() => {
    if (effectiveUntilMonday !== NEVER && effectiveFromMonday && effectiveUntilMonday <= effectiveFromMonday) {
      setEffectiveUntilMonday(NEVER);
    }
  }, [effectiveFromMonday, effectiveUntilMonday]);

  const plateFor = (id: string) => {
    const v = vehicles.find((x: any) => x.currentDriverId === id);
    return v?.licensePlate || v?.plate || '';
  };

  const assignedIds = useMemo(() => new Set((version.assignments || []).map((a) => a.driverId)), [version.assignments]);
  const available = useMemo(() => drivers.filter((d) => !assignedIds.has(d.id)), [drivers, assignedIds]);

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return available;
    return available.filter((d) => driverDisplayName(d).toLowerCase().includes(q) || plateFor(d.id).toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, search, vehicles]);

  /** A driver already on another version for the chosen weeks. */
  const clashFor = (id: string) =>
    effectiveFromMonday
      ? findDriverWindowCollision({
          policies: allPolicies,
          driverId: id,
          effectiveFrom: effectiveFromMonday,
          effectiveUntil: effectiveUntilMonday === NEVER ? null : effectiveUntilMonday,
          ignoreVersionId: editingAssignment ? version.id : null,
          ignoreDriverId: editingAssignment ? editingAssignment.driverId : null,
        })
      : null;

  const selectedClash = driverId ? clashFor(driverId) : null;
  const dirty =
    driverId !== initial.driverId || effectiveFromMonday !== initial.from || effectiveUntilMonday !== initial.until;

  const disabledReason = !editingAssignment && available.length === 0
    ? 'No drivers left to assign.'
    : !driverId
      ? 'Pick a driver to assign.'
      : selectedClash
        ? `This driver is already on ${selectedClash.policyName} · ${selectedClash.versionLabel} for these weeks. Pick other weeks.`
        : null;

  const handleSubmit = async () => {
    if (isSubmitting || disabledReason || !effectiveFromMonday) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const next = upsertDriverAssignment({
        policy,
        allPolicies,
        versionId: version.id,
        driverId,
        effectiveFromMonday,
        effectiveUntilMonday: effectiveUntilMonday === NEVER ? null : effectiveUntilMonday,
        isEdit: !!editingAssignment,
      });
      await onSave(next);
    } catch (e: any) {
      const msg = failReason(e);
      setError(msg || "Couldn't save this assignment. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const requestClose = () => {
    if (isSubmitting) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };

  const editingDriver = editingAssignment ? drivers.find((d) => d.id === editingAssignment.driverId) : null;

  return (
    <>
      <MoneyDialog
        open={isOpen}
        onOpenChange={(o) => (!o ? requestClose() : undefined)}
        title={editingAssignment ? 'Edit driver period' : 'Assign driver'}
        description="Each driver gets their own start Monday on this version. The same driver can't be on two versions in the same week."
        size="md"
        locked={isSubmitting}
        testId="assignment-editor"
        footer={
          <div className={cn('flex w-full flex-col gap-2', !phone && 'items-end')}>
            {disabledReason ? <p className="text-[13px] text-[#64748B] dark:text-slate-400" data-testid="assignment-disabled-reason">{disabledReason}</p> : null}
            <div className={cn('flex gap-3', phone && 'w-full')}>
              {!phone ? (
                <button type="button" onClick={requestClose} disabled={isSubmitting} className={btn.secondary}>
                  Cancel
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || !!disabledReason || !effectiveFromMonday}
                className={cn(btn.primary, phone && 'w-full')}
                data-testid="assignment-save"
              >
                <BusyLabel busy={isSubmitting}>{editingAssignment ? 'Save' : 'Assign'}</BusyLabel>
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {error ? <FailStrip onRetry={error.startsWith("Couldn't") ? handleSubmit : undefined}>{error}</FailStrip> : null}

          {editingAssignment ? (
            <div className="flex items-center gap-3 rounded-2xl bg-[#F8FAFC] p-3 dark:bg-slate-800/60">
              <DriverAvatar id={editingAssignment.driverId} name={driverDisplayName(editingDriver)} size={40} />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold text-[#0F172A] dark:text-slate-100">{driverDisplayName(editingDriver)}</p>
                {plateFor(editingAssignment.driverId) ? <PlateBox plate={plateFor(editingAssignment.driverId)} /> : null}
              </div>
            </div>
          ) : (
            <div>
              <span className={labelCls}>Driver</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" aria-hidden />
                <input
                  aria-label="Search drivers by name or plate"
                  className={cn(inputCls, 'pl-9')}
                  placeholder="Search by name or plate"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div role="radiogroup" aria-label="Driver" className="mt-2 max-h-60 divide-y divide-[#F1F5F9] overflow-y-auto rounded-2xl border border-[#E2E8F0] dark:divide-slate-800 dark:border-slate-700">
                {filteredDrivers.length === 0 ? (
                  <p className="p-4 text-[14px] text-[#64748B] dark:text-slate-400">
                    {available.length === 0 ? 'Every driver is already on this version.' : `No drivers match “${search.trim()}”.`}
                  </p>
                ) : (
                  filteredDrivers.map((d) => {
                    const plate = plateFor(d.id);
                    const selected = driverId === d.id;
                    const clash = clashFor(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={cn(
                          'flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left hover:bg-[#F8FAFC] dark:hover:bg-slate-800',
                          selected && 'bg-indigo-50 dark:bg-indigo-950/40',
                        )}
                        onClick={() => setDriverId(d.id)}
                        data-testid="assign-driver-option"
                      >
                        <span
                          aria-hidden
                          className={cn(
                            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2',
                            selected ? 'border-indigo-600' : 'border-[#CBD5E1]',
                          )}
                        >
                          {selected ? <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" /> : null}
                        </span>
                        <DriverAvatar id={d.id} name={driverDisplayName(d)} size={36} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium text-[#0F172A] dark:text-slate-100">{driverDisplayName(d)}</span>
                          {clash ? (
                            <span className="block truncate text-[12px] text-amber-700 dark:text-amber-400">
                              Already on {clash.policyName} · {clash.versionLabel} for these weeks
                            </span>
                          ) : null}
                        </span>
                        {plate ? <PlateBox plate={plate} /> : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div className={cn('grid gap-4', !phone && 'grid-cols-2')}>
            <div>
              <span className={labelCls} id="assign-start-label">Starts (week starting Monday)</span>
              <Select value={effectiveFromMonday} onValueChange={setEffectiveFromMonday}>
                <SelectTrigger aria-labelledby="assign-start-label" className="!h-12 rounded-xl max-md:!border-[1.5px] max-md:!border-[#d7dbe8] max-md:!bg-white max-md:!px-4">
                  <SelectValue placeholder="Select start week" />
                </SelectTrigger>
                <SelectContent>
                  {weekOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                      {o.value === thisMonday ? ' (this week)' : ''}
                      {o.value === nextMonday ? ' (next week)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <span className={labelCls} id="assign-end-label">Ends (week starting Monday)</span>
              <Select value={effectiveUntilMonday} onValueChange={setEffectiveUntilMonday}>
                <SelectTrigger aria-labelledby="assign-end-label" className="!h-12 rounded-xl max-md:!border-[1.5px] max-md:!border-[#d7dbe8] max-md:!bg-white max-md:!px-4">
                  <SelectValue placeholder="Never" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NEVER}>Never</SelectItem>
                  {untilOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className={helpCls}>The driver stops using this version on the end Monday. Leave Never to keep it open.</p>
            </div>
          </div>
        </div>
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
