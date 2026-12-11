/**
 * Log trips — type a driver's whole day in one go (Stitch "Log trips", docs/trip-ledger-review.md).
 * Each line is saved through createManualTrip, the same maths as the one-trip form.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import { api as ledgerApi } from '@roam/platform-ops-ui';
import { api } from '../../../services/api';
import { createManualTrip } from '../../../utils/tripFactory';
import type { Trip } from '../../../types/data';
import { LocationInput } from '../../ui/LocationInput';
import { Dialog, Segmented, fieldClass } from '../../reports/Overlay';
import { Plate, cx, jmd, plural, r } from '../../reports/reportsUi';
import {
  dayTotals,
  durationLabel,
  hasProblems,
  indriveFee,
  isBlank,
  lineProblems,
  lineToInput,
  looksLogged,
  newLine,
  nextLineTime,
  timeLabel,
  type FeeFrom,
  type PayMethod,
  type TripKind,
  type TripLine,
  type TripPlatform,
  withAutoKm,
} from './logTripsModel';

export interface DriverOption {
  id: string;
  name: string;
}
export interface VehicleOption {
  id: string;
  plate: string;
  label?: string;
  currentDriverId?: string;
}
export interface SavedTrips {
  driverId: string;
  driverName: string;
  day: string;
  weekStart: string | null;
  weekEnd: string | null;
  ids: string[];
  saved: number;
  alreadyLogged: number;
}

const TZ = 'America/Jamaica';
const MEMORY_KEY = 'roam_log_trips_last';

export function todayInJamaica(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function hhmmInJamaica(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function shortDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function readMemory(): { driverId?: string; platform?: TripPlatform } {
  try {
    return JSON.parse(sessionStorage.getItem(MEMORY_KEY) || '{}');
  } catch {
    return {};
  }
}

const KIND_LABEL: Record<TripKind, string> = { ride: 'Ride', courier: 'Courier', cancelled: 'Cancelled' };

const KIND_ON: Record<TripKind, string> = {
  ride: 'bg-[#e2dfff] border-[#c3c0ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:border-[#3730a3] dark:text-[#a5b4fc]',
  courier: 'bg-[#fef3c7] border-[#fcd34d] text-[#92400e] dark:bg-[#3a2a0a] dark:border-[#92400e] dark:text-[#fcd34d]',
  cancelled: 'bg-[#ffdad6]/70 border-[#ffb4ab] text-[#ba1a1a] dark:bg-[#3b1414] dark:border-[#7f1d1d] dark:text-[#ffb4ab]',
};

function errorBox(bad?: string) {
  return bad ? 'border-[#ba1a1a] focus:ring-[#ba1a1a]/30 dark:border-[#ffb4ab]' : '';
}

function FieldLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className={cx(r.label, r.muted, 'block mb-1.5')}>
      {children}
    </label>
  );
}

function Problem({ text }: { text?: string }) {
  if (!text) return null;
  return <p className={cx(r.xs, r.red, 'mt-1')}>{text}</p>;
}

export function LogTripsDialog({
  drivers,
  vehicles,
  onClose,
  onSaved,
  onOneTrip,
  onOpenWeekRecon,
}: {
  drivers: DriverOption[];
  vehicles: VehicleOption[];
  onClose: () => void;
  onSaved: (result: SavedTrips) => void;
  onOneTrip: (opts: { driverId: string; day: string }) => void;
  onOpenWeekRecon?: (weekStart: string) => void;
}) {
  const memory = useMemo(readMemory, []);
  const today = useMemo(todayInJamaica, []);
  const [driverId, setDriverId] = useState<string>(() =>
    memory.driverId && drivers.some((d) => d.id === memory.driverId) ? memory.driverId : '',
  );
  const [carOverride, setCarOverride] = useState<string | null>(null);
  const [changingCar, setChangingCar] = useState(false);
  const [day, setDay] = useState(today);
  const [platform, setPlatform] = useState<TripPlatform>(memory.platform === 'Roam' ? 'Roam' : 'InDrive');
  const [payment, setPayment] = useState<PayMethod>('Cash');
  const [changingPayment, setChangingPayment] = useState(false);
  const [lines, setLines] = useState<TripLine[]>(() => [newLine()]);
  const [showProblems, setShowProblems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [closedByServer, setClosedByServer] = useState(false);
  /** Typed trips are never thrown away without asking. */
  const [leaving, setLeaving] = useState<null | 'close' | 'one'>(null);
  const leaveRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (leaving) leaveRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [leaving]);
  const dayRef = useRef<HTMLInputElement>(null);
  const timeRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const focusKey = useRef<string | null>(null);

  // Drivers list can arrive after the dialog opens.
  useEffect(() => {
    if (!driverId && memory.driverId && drivers.some((d) => d.id === memory.driverId)) setDriverId(memory.driverId);
  }, [drivers, driverId, memory.driverId]);

  useEffect(() => {
    if (focusKey.current) {
      timeRefs.current[focusKey.current]?.focus();
      focusKey.current = null;
    }
  }, [lines]);

  const driver = drivers.find((d) => d.id === driverId);
  const assignedCar = vehicles.find((v) => v.currentDriverId && v.currentDriverId === driverId);
  const carId = carOverride ?? assignedCar?.id ?? '';
  const car = vehicles.find((v) => v.id === carId);

  const weekQuery = useQuery({
    queryKey: ['payWeekStatus', driverId, day],
    queryFn: () => api.getPayWeekStatus(driverId, day),
    enabled: !!driverId && /^\d{4}-\d{2}-\d{2}$/.test(day),
    staleTime: 30_000,
  });
  const weekClosed = closedByServer || weekQuery.data?.status === 'closed';

  const dayTripsQuery = useQuery({
    queryKey: ['ledger', 'trips', 'logTripsDay', driverId, day],
    queryFn: () => ledgerApi.getTripsFiltered({ driverId, startDate: day, endDate: day, limit: 200, offset: 0 }),
    enabled: !!driverId && /^\d{4}-\d{2}-\d{2}$/.test(day),
    staleTime: 30_000,
  });
  const existing = useMemo(
    () =>
      ((dayTripsQuery.data?.data || []) as Trip[]).map((t) => ({
        time: hhmmInJamaica(t.requestTime || t.date),
        amount: Number(t.amount) || 0,
      })),
    [dayTripsQuery.data],
  );

  const filled = lines.filter((l) => !isBlank(l));
  const problems = useMemo(
    () => Object.fromEntries(lines.map((l) => [l.key, isBlank(l) ? {} : lineProblems(l, platform)])),
    [lines, platform],
  );
  const badBoxes = filled.reduce((n, l) => n + Object.keys(problems[l.key] || {}).length, 0);
  const totals = dayTotals(lines, platform, payment);
  const count = filled.length;

  let blocker: string | null = null;
  if (!driverId) blocker = 'Pick a driver first';
  else if (!day || day > today) blocker = 'Pick a day that is not in the future';
  else if (weekClosed) blocker = 'This week is closed';
  else if (count === 0) blocker = 'Type at least one trip';
  else if (badBoxes > 0) blocker = `Fix the ${plural(badBoxes, 'red box', 'red boxes')} first`;

  /** Switch where InDrive took the fee. Bonus starts from the % used on another bonus line. */
  function pickFeeFrom(key: string, feeFrom: FeeFrom) {
    const line = lines.find((l) => l.key === key);
    if (!line) return;
    if (feeFrom === 'bonus' && !line.bonusPct.trim()) {
      const prev = lines.find((l) => l.key !== key && l.feeFrom === 'bonus' && l.bonusPct.trim());
      patch(key, { feeFrom, bonusPct: prev?.bonusPct ?? '' });
      return;
    }
    patch(key, { feeFrom });
  }

  function patch(key: string, change: Partial<TripLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...change } : l)));
  }

  /** Picking an address also fills Km (until the person types their own). */
  function patchPlace(key: string, change: Partial<TripLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? withAutoKm({ ...l, ...change }) : l)));
  }

  function addLine(afterKey?: string) {
    setLines((prev) => {
      const at = afterKey ? prev.findIndex((l) => l.key === afterKey) + 1 : prev.length;
      const line = newLine(nextLineTime(prev.slice(0, at)));
      focusKey.current = line.key;
      return [...prev.slice(0, at), line, ...prev.slice(at)];
    });
  }

  function removeLine(key: string) {
    setLines((prev) => (prev.length === 1 ? [newLine()] : prev.filter((l) => l.key !== key)));
  }

  /** Enter moves to the next trip, adding one at the end. */
  function onGridKey(e: React.KeyboardEvent, key: string) {
    if (e.key !== 'Enter' || e.shiftKey) return;
    if ((e.target as HTMLElement).tagName !== 'INPUT') return;
    if (e.defaultPrevented) return; // Enter picked an address suggestion
    e.preventDefault();
    const at = lines.findIndex((l) => l.key === key);
    const next = lines[at + 1];
    if (next) timeRefs.current[next.key]?.focus();
    else addLine();
  }

  function pickDriver(id: string) {
    setDriverId(id);
    setCarOverride(null);
    setChangingCar(false);
    setClosedByServer(false);
  }

  function pickDay(value: string) {
    setDay(value);
    setClosedByServer(false);
  }

  function leave(how: 'close' | 'one') {
    if (saving) return;
    if (count > 0 && leaving !== how) {
      setLeaving(how);
      return;
    }
    if (how === 'one') onOneTrip({ driverId, day });
    else onClose();
  }

  async function save() {
    setShowProblems(true);
    setSaveError(null);
    if (blocker || !driver) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSaveError("You're offline. Your trips are still here — press Save again when the internet is back.");
      return;
    }
    setSaving(true);
    try {
      const trips = filled.map((l) =>
        createManualTrip(lineToInput(l, { day, platform, payment, vehicleId: carId }), driver.id, driver.name),
      );
      const result = await api.saveTrips(trips);
      const alreadyLogged = Number(result?.duplicatesKept) || 0;
      try {
        sessionStorage.setItem(MEMORY_KEY, JSON.stringify({ driverId: driver.id, platform }));
      } catch {
        /* ignore */
      }
      onSaved({
        driverId: driver.id,
        driverName: driver.name,
        day,
        weekStart: weekQuery.data?.weekStart ?? null,
        weekEnd: weekQuery.data?.weekEnd ?? null,
        ids: trips.map((t) => t.id),
        saved: trips.length - alreadyLogged,
        alreadyLogged,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Could not save these trips';
      if (/pay week is closed/i.test(msg)) setClosedByServer(true);
      else setSaveError(msg.replace(/^Failed to save trips:\s*/, ''));
    } finally {
      setSaving(false);
    }
  }

  const week = weekQuery.data;
  const isInDrive = platform === 'InDrive';
  const kinds: TripKind[] = isInDrive ? ['ride', 'courier', 'cancelled'] : ['ride', 'cancelled'];
  const gridCols = isInDrive
    ? 'sm:grid-cols-[128px_minmax(190px,1fr)_120px_150px_88px_208px]'
    : 'sm:grid-cols-[128px_minmax(160px,1fr)_140px_88px_208px]';

  return (
    <Dialog
      title="Log trips"
      subtitle="Type a driver's trips for one day. Fleet books only — not the Roam driver wallet."
      onClose={() => leave('close')}
      width={1040}
      testId="log-trips-dialog"
      footer={
        <>
          {blocker && (showProblems || weekClosed) ? (
            <p className={cx(r.small, blocker === 'This week is closed' ? r.amber : r.red, 'sm:mr-auto self-center')}>{blocker}</p>
          ) : (
            <p className={cx(r.small, r.muted, 'sm:mr-auto self-center')}>Press Enter to go to the next trip.</p>
          )}
          <button type="button" className={r.btn} onClick={() => leave('close')}>
            Cancel
          </button>
          <button
            type="button"
            className={r.btnPrimary}
            onClick={() => void save()}
            disabled={saving || weekClosed}
            data-testid="log-trips-save"
          >
            {saving ? 'Saving…' : count > 0 ? `Save ${plural(count, 'trip')}` : 'Save trips'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <Segmented
          value="several"
          options={[
            { value: 'several', label: 'Several trips' },
            { value: 'one', label: 'One trip with route' },
          ]}
          onChange={(v) => {
            if (v === 'one') leave('one');
          }}
        />

        {/* Who, which day, which app */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <FieldLabel htmlFor="lt-driver">Driver</FieldLabel>
            <select
              id="lt-driver"
              className={cx(fieldClass, showProblems && !driverId && errorBox('x'))}
              value={driverId}
              onChange={(e) => pickDriver(e.target.value)}
            >
              <option value="">Pick a driver</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            {driverId ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {car ? <Plate plate={car.plate} /> : <span className={cx(r.small, r.amber)}>No car assigned</span>}
                {car?.label ? <span className={cx(r.small, r.muted)}>{car.label}</span> : null}
                <button type="button" className={cx(r.btn, '!min-h-[36px] !px-3 text-[13px]')} onClick={() => setChangingCar((v) => !v)}>
                  {car ? 'Change car' : 'Pick a car'}
                </button>
              </div>
            ) : null}
            {changingCar ? (
              <select
                aria-label="Car"
                className={cx(fieldClass, 'mt-2')}
                value={carId}
                onChange={(e) => {
                  setCarOverride(e.target.value);
                  setChangingCar(false);
                }}
              >
                <option value="">No car</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate}
                    {v.label ? ` · ${v.label}` : ''}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div>
            <FieldLabel htmlFor="lt-day">Day</FieldLabel>
            <input
              id="lt-day"
              ref={dayRef}
              type="date"
              className={fieldClass}
              value={day}
              max={today}
              onChange={(e) => pickDay(e.target.value)}
            />
            <p className={cx(r.xs, 'mt-2', weekClosed ? r.amber : r.muted)} data-testid="log-trips-week">
              {!driverId
                ? 'Pick a driver to check the pay week'
                : weekQuery.isLoading
                  ? 'Checking the pay week…'
                  : weekQuery.isError
                    ? 'Could not check the pay week — saving will still check it'
                    : week
                      ? `Pay week ${shortDay(week.weekStart)} – ${shortDay(week.weekEnd)} · ${weekClosed ? 'closed' : 'open'}`
                      : null}
            </p>
          </div>

          <div>
            <FieldLabel>Platform</FieldLabel>
            <div className="flex gap-2">
              {(['InDrive', 'Roam'] as TripPlatform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={platform === p}
                  onClick={() => setPlatform(p)}
                  className={cx(
                    'flex-1 min-h-[44px] px-3 rounded-xl border text-[14px] font-semibold transition-colors',
                    platform === p
                      ? p === 'InDrive'
                        ? 'bg-[#ccfbf1] border-[#5eead4] text-[#0f766e] dark:bg-[#042f2e] dark:border-[#115e59] dark:text-[#5eead4]'
                        : 'bg-[#e2dfff] border-[#c3c0ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:border-[#3730a3] dark:text-[#a5b4fc]'
                      : 'bg-[#ffffff] border-[#c7c4d8] text-[#464555] hover:bg-[#f2f3ff] dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#a1a1aa]',
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
            <p className={cx(r.xs, r.muted, 'mt-2')}>Uber trips come from the Uber upload.</p>
          </div>

          <div>
            <FieldLabel>Payment</FieldLabel>
            {changingPayment ? (
              <Segmented
                value={payment}
                options={[
                  { value: 'Cash', label: 'Cash' },
                  { value: 'Card', label: 'Card' },
                ]}
                onChange={(v) => {
                  setPayment(v);
                  setChangingPayment(false);
                }}
              />
            ) : (
              <div className="flex items-center gap-2 min-h-[44px]">
                <span className={r.body}>{payment} for every trip</span>
                <button type="button" className={cx(r.btn, '!min-h-[36px] !px-3 text-[13px]')} onClick={() => setChangingPayment(true)}>
                  Change
                </button>
              </div>
            )}
          </div>
        </div>

        {weekClosed ? (
          <div className="rounded-2xl border border-[#fcd34d] bg-[#fef3c7] p-4 sm:p-5 dark:bg-[#3a2a0a] dark:border-[#92400e]" data-testid="log-trips-closed">
            <div className="flex gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 text-[#92400e] dark:text-[#fcd34d]" aria-hidden="true" />
              <div className="space-y-3">
                <p className={cx(r.label, r.amber)}>
                  {driver?.name || 'This driver'}'s pay week{week ? ` ${shortDay(week.weekStart)} – ${shortDay(week.weekEnd)}` : ' for this day'} is closed
                </p>
                <p className={cx(r.small, 'text-[#92400e] dark:text-[#fcd34d]')}>
                  Trips can't be added to a closed week. Pick a day in an open week, or open the week in Week Reconciliation first.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={r.btn} onClick={() => dayRef.current?.focus()}>
                    Pick another day
                  </button>
                  {onOpenWeekRecon && week ? (
                    <button type="button" className={r.btn} onClick={() => onOpenWeekRecon(week.weekStart)}>
                      Open Week Reconciliation
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* The trips */}
        <div>
          <div className={cx('hidden sm:grid gap-3 px-[13px] pb-2', gridCols)}>
            <span className={cx(r.small, r.muted)}>Pickup time</span>
            <span className={cx(r.small, r.muted)}>Type</span>
            <span className={cx(r.small, r.muted)}>Fare</span>
            {isInDrive ? <span className={cx(r.small, r.muted)}>After InDrive's fee</span> : null}
            <span className={cx(r.small, r.muted)}>Km</span>
            <span />
          </div>
          <div className="space-y-3">
            {lines.map((line, i) => {
              const p = showProblems ? problems[line.key] || {} : {};
              const fee = isInDrive && line.kind !== 'cancelled' ? indriveFee(line) : null;
              const dupe = looksLogged(line, existing);
              const dur = line.endTime ? durationLabel(line.time, line.endTime) : null;
              return (
                <div
                  key={line.key}
                  data-testid="log-trips-line"
                  className="rounded-2xl border border-[#c7c4d8]/70 bg-[#ffffff] p-3 dark:bg-[#16161f] dark:border-[#2a2a35]"
                  onKeyDown={(e) => onGridKey(e, line.key)}
                >
                  <div className={cx('grid grid-cols-2 gap-3 items-start', gridCols)}>
                    <div>
                      <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Pickup time</span>
                      <input
                        ref={(el) => {
                          timeRefs.current[line.key] = el;
                        }}
                        type="time"
                        aria-label={`Trip ${i + 1} pickup time`}
                        className={cx(fieldClass, 'min-w-[120px]', errorBox(p.time))}
                        value={line.time}
                        onChange={(e) => patch(line.key, { time: e.target.value })}
                      />
                      <Problem text={p.time} />
                    </div>

                    <div className="col-span-2 sm:col-span-1 order-first sm:order-none">
                      <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Type</span>
                      <div className="flex gap-1.5" role="group" aria-label={`Trip ${i + 1} type`}>
                        {kinds.map((k) => (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={line.kind === k}
                            onClick={() => patch(line.key, { kind: k })}
                            className={cx(
                              'flex-1 min-h-[44px] px-2 rounded-xl border text-[13px] font-medium transition-colors',
                              line.kind === k
                                ? KIND_ON[k]
                                : 'bg-[#ffffff] border-[#c7c4d8] text-[#464555] hover:bg-[#f2f3ff] dark:bg-[#0b0b14] dark:border-[#2a2a35] dark:text-[#a1a1aa]',
                            )}
                          >
                            {KIND_LABEL[k]}
                          </button>
                        ))}
                      </div>
                    </div>

                    {line.kind === 'cancelled' ? (
                      <>
                        <div>
                          <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Who cancelled</span>
                          <select
                            aria-label={`Trip ${i + 1} who cancelled`}
                            className={cx(fieldClass, errorBox(p.cancelledBy))}
                            value={line.cancelledBy}
                            onChange={(e) => patch(line.key, { cancelledBy: e.target.value as TripLine['cancelledBy'] })}
                          >
                            <option value="">Who cancelled?</option>
                            <option value="rider">Passenger</option>
                            <option value="driver">Driver</option>
                          </select>
                          <Problem text={p.cancelledBy} />
                        </div>
                        <div className={isInDrive ? '' : 'hidden sm:block'}>
                          <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Cancel fee</span>
                          <input
                            inputMode="decimal"
                            aria-label={`Trip ${i + 1} cancel fee`}
                            placeholder="Fee J$ (if any)"
                            className={fieldClass}
                            value={line.cancelFee}
                            onChange={(e) => patch(line.key, { cancelFee: e.target.value })}
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Fare</span>
                          <input
                            inputMode="decimal"
                            aria-label={`Trip ${i + 1} fare`}
                            placeholder="J$"
                            className={cx(fieldClass, 'tabular-nums', errorBox(p.fare))}
                            value={line.fare}
                            onChange={(e) => patch(line.key, { fare: e.target.value })}
                          />
                          <Problem text={p.fare} />
                        </div>
                        {isInDrive && line.feeFrom === 'bonus' ? (
                          <div>
                            <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Fee % (paid by bonus)</span>
                            <div className="relative">
                              <input
                                inputMode="decimal"
                                aria-label={`Trip ${i + 1} fee percent paid by bonus`}
                                placeholder="Fee % e.g. 12.19"
                                className={cx(fieldClass, 'tabular-nums pr-8', errorBox(p.kept))}
                                value={line.bonusPct}
                                onChange={(e) => patch(line.key, { bonusPct: e.target.value })}
                              />
                              <span className={cx(r.small, r.muted, 'absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none')}>%</span>
                            </div>
                            {p.kept ? (
                              <Problem text={p.kept} />
                            ) : fee ? (
                              <p className={cx(r.xs, 'mt-1 tabular-nums text-[#0f766e] dark:text-[#5eead4]')} data-testid="log-trips-bonus-fee">
                                Bonus paid {jmd(fee.fee)} · driver kept all
                              </p>
                            ) : null}
                          </div>
                        ) : isInDrive ? (
                          <div>
                            <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>After InDrive's fee</span>
                            <input
                              inputMode="decimal"
                              aria-label={`Trip ${i + 1} after InDrive's fee`}
                              placeholder="J$"
                              className={cx(fieldClass, 'tabular-nums', errorBox(p.kept))}
                              value={line.kept}
                              onChange={(e) => patch(line.key, { kept: e.target.value })}
                            />
                            {p.kept ? (
                              <Problem text={p.kept} />
                            ) : fee ? (
                              <p className={cx(r.xs, r.muted, 'mt-1 tabular-nums')}>
                                InDrive fee {jmd(fee.fee)} · {fee.pct}%
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </>
                    )}

                    <div>
                      <span className={cx(r.xs, r.muted, 'sm:hidden block mb-1')}>Km</span>
                      <input
                        inputMode="decimal"
                        aria-label={`Trip ${i + 1} km`}
                        className={cx(fieldClass, 'tabular-nums')}
                        value={line.km}
                        onChange={(e) => patch(line.key, { km: e.target.value, kmTyped: e.target.value.trim() !== '' })}
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 flex gap-2 sm:justify-end">
                      <button
                        type="button"
                        className={cx(r.btn, '!px-3')}
                        aria-expanded={line.open}
                        onClick={() => patch(line.key, { open: !line.open })}
                      >
                        Details {line.open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        className={cx(r.btn, '!px-3')}
                        aria-label={`Remove trip ${i + 1}`}
                        onClick={() => removeLine(line.key)}
                      >
                        <X className="w-4 h-4" /> Remove
                      </button>
                    </div>
                  </div>

                  {isInDrive && line.kind !== 'cancelled' ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label={`Trip ${i + 1} fee taken from`}>
                      <span className={cx(r.small, r.muted)}>InDrive took the fee from</span>
                      {(['balance', 'bonus'] as FeeFrom[]).map((from) => (
                        <button
                          key={from}
                          type="button"
                          aria-pressed={line.feeFrom === from}
                          data-testid={`log-trips-fee-from-${from}`}
                          onClick={() => pickFeeFrom(line.key, from)}
                          className={cx(
                            'min-h-[44px] px-4 rounded-xl border text-[13px] font-medium transition-colors',
                            line.feeFrom === from
                              ? from === 'bonus'
                                ? 'bg-[#ccfbf1] border-[#5eead4] text-[#0f766e] dark:bg-[#042f2e] dark:border-[#115e59] dark:text-[#5eead4]'
                                : 'bg-[#e2dfff] border-[#c3c0ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:border-[#3730a3] dark:text-[#a5b4fc]'
                              : 'bg-[#ffffff] border-[#c7c4d8] text-[#464555] hover:bg-[#f2f3ff] dark:bg-[#0b0b14] dark:border-[#2a2a35] dark:text-[#a1a1aa]',
                          )}
                        >
                          {from === 'bonus' ? 'Bonus balance' : 'InDrive balance'}
                        </button>
                      ))}
                      {line.feeFrom === 'bonus' ? (
                        <span className={cx(r.xs, r.muted)}>Use this when InDrive's trip screen shows the fee as J$0.00.</span>
                      ) : null}
                    </div>
                  ) : null}

                  {dupe ? (
                    <p className={cx(r.xs, r.amber, 'mt-2')}>
                      Looks already logged — {driver?.name || 'this driver'} has a {jmd(Number(line.fare.replace(/[^0-9.]/g, '')))} trip at{' '}
                      {timeLabel(line.time)} that day. Check it is not the same trip.
                    </p>
                  ) : null}

                  {line.open ? (
                    <div className="mt-3 pt-3 border-t border-[#c7c4d8]/60 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#2a2a35]">
                      <div>
                        <FieldLabel>Dropoff time</FieldLabel>
                        <input
                          type="time"
                          className={cx(fieldClass, 'min-w-[120px]')}
                          value={line.endTime}
                          onChange={(e) => patch(line.key, { endTime: e.target.value })}
                        />
                        {dur ? <p className={cx(r.xs, r.muted, 'mt-1')}>Trip took {dur}</p> : null}
                      </div>
                      {line.kind === 'cancelled' ? (
                        <div>
                          <FieldLabel>Fare it would have been</FieldLabel>
                          <input
                            inputMode="decimal"
                            placeholder="J$ (if known)"
                            className={cx(fieldClass, 'tabular-nums')}
                            value={line.fare}
                            onChange={(e) => patch(line.key, { fare: e.target.value })}
                          />
                        </div>
                      ) : null}
                      <div>
                        <FieldLabel>Pickup</FieldLabel>
                        <LocationInput
                          className={fieldClass}
                          placeholder="Where the trip started"
                          aria-label={`Trip ${i + 1} pickup`}
                          value={line.pickup}
                          onChange={(e) => patch(line.key, { pickup: e.target.value, pickupCoords: undefined, ...(line.kmTyped ? {} : { km: '' }) })}
                          onAddressSelect={(addr, lat, lon) =>
                            patchPlace(line.key, { pickup: addr, pickupCoords: lat != null && lon != null ? { lat, lon } : undefined })
                          }
                        />
                      </div>
                      <div>
                        <FieldLabel>Dropoff</FieldLabel>
                        <LocationInput
                          className={fieldClass}
                          placeholder="Where the trip ended"
                          aria-label={`Trip ${i + 1} dropoff`}
                          value={line.dropoff}
                          onChange={(e) => patch(line.key, { dropoff: e.target.value, dropoffCoords: undefined, ...(line.kmTyped ? {} : { km: '' }) })}
                          onAddressSelect={(addr, lat, lon) =>
                            patchPlace(line.key, { dropoff: addr, dropoffCoords: lat != null && lon != null ? { lat, lon } : undefined })
                          }
                        />
                      </div>
                      <div>
                        <FieldLabel>Paid by</FieldLabel>
                        <select
                          className={fieldClass}
                          value={line.payment}
                          onChange={(e) => patch(line.key, { payment: e.target.value as TripLine['payment'] })}
                        >
                          <option value="">{payment} (same as the day)</option>
                          <option value={payment === 'Cash' ? 'Card' : 'Cash'}>{payment === 'Cash' ? 'Card' : 'Cash'}</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2 lg:col-span-4">
                        <FieldLabel>Note</FieldLabel>
                        <textarea
                          rows={2}
                          className={cx(fieldClass, 'py-2.5')}
                          value={line.note}
                          onChange={(e) => patch(line.key, { note: e.target.value })}
                        />
                        <p className={cx(r.xs, r.muted, 'mt-1')}>
                          Need stops or a map route? Use "One trip with route" at the top.
                        </p>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <button type="button" className={cx(r.btn, 'mt-3')} onClick={() => addLine()} data-testid="log-trips-add">
            <Plus className="w-4 h-4" /> Add another trip
          </button>
        </div>

        {/* The day so far */}
        <div className="rounded-2xl bg-[#f2f3ff] border border-[#c7c4d8]/60 px-4 py-3 flex flex-wrap gap-x-6 gap-y-2 dark:bg-[#1f1f2a] dark:border-[#2a2a35]" data-testid="log-trips-summary">
          <span className={r.small}>
            <b className="font-semibold">{plural(totals.trips, 'trip')}</b>
            {totals.cancelled ? ` · ${totals.cancelled} cancelled` : ''}
          </span>
          <span className={cx(r.small, 'tabular-nums')}>Fares {jmd(totals.fares)}</span>
          {isInDrive ? (
            <span className={cx(r.small, 'tabular-nums')}>
              InDrive fees {jmd(totals.fees)}
              {totals.bonusFees > 0 ? <span data-testid="log-trips-total-bonus"> (bonus paid {jmd(totals.bonusFees)})</span> : null}
            </span>
          ) : null}
          <span className={cx(r.small, 'tabular-nums')}>Driver kept {jmd(totals.kept)}</span>
          <span className={cx(r.small, 'tabular-nums font-semibold')}>Cash collected {jmd(totals.cash)}</span>
        </div>

        {leaving ? (
          <div className="rounded-2xl border border-[#fcd34d] bg-[#fef3c7] p-4 flex flex-wrap items-center gap-3 dark:bg-[#3a2a0a] dark:border-[#92400e]" role="alert" data-testid="log-trips-leave" ref={leaveRef}>
            <p className={cx(r.small, r.amber, 'flex-1 min-w-[200px]')}>
              {leaving === 'one'
                ? `Switch to one trip? The ${plural(count, 'trip')} you typed here will not be saved.`
                : `Close without saving? The ${plural(count, 'trip')} you typed will be lost.`}
            </p>
            <button type="button" className={r.btn} onClick={() => setLeaving(null)}>
              Keep typing
            </button>
            <button type="button" className={r.btnDanger} onClick={() => leave(leaving)}>
              {leaving === 'one' ? 'Switch anyway' : 'Close without saving'}
            </button>
          </div>
        ) : null}

        {saveError ? (
          <div className="rounded-2xl border border-[#ffdad6] bg-[#fff5f4] p-4 dark:bg-[#3b1414] dark:border-[#7f1d1d]" role="alert">
            <p className={cx(r.small, r.red)}>{saveError}</p>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
