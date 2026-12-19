/**
 * Log trips — type a driver's whole day in one go (Stitch "Log trips", docs/stitch/log-trips-fleet-prompt.txt).
 * Step 1 picks the app (InDrive or Roam); step 2 is one card per trip with every box on show.
 * Each trip is saved through createManualTrip, the same maths as the one-trip form.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Calendar, Car, Check, ChevronLeft, Info, MapPin, Plus, X } from 'lucide-react';
import { api as ledgerApi } from '@roam/platform-ops-ui';
import { api } from '../../../services/api';
import { createManualTrip } from '../../../utils/tripFactory';
import type { Trip } from '../../../types/data';
import { LocationInput } from '../../ui/LocationInput';
import { fieldClass } from '../../reports/Overlay';
import { Plate, cx, plural, r } from '../../reports/reportsUi';
import { jmd } from '../ledgerUi';
import { btn } from '../ledgerPhone';
import {
  dayTotals,
  durationLabel,
  hasProblems,
  indriveSplit,
  isBlank,
  lineProblems,
  lineToInput,
  looksLogged,
  money,
  newLine,
  nextLineTime,
  timeLabel,
  type LineProblems,
  type PayMethod,
  type TripKind,
  type TripLine,
  type TripPlatform,
  withAutoFee,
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
  platform?: TripPlatform;
}

const TZ = 'America/Jamaica';
const MEMORY_KEY = 'roam_log_trips_last';
/** InDrive's fee % is kept on this computer so the next visit starts with it. */
const FEE_PCT_KEY = 'roam_indrive_fee_pct';

function readFeePct(): string {
  try {
    return localStorage.getItem(FEE_PCT_KEY) || '';
  } catch {
    return '';
  }
}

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

/** "7:05 am" */
function ampm(hhmm: string): string {
  return timeLabel(hhmm).toLowerCase();
}

/** "Half Way Tree, Kingston" → "Half Way Tree" for the one-line summary. */
function placeName(text: string): string {
  return text.split(',')[0].trim();
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
}

function stopId(): string {
  return `stop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** What the driver keeps on one trip (cancel fee on a cancelled trip). */
function keptOn(line: TripLine, platform: TripPlatform): number {
  if (line.kind === 'cancelled') return money(line.cancelFee) > 0 ? money(line.cancelFee) : 0;
  const fare = money(line.fare) > 0 ? money(line.fare) : 0;
  if (platform === 'InDrive') return money(line.kept) >= 0 ? money(line.kept) : 0;
  return fare;
}

function errorBox(bad?: string) {
  return bad ? '!border-[#ba1a1a] focus:!ring-[#ba1a1a]/30 dark:!border-[#ffb4ab]' : '';
}

const TEAL_ON = 'bg-[#ccfbf1] border-[#5eead4] text-[#0f766e] dark:bg-[#042f2e] dark:border-[#115e59] dark:text-[#5eead4]';
const INDIGO_ON = 'bg-[#e2dfff] border-[#c3c0ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:border-[#3730a3] dark:text-[#a5b4fc]';
/** A box Roam filled in itself (the person can still type over it). */
const AUTO_BOX = '!bg-[#f6f6ff] dark:!bg-[#1f1f2a]';
const TEAL_TEXT = 'text-[#0f766e] dark:text-[#5eead4]';

function Problem({ text }: { text?: string }) {
  if (!text) return null;
  return <p className={cx(r.xs, r.red, 'mt-1')}>{text}</p>;
}

function Field({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={htmlFor} className={cx(r.small, r.muted, 'block mb-1.5 font-medium')}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** Soft pill toggle: the chosen part is filled. */
function Toggle<T extends string>({
  value,
  options,
  onChange,
  label,
  onClass,
  testPrefix,
}: {
  value: T | '';
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
  onClass?: (v: T) => string;
  testPrefix?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-[#f2f3ff] border border-[#c7c4d8]/70 dark:bg-[#0b0b14] dark:border-[#2a2a35]"
    >
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            data-testid={testPrefix ? `${testPrefix}-${o.value}` : undefined}
            onClick={() => onChange(o.value)}
            className={cx(
              'inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-4 rounded-lg border text-[14px] font-medium transition-colors',
              on
                ? onClass?.(o.value) || 'bg-[#ffffff] border-transparent text-[#3525cd] shadow-[0_1px_3px_rgba(19,27,46,0.12)] dark:bg-[#16161f] dark:text-[#a5b4fc]'
                : 'border-transparent text-[#464555] hover:text-[#131b2e] dark:text-[#a1a1aa] dark:hover:text-[#f8fafc]',
            )}
          >
            {on && onClass ? <Check className="w-4 h-4" aria-hidden="true" /> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Row({ label, children, last }: { label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div
      className={cx(
        'grid gap-2 sm:gap-4 sm:grid-cols-[72px_minmax(0,1fr)] py-4',
        !last && 'border-b border-[#c7c4d8]/50 dark:border-[#2a2a35]',
      )}
    >
      <p className={cx(r.label, r.muted, 'sm:pt-8')}>{label}</p>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Arrow() {
  return <ArrowRight className="w-4 h-4 shrink-0 text-[#777587] self-center sm:self-start sm:mt-[42px]" aria-hidden="true" />;
}

function PlatformChip({ platform }: { platform: TripPlatform }) {
  return (
    <span
      className={cx(
        'inline-flex items-center px-3 py-1 rounded-full border text-[13px] font-semibold',
        platform === 'InDrive' ? TEAL_ON : INDIGO_ON,
      )}
    >
      {platform}
    </span>
  );
}

/** The window frame: in-app, never a browser pop-up. Escape and the dimmed page both ask to leave. */
function Window({
  width,
  label,
  onEscape,
  header,
  footer,
  children,
  testId,
  overlay,
  phoneFooterOnly,
}: {
  phoneFooterOnly?: boolean;
  width: number;
  label: string;
  onEscape: () => void;
  header: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  overlay?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  useEffect(() => {
    ref.current?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escapeRef.current();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  return (
    <div className="fixed inset-0 z-[80] flex items-stretch lg:items-center justify-center p-0 lg:p-6">
      <div className="absolute inset-0 hidden lg:block bg-[#131b2e]/40 backdrop-blur-[1px]" onClick={onEscape} aria-hidden="true" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        className={cx(
          // Phone: a full-screen step (Stitch file 13 screens 82–84). Desktop: the centred window.
          'relative w-full h-[100dvh] lg:h-auto lg:max-h-[94vh] flex flex-col lg:rounded-[24px] bg-[#ffffff] lg:shadow-[0_24px_64px_rgba(19,27,46,0.24)] outline-none dark:bg-[#16161f]',
          r.text,
        )}
        style={{ maxWidth: width }}
      >
        <div className="lg:hidden px-4 pt-[max(12px,env(safe-area-inset-top,0px))]">
          <button type="button" className={cx(btn.secondary, '!h-11 !px-3')} onClick={onEscape}>
            <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Back
          </button>
        </div>
        <div className="px-4 sm:px-8 pt-3 lg:pt-7 pb-4 sm:pb-5">{header}</div>
        <div className="px-4 sm:px-8 pb-6 overflow-y-auto overscroll-contain flex-1">{children}</div>
        {footer ? (
          <div className={cx(phoneFooterOnly && 'lg:hidden', 'px-4 sm:px-8 pt-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] lg:pb-4 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]')}>{footer}</div>
        ) : null}
        {overlay}
      </div>
    </div>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={cx(r.btn, 'hidden lg:inline-flex')} onClick={onClick} aria-label="Close">
      Close <X className="w-4 h-4" aria-hidden="true" />
    </button>
  );
}

/** Step 1: which app were these trips on? */
function AppPicker({ onPick, onClose }: { onPick: (p: TripPlatform) => void; onClose: () => void }) {
  const card =
    'group text-left rounded-[20px] border border-[#c7c4d8] bg-[#ffffff] p-5 sm:p-6 min-h-[200px] flex flex-col gap-3 shadow-[0_1px_2px_rgba(19,27,46,0.04),0_8px_24px_rgba(19,27,46,0.06)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(19,27,46,0.12)] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/40 dark:bg-[#1f1f2a] dark:border-[#2a2a35]';
  return (
    <Window
      width={640}
      label="Log trips"
      onEscape={onClose}
      testId="log-trips-dialog"
      header={
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[24px] leading-[32px] font-semibold tracking-[-0.01em]">Log trips</h2>
            <p className={cx(r.body, r.muted, 'mt-1')}>Which app were these trips on?</p>
          </div>
          <CloseButton onClick={onClose} />
        </div>
      }
      phoneFooterOnly
      footer={
        <div>
          <button type="button" className={cx(btn.secondary, 'w-full')} onClick={onClose}>
            Cancel
          </button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <button type="button" className={card} onClick={() => onPick('InDrive')} data-testid="log-trips-pick-InDrive">
          <span className="flex items-center gap-3">
            <span className="w-14 h-14 rounded-2xl bg-[#0f766e] text-[#ffffff] flex items-center justify-center">
              <Car className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="text-[20px] font-semibold">InDrive</span>
          </span>
          <span className={cx(r.body, r.muted, 'flex-1')}>
            Fare, fee % and My income. Roam works out what the bonus and the InDrive balance paid.
          </span>
          <span className={cx('self-start inline-flex px-3 py-1 rounded-full', r.xs, TEAL_ON)}>Updates the InDrive Wallet</span>
        </button>
        <button type="button" className={card} onClick={() => onPick('Roam')} data-testid="log-trips-pick-Roam">
          <span className="flex items-center gap-3">
            <span className="w-14 h-14 rounded-2xl bg-[#4f46e5] text-[#ffffff] flex items-center justify-center">
              <Car className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="text-[20px] font-semibold">Roam</span>
          </span>
          <span className={cx(r.body, r.muted, 'flex-1')}>Fare and km for trips taken on the Roam app.</span>
          <span className={cx('self-start inline-flex px-3 py-1 rounded-full', r.xs, INDIGO_ON)}>No platform fee</span>
        </button>
      </div>
      <p className={cx(r.body, r.muted, 'mt-5 flex items-center gap-2')}>
        <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
        Uber trips come in from the Uber upload, not from here.
      </p>
    </Window>
  );
}

type Leaving = null | 'close' | 'one' | 'switch';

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
  const [platform, setPlatform] = useState<TripPlatform | null>(null);
  const [driverId, setDriverId] = useState<string>(() =>
    memory.driverId && drivers.some((d) => d.id === memory.driverId) ? memory.driverId : '',
  );
  const [carOverride, setCarOverride] = useState<string | null>(null);
  const [changingCar, setChangingCar] = useState(false);
  const [day, setDay] = useState(today);
  const [payment, setPayment] = useState<PayMethod>('Cash');
  /** InDrive's fee % rarely changes, so each new trip starts with the last one typed. */
  const [lines, setLines] = useState<TripLine[]>(() => [{ ...newLine(), feePct: readFeePct() }]);
  const [openKey, setOpenKey] = useState<string>(() => lines[0].key);
  const [showProblems, setShowProblems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [closedByServer, setClosedByServer] = useState(false);
  /** Typed trips are never thrown away without asking. */
  const [leaving, setLeaving] = useState<Leaving>(null);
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
  }, [lines, openKey]);

  const driver = drivers.find((d) => d.id === driverId);
  const assignedCar = vehicles.find((v) => v.currentDriverId && v.currentDriverId === driverId);
  const carId = carOverride ?? assignedCar?.id ?? '';
  const car = vehicles.find((v) => v.id === carId);
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(day);

  const weekQuery = useQuery({
    queryKey: ['payWeekStatus', driverId, day],
    queryFn: () => api.getPayWeekStatus(driverId, day),
    enabled: !!platform && !!driverId && validDay,
    staleTime: 30_000,
  });
  const weekClosed = closedByServer || weekQuery.data?.status === 'closed';

  const dayTripsQuery = useQuery({
    queryKey: ['ledger', 'trips', 'logTripsDay', driverId, day],
    queryFn: () => ledgerApi.getTripsFiltered({ driverId, startDate: day, endDate: day, limit: 200, offset: 0 }),
    enabled: !!platform && !!driverId && validDay,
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

  const plat: TripPlatform = platform ?? 'InDrive';
  const isInDrive = plat === 'InDrive';
  const filled = lines.filter((l) => !isBlank(l));
  const problems = useMemo(
    () => Object.fromEntries(lines.map((l) => [l.key, isBlank(l) ? {} : lineProblems(l, plat)])) as Record<string, LineProblems>,
    [lines, plat],
  );
  const badLines = lines
    .map((l, i) => ({ n: i + 1, l, p: problems[l.key] || {} }))
    .filter((x) => !isBlank(x.l) && hasProblems(x.p));
  const totals = dayTotals(lines, plat, payment);
  const count = filled.length;

  let blocker: string | null = null;
  if (!driverId) blocker = 'Pick a driver first';
  else if (!day || day > today) blocker = 'Pick a day that is not in the future';
  else if (weekClosed) blocker = 'This week is closed';
  else if (count === 0) blocker = 'Type at least one trip';
  else if (badLines.length === 1)
    blocker = `Trip ${badLines[0].n}: ${Object.values(badLines[0].p)
      .map((m) => String(m).charAt(0).toLowerCase() + String(m).slice(1))
      .join(' · ')}`;
  else if (badLines.length > 1) blocker = `Fix the red boxes on trips ${badLines.map((b) => b.n).join(', ')}`;

  function updateLine(key: string, fn: (l: TripLine) => TripLine) {
    setLines((prev) => prev.map((l) => (l.key === key ? fn(l) : l)));
  }

  function patch(key: string, change: Partial<TripLine>) {
    updateLine(key, (l) => ({ ...l, ...change }));
  }

  /** Picking an address also fills Km (until the person types their own). */
  function patchPlace(key: string, change: (l: TripLine) => Partial<TripLine>) {
    updateLine(key, (l) => withAutoKm({ ...l, ...change(l) }));
  }

  /** Typing over an address drops its map point and the km worked out from it. */
  function typedPlace(l: TripLine): Partial<TripLine> {
    return l.kmTyped ? {} : { km: '' };
  }

  function pickKind(key: string, kind: TripKind) {
    // A cancelled trip has no dropoff time.
    patch(key, kind === 'cancelled' ? { kind, endTime: '' } : { kind });
  }

  function openLine(key: string) {
    focusKey.current = key;
    setOpenKey(key);
  }

  function addLine() {
    const lastPct = [...lines].reverse().find((l) => l.feePct.trim() && !l.feePctAuto)?.feePct ?? readFeePct();
    const line = { ...newLine(nextLineTime(lines)), feePct: lastPct };
    focusKey.current = line.key;
    setLines((prev) => [...prev, line]);
    setOpenKey(line.key);
  }

  function removeLine(key: string) {
    if (lines.length === 1) {
      const fresh = { ...newLine(), feePct: readFeePct() };
      setLines([fresh]);
      setOpenKey(fresh.key);
      return;
    }
    const at = lines.findIndex((l) => l.key === key);
    const rest = lines.filter((l) => l.key !== key);
    setLines(rest);
    if (key === openKey) setOpenKey(rest[Math.min(at, rest.length - 1)].key);
  }

  /** Enter goes to the next box; from the last box, to the next trip (adding one at the end). */
  function onCardKey(e: React.KeyboardEvent<HTMLDivElement>, key: string) {
    if (e.key !== 'Enter' || e.shiftKey) return;
    const el = e.target as HTMLElement;
    if (el.tagName !== 'INPUT') return;
    if (e.defaultPrevented) return; // Enter picked an address suggestion
    e.preventDefault();
    const boxes = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input:not([disabled])'));
    const at = boxes.indexOf(el as HTMLInputElement);
    if (at >= 0 && at < boxes.length - 1) {
      boxes[at + 1].focus();
      return;
    }
    const i = lines.findIndex((l) => l.key === key);
    const next = lines[i + 1];
    if (next) openLine(next.key);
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

  function switchApp() {
    const fresh = { ...newLine(), feePct: readFeePct() };
    setLines([fresh]);
    setOpenKey(fresh.key);
    setShowProblems(false);
    setSaveError(null);
    setPlatform((p) => (p === 'InDrive' ? 'Roam' : 'InDrive'));
  }

  function leave(how: Exclude<Leaving, null>, sure = false) {
    if (saving) return;
    if (count > 0 && !sure) {
      setLeaving(how);
      return;
    }
    setLeaving(null);
    if (how === 'switch') switchApp();
    else if (how === 'one') onOneTrip({ driverId, day });
    else onClose();
  }

  async function save() {
    setShowProblems(true);
    setSaveError(null);
    if (badLines.length > 0) {
      openLine(badLines[0].l.key);
    }
    if (blocker || !driver || !platform) return;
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
        const lastPct = [...filled].reverse().find((l) => l.feePct.trim() && !l.feePctAuto)?.feePct;
        if (platform === 'InDrive' && lastPct) localStorage.setItem(FEE_PCT_KEY, lastPct);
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
        platform,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Could not save these trips';
      if (/pay week is closed/i.test(msg)) setClosedByServer(true);
      else setSaveError(msg.replace(/^Failed to save trips:\s*/, ''));
    } finally {
      setSaving(false);
    }
  }

  if (!platform) return <AppPicker onPick={setPlatform} onClose={onClose} />;

  const week = weekQuery.data;
  const other: TripPlatform = isInDrive ? 'Roam' : 'InDrive';
  const kinds: TripKind[] = isInDrive ? ['ride', 'courier', 'cancelled'] : ['ride', 'cancelled'];
  const edge = isInDrive ? 'border-l-[#0f766e] dark:border-l-[#5eead4]' : 'border-l-[#4f46e5] dark:border-l-[#818cf8]';
  const numberOn = isInDrive ? 'bg-[#0f766e] text-[#ffffff]' : 'bg-[#4f46e5] text-[#ffffff]';
  const numberOff = isInDrive ? TEAL_ON : INDIGO_ON;
  const showBlocker = !!blocker && (showProblems || weekClosed);
  const tripWord = plural(totals.trips + totals.cancelled, 'trip');

  const leaveText =
    leaving === 'switch'
      ? { title: `Switch to ${other}?`, button: `Switch to ${other}`, extra: ' Switching clears them.' }
      : leaving === 'one'
        ? { title: 'Switch to one trip on a map?', button: 'Switch anyway', extra: '' }
        : { title: 'Leave without saving?', button: 'Leave without saving', extra: '' };

  return (
    <Window
      width={1040}
      label={`Log ${platform} trips`}
      testId="log-trips-dialog"
      onEscape={() => (leaving ? setLeaving(null) : leave('close'))}
      header={
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <PlatformChip platform={platform} />
              <h2 className="text-[22px] sm:text-[24px] leading-[32px] font-semibold tracking-[-0.01em]">Log {platform} trips</h2>
            </div>
            <p className={cx(r.body, r.muted, 'mt-1.5')}>
              {isInDrive
                ? "Type a driver's trips for one day, the way the InDrive app shows them."
                : "Type a driver's Roam trips for one day. Fleet books only — not the Roam driver wallet."}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" className={r.btn} onClick={() => leave('switch')} data-testid="log-trips-switch">
              Switch to {other}
            </button>
            <CloseButton onClick={() => leave('close')} />
          </div>
        </div>
      }
      footer={
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {showBlocker ? (
            <p
              className={cx(r.body, blocker === 'This week is closed' ? r.amber : r.red, 'sm:mr-auto flex items-center gap-2')}
              data-testid="log-trips-blocker"
            >
              {blocker === 'This week is closed' ? null : <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />}
              {blocker}
            </p>
          ) : (
            <div
              className="sm:mr-auto rounded-xl bg-[#f2f3ff] px-4 py-2.5 dark:bg-[#1e1b4b]/60"
              data-testid="log-trips-summary"
            >
              <p className={cx(r.small, r.indigo, 'tabular-nums hidden sm:block')}>
                <b className="font-semibold">{tripWord}</b> · Fares {jmd(totals.fares)}
                {totals.cancelFees > 0 ? ` · Cancel fees ${jmd(totals.cancelFees)}` : ''}
                {isInDrive ? (
                  <>
                    {' '}
                    · InDrive's fees {jmd(totals.fees)}
                    {totals.bonusFees > 0 ? <span data-testid="log-trips-total-bonus"> (bonus paid {jmd(totals.bonusFees)})</span> : null}
                  </>
                ) : null}{' '}
                · Driver kept {jmd(totals.kept)} · <b className="font-semibold">Cash collected {jmd(totals.cash)}</b>
              </p>
              <p className={cx(r.small, r.indigo, 'tabular-nums sm:hidden text-center')}>
                {tripWord} · Driver kept {jmd(totals.kept)}
              </p>
            </div>
          )}
          <p className={cx(r.xs, r.muted, 'hidden lg:block max-w-[120px]')}>Enter goes to the next box</p>
          <div className="flex gap-3">
            <button type="button" className={cx(r.btn, 'flex-1 lg:flex-none !min-h-[52px] lg:!min-h-[44px]')} onClick={() => leave('close')}>
              Cancel
            </button>
            <button
              type="button"
              className={cx(r.btnPrimary, 'flex-1 lg:flex-none !min-h-[52px] lg:!min-h-[44px] px-6')}
              onClick={() => void save()}
              disabled={saving || weekClosed}
              data-testid="log-trips-save"
            >
              {saving ? 'Saving…' : count > 0 ? `Save ${plural(count, 'trip')}` : 'Save trips'}
            </button>
          </div>
        </div>
      }
      overlay={
        leaving ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-4 rounded-t-[24px] sm:rounded-[24px] bg-[#131b2e]/40">
            <div
              role="alertdialog"
              aria-label={leaveText.title}
              data-testid="log-trips-leave"
              className="w-full max-w-[440px] rounded-[20px] bg-[#ffffff] p-6 shadow-[0_24px_64px_rgba(19,27,46,0.24)] dark:bg-[#1f1f2a]"
            >
              <span className="w-11 h-11 rounded-full bg-[#fef3c7] text-[#92400e] flex items-center justify-center dark:bg-[#3a2a0a] dark:text-[#fcd34d]">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-[20px] leading-[28px] font-semibold">{leaveText.title}</h3>
              <p className={cx(r.body, r.muted, 'mt-2')}>
                You typed {plural(count, 'trip')}
                {driver ? ` for ${driver.name}` : ''} on {shortDay(day)}. They are not saved yet.{leaveText.extra}
              </p>
              <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                <button type="button" className={r.btn} onClick={() => setLeaving(null)}>
                  Keep typing
                </button>
                <button type="button" className={r.btnDanger} onClick={() => leave(leaving, true)}>
                  {leaveText.button}
                </button>
              </div>
            </div>
          </div>
        ) : null
      }
    >
      <div className="space-y-4">
        {/* Who, which day, how they were paid */}
        <div className="rounded-[16px] border border-[#c7c4d8]/70 bg-[#f6f6ff] p-4 sm:p-5 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] lg:divide-x lg:divide-[#c7c4d8]/60 dark:bg-[#1f1f2a] dark:border-[#2a2a35] dark:lg:divide-[#2a2a35]">
          <div className="flex gap-3 min-w-0">
            <span
              className={cx('hidden sm:flex w-11 h-11 shrink-0 rounded-full items-center justify-center text-[15px] font-semibold mt-6', INDIGO_ON)}
              aria-hidden="true"
            >
              {driver ? initials(driver.name) : '?'}
            </span>
            <div className="min-w-0 flex-1">
              <Field label="Driver" htmlFor="lt-driver">
                <select
                  id="lt-driver"
                  className={cx(fieldClass, 'font-semibold', showProblems && !driverId && errorBox('x'))}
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
              </Field>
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
          </div>

          <div className="lg:pl-5">
            <Field label="Day" htmlFor="lt-day">
              <div className="relative">
                <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#777587] pointer-events-none" aria-hidden="true" />
                <input
                  id="lt-day"
                  ref={dayRef}
                  type="date"
                  className={cx(fieldClass, 'pl-9')}
                  value={day}
                  max={today}
                  onChange={(e) => pickDay(e.target.value)}
                />
              </div>
            </Field>
            <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="log-trips-week">
              {!driverId ? (
                <span className={cx(r.xs, r.muted)}>Pick a driver to check the pay week</span>
              ) : weekQuery.isLoading ? (
                <span className={cx(r.xs, r.muted)}>Checking the pay week…</span>
              ) : weekQuery.isError && !closedByServer ? (
                <span className={cx(r.xs, r.muted)}>Could not check the pay week — saving will still check it</span>
              ) : (
                <>
                  <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, weekClosed ? r.tone.amber : r.tone.green)}>
                    Pay week {weekClosed ? 'closed' : 'open'}
                  </span>
                  {week ? (
                    <span className={cx(r.xs, r.muted)}>
                      {shortDay(week.weekStart)} – {shortDay(week.weekEnd)}
                    </span>
                  ) : null}
                </>
              )}
            </div>
          </div>

          <div className="lg:pl-5">
            <p className={cx(r.small, r.muted, 'mb-1.5 font-medium')}>Paid in</p>
            <Toggle<PayMethod>
              label="Paid in for the day"
              value={payment}
              options={[
                { value: 'Cash', label: 'Cash' },
                { value: 'Card', label: 'Card' },
              ]}
              onChange={setPayment}
            />
            <p className={cx(r.xs, r.muted, 'mt-2')}>for every trip this day</p>
          </div>
        </div>

        {weekClosed ? (
          <div className="rounded-[16px] border border-[#fcd34d] bg-[#fef3c7] p-4 sm:p-5 dark:bg-[#3a2a0a] dark:border-[#92400e]" data-testid="log-trips-closed">
            <div className="flex gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 text-[#92400e] dark:text-[#fcd34d]" aria-hidden="true" />
              <div className="space-y-3">
                <p className={cx(r.label, r.amber, 'text-[16px]')}>
                  {driver?.name || 'This driver'}'s pay week{week ? ` ${shortDay(week.weekStart)} – ${shortDay(week.weekEnd)}` : ' for this day'} is closed
                </p>
                <p className={cx(r.body, r.amber)}>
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

        {/* The trips: one open card, the rest folded to a line */}
        <fieldset disabled={weekClosed} className={cx('space-y-3 min-w-0', weekClosed && 'opacity-50')}>
          <legend className="sr-only">Trips</legend>
          {lines.map((line, i) => {
            const n = i + 1;
            const p = showProblems ? problems[line.key] || {} : {};
            const bad = hasProblems(p);
            const dupe = looksLogged(line, existing);
            const blank = isBlank(line);
            const cancelled = line.kind === 'cancelled';
            const split = isInDrive && !cancelled ? indriveSplit(line) : null;
            const byBonus = !!split && split.fromBonus > 0.005;
            const bonusChip = byBonus ? (split!.fromBalance > 0.005 ? 'Part paid by bonus' : 'Paid by bonus') : null;
            const kept = keptOn(line, plat);
            const dur = line.endTime && !cancelled ? durationLabel(line.time, line.endTime) : null;
            const route = [line.pickup, line.dropoff].filter((t) => t.trim()).map(placeName).join(' → ');
            const dupeLine = dupe ? (
              <p className={cx(r.small, r.amber, 'flex items-start gap-2')}>
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                {driver?.name?.split(' ')[0] || 'This driver'} already has a {jmd(money(line.fare))} trip at {ampm(line.time)} that day. Check it is not the same trip.
              </p>
            ) : null;

            if (line.key !== openKey) {
              return (
                <div
                  key={line.key}
                  data-testid="log-trips-line"
                  data-folded="true"
                  className={cx(
                    'rounded-[16px] border border-[#c7c4d8]/70 border-l-4 bg-[#ffffff] px-4 py-3 dark:bg-[#16161f] dark:border-[#2a2a35]',
                    edge,
                    bad && '!border-[#ba1a1a] dark:!border-[#ffb4ab]',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className={cx('w-7 h-7 rounded-full flex items-center justify-center text-[13px] font-semibold border', numberOff)}>{n}</span>
                    {blank ? (
                      <span className={cx(r.body, r.muted, 'flex-1')}>Empty trip — it won't be saved</span>
                    ) : (
                      <>
                        <span className={cx(r.body, 'tabular-nums whitespace-nowrap')}>
                          {line.time ? ampm(line.time) : '—'}
                          {line.endTime && !cancelled ? ` → ${ampm(line.endTime)}` : ''}
                        </span>
                        <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, cancelled ? r.tone.amber : r.tone.grey)}>
                          {KIND_LABEL[line.kind]}
                        </span>
                        <span className={cx(r.body, 'flex-1 min-w-[120px] truncate')}>{route || <span className={r.muted}>No places typed</span>}</span>
                        {line.km ? <span className={cx(r.body, r.muted, 'tabular-nums')}>{Math.round(money(line.km))} km</span> : null}
                        {cancelled ? (
                          <span className={cx(r.body, 'font-semibold tabular-nums')}>Cancel fee {jmd(kept)}</span>
                        ) : (
                          <span className={cx(r.body, 'font-semibold tabular-nums')}>{jmd(money(line.fare) > 0 ? money(line.fare) : 0)}</span>
                        )}
                        {bonusChip ? <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, TEAL_ON)}>{bonusChip}</span> : null}
                        {!cancelled ? <span className={cx(r.body, r.green, 'tabular-nums')}>Driver kept {jmd(kept)}</span> : null}
                      </>
                    )}
                    {dupe ? <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, r.tone.amber)}>Looks already logged</span> : null}
                    {bad ? <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, r.tone.red)}>Needs fixing</span> : null}
                    <div className="flex gap-2 ml-auto">
                      {blank ? (
                        <button type="button" className={cx(r.btnDanger, '!min-h-[40px]')} aria-label={`Remove trip ${n}`} onClick={() => removeLine(line.key)}>
                          Remove
                        </button>
                      ) : null}
                      <button type="button" className={cx(r.btn, '!min-h-[40px]')} aria-label={`Edit trip ${n}`} onClick={() => openLine(line.key)}>
                        Edit
                      </button>
                    </div>
                  </div>
                  {dupeLine ? <div className="mt-2 sm:pl-11">{dupeLine}</div> : null}
                  {bad ? <p className={cx(r.small, r.red, 'mt-2 sm:pl-11')}>{Object.values(p).join(' · ')}</p> : null}
                </div>
              );
            }

            return (
              <div
                key={line.key}
                data-testid="log-trips-line"
                data-folded="false"
                className={cx(
                  'rounded-[16px] border border-[#c7c4d8]/70 border-l-4 bg-[#ffffff] px-4 sm:px-6 shadow-[0_1px_2px_rgba(19,27,46,0.04),0_8px_24px_rgba(19,27,46,0.06)] dark:bg-[#16161f] dark:border-[#2a2a35]',
                  edge,
                )}
                onKeyDown={(e) => onCardKey(e, line.key)}
              >
                <div className="flex flex-wrap items-center gap-3 py-4 border-b border-[#c7c4d8]/50 dark:border-[#2a2a35]">
                  <span className={cx('w-8 h-8 rounded-full flex items-center justify-center text-[14px] font-semibold', numberOn)}>{n}</span>
                  <h3 className={r.h3}>Trip {n}</h3>
                  {cancelled ? <span className={cx('inline-flex px-2.5 py-0.5 rounded-full', r.xs, r.tone.amber)}>Cancelled</span> : null}
                  <span className={cx(r.body, r.muted, 'truncate min-w-0 flex-1')}>
                    {[line.time ? ampm(line.time) : '', cancelled ? 'Cancelled' : route].filter(Boolean).join(' · ')}
                  </span>
                  <button type="button" className={r.btnDanger} aria-label={`Remove trip ${n}`} onClick={() => removeLine(line.key)}>
                    Remove trip
                  </button>
                </div>

                {dupeLine ? <div className="pt-3">{dupeLine}</div> : null}

                <Row label="When">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:flex sm:items-start gap-2 sm:gap-3">
                    <Field label="Pickup time" className="sm:w-[160px]">
                      <input
                        ref={(el) => {
                          timeRefs.current[line.key] = el;
                        }}
                        type="time"
                        aria-label={`Trip ${n} pickup time`}
                        className={cx(fieldClass, errorBox(p.time))}
                        value={line.time}
                        onChange={(e) => patch(line.key, { time: e.target.value })}
                      />
                      <Problem text={p.time} />
                    </Field>
                    <Arrow />
                    {cancelled ? (
                      <Field label="Dropoff time" className="sm:w-[260px]">
                        <div className={cx(fieldClass, 'flex items-center bg-[#f2f3ff] text-[#777587] dark:bg-[#1f1f2a]')}>
                          Not needed for a cancelled trip
                        </div>
                      </Field>
                    ) : (
                      <Field label="Dropoff time" className="sm:w-[160px]">
                        <input
                          type="time"
                          aria-label={`Trip ${n} dropoff time`}
                          className={cx(fieldClass, errorBox(p.endTime))}
                          value={line.endTime}
                          onChange={(e) => patch(line.key, { endTime: e.target.value })}
                        />
                        <Problem text={p.endTime} />
                      </Field>
                    )}
                    {dur && !p.endTime ? (
                      <p className={cx(r.body, r.muted, 'col-span-3 sm:mt-[38px]')} data-testid="log-trips-duration">
                        {dur}
                      </p>
                    ) : null}
                  </div>
                </Row>

                <Row label="Trip">
                  <div className="flex flex-wrap items-start gap-4">
                    <Toggle<TripKind>
                      label={`Trip ${n} type`}
                      value={line.kind}
                      options={kinds.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
                      onChange={(k) => pickKind(line.key, k)}
                    />
                    {cancelled ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <span className={cx(r.small, r.muted, 'font-medium')}>Who cancelled</span>
                        <div className={cx('rounded-xl', p.cancelledBy && 'ring-2 ring-[#ba1a1a]')}>
                          <Toggle<'rider' | 'driver'>
                            label={`Trip ${n} who cancelled`}
                            value={line.cancelledBy}
                            options={[
                              { value: 'rider', label: 'Rider' },
                              { value: 'driver', label: 'Driver' },
                            ]}
                            onChange={(v) => patch(line.key, { cancelledBy: v })}
                          />
                        </div>
                        <Problem text={p.cancelledBy} />
                      </div>
                    ) : null}
                  </div>
                </Row>

                <Row label="Money">
                  <div className="flex flex-col md:flex-row md:items-start gap-3 md:gap-4">
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-3 sm:gap-4 min-w-0 flex-1">
                    {cancelled ? (
                      <>
                        <Field label="Cancel fee" className="sm:w-[200px]">
                          <input
                            inputMode="decimal"
                            aria-label={`Trip ${n} cancel fee`}
                            placeholder="J$ (if any)"
                            className={cx(fieldClass, 'tabular-nums')}
                            value={line.cancelFee}
                            onChange={(e) => patch(line.key, { cancelFee: e.target.value })}
                          />
                        </Field>
                        <Field label="Fare it would have been" className="sm:w-[220px]">
                          <input
                            inputMode="decimal"
                            aria-label={`Trip ${n} fare it would have been`}
                            placeholder="J$ (if known)"
                            className={cx(fieldClass, 'tabular-nums')}
                            value={line.fare}
                            onChange={(e) => patch(line.key, { fare: e.target.value })}
                          />
                        </Field>
                      </>
                    ) : (
                      <>
                        <Field label="Fare" className="sm:w-[170px]">
                          <input
                            inputMode="decimal"
                            aria-label={`Trip ${n} fare`}
                            placeholder="J$"
                            className={cx(fieldClass, 'tabular-nums', errorBox(p.fare))}
                            value={line.fare}
                            onChange={(e) => {
                              const fare = e.target.value;
                              updateLine(line.key, (l) => (isInDrive ? withAutoFee({ ...l, fare }) : { ...l, fare }));
                            }}
                          />
                          <Problem text={p.fare} />
                        </Field>
                        {isInDrive ? (
                          <>
                            <Field label="Fee %" className="sm:w-[130px]">
                              <div className="relative">
                                <input
                                  inputMode="decimal"
                                  aria-label={`Trip ${n} fee percent`}
                                  placeholder="Type %"
                                  className={cx(fieldClass, 'tabular-nums pr-8', errorBox(p.feePct), line.feePctAuto && AUTO_BOX)}
                                  value={line.feePct}
                                  onChange={(e) => {
                                    const feePct = e.target.value;
                                    updateLine(line.key, (l) => withAutoFee({ ...l, feePct, feePctAuto: false }));
                                  }}
                                />
                                <span className={cx(r.small, r.muted, 'absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none')}>%</span>
                              </div>
                              {p.feePct ? (
                                <Problem text={p.feePct} />
                              ) : line.feePctAuto ? (
                                <p className={cx(r.xs, r.muted, 'mt-1')}>Worked out from My income</p>
                              ) : null}
                            </Field>
                            <Field label="My income" className="sm:w-[200px]">
                              <input
                                inputMode="decimal"
                                aria-label={`Trip ${n} my income`}
                                placeholder="J$ as the app shows"
                                className={cx(fieldClass, 'tabular-nums', errorBox(p.kept), line.keptAuto && AUTO_BOX)}
                                value={line.kept}
                                onChange={(e) => {
                                  const kept = e.target.value;
                                  updateLine(line.key, (l) => withAutoFee({ ...l, kept, keptAuto: false }));
                                }}
                              />
                              {p.kept ? (
                                <Problem text={p.kept} />
                              ) : (
                                <p className={cx(r.xs, r.muted, 'mt-1')}>
                                  {line.keptAuto ? 'Worked out from Fee % — change it if the bonus paid part' : '"My income" on InDrive\'s trip screen'}
                                </p>
                              )}
                            </Field>
                          </>
                        ) : null}
                        {split ? (
                          <p className={cx(r.small, 'w-full tabular-nums', byBonus ? TEAL_TEXT : r.muted)} data-testid="log-trips-split">
                            InDrive's fee {jmd(split.fee, true)} ({split.pct}%) —{' '}
                            {split.fromBonus > 0.005 && split.fromBalance > 0.005
                              ? `bonus paid ${jmd(split.fromBonus, true)} · InDrive balance paid ${jmd(split.fromBalance, true)}`
                              : split.fromBonus > 0.005
                                ? 'the bonus balance paid all of it'
                                : 'taken from the InDrive balance'}
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>
                    <div className="shrink-0 md:text-right md:pt-6" data-testid="log-trips-line-kept">
                      {bonusChip ? (
                        <span className={cx('inline-flex px-2.5 py-0.5 rounded-full mb-1', r.xs, TEAL_ON)}>{bonusChip}</span>
                      ) : (
                        <p className={cx(r.small, r.muted)}>{cancelled ? 'Cancel fee' : 'Driver kept'}</p>
                      )}
                      <p className={cx('text-[18px] leading-[26px] font-semibold tabular-nums', byBonus ? TEAL_TEXT : r.green)}>
                        {byBonus ? `Driver kept ${jmd(kept, true)}` : jmd(kept)}
                      </p>
                      {!isInDrive && !cancelled ? <p className={cx(r.xs, r.muted)}>No platform fee</p> : null}
                    </div>
                  </div>
                </Row>

                <Row label="Route" last>
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-2 sm:gap-3">
                    <Field label="Pickup" className="sm:flex-1 sm:min-w-[200px]">
                      <LocationInput
                        className={fieldClass}
                        placeholder="Where the trip started"
                        aria-label={`Trip ${n} pickup`}
                        value={line.pickup}
                        onChange={(e) => {
                          const pickup = e.target.value;
                          updateLine(line.key, (l) => ({ ...l, pickup, pickupCoords: undefined, ...typedPlace(l) }));
                        }}
                        onAddressSelect={(addr, lat, lon) =>
                          patchPlace(line.key, () => ({ pickup: addr, pickupCoords: lat != null && lon != null ? { lat, lon } : undefined }))
                        }
                      />
                    </Field>
                    {line.stops.map((s, si) => (
                      <React.Fragment key={s.id}>
                        <Arrow />
                        <Field label={`Stop ${si + 1}`} className="sm:flex-1 sm:min-w-[180px]">
                          <div className="flex gap-2">
                            <LocationInput
                              className={fieldClass}
                              placeholder="Where the trip stopped"
                              aria-label={`Trip ${n} stop ${si + 1}`}
                              value={s.address}
                              onChange={(e) => {
                                const address = e.target.value;
                                updateLine(line.key, (l) => ({
                                  ...l,
                                  stops: l.stops.map((x) => (x.id === s.id ? { ...x, address, coords: undefined } : x)),
                                  ...typedPlace(l),
                                }));
                              }}
                              onAddressSelect={(addr, lat, lon) =>
                                patchPlace(line.key, (l) => ({
                                  stops: l.stops.map((x) =>
                                    x.id === s.id ? { ...x, address: addr, coords: lat != null && lon != null ? { lat, lon } : undefined } : x,
                                  ),
                                }))
                              }
                            />
                            <button
                              type="button"
                              className={cx(r.btn, 'shrink-0 !px-3')}
                              aria-label={`Remove stop ${si + 1} from trip ${n}`}
                              onClick={() => patchPlace(line.key, (l) => ({ stops: l.stops.filter((x) => x.id !== s.id) }))}
                            >
                              Remove stop
                            </button>
                          </div>
                        </Field>
                      </React.Fragment>
                    ))}
                    <Arrow />
                    <Field label="Dropoff" className="sm:flex-1 sm:min-w-[200px]">
                      <LocationInput
                        className={fieldClass}
                        placeholder="Where the trip ended"
                        aria-label={`Trip ${n} dropoff`}
                        value={line.dropoff}
                        onChange={(e) => {
                          const dropoff = e.target.value;
                          updateLine(line.key, (l) => ({ ...l, dropoff, dropoffCoords: undefined, ...typedPlace(l) }));
                        }}
                        onAddressSelect={(addr, lat, lon) =>
                          patchPlace(line.key, () => ({ dropoff: addr, dropoffCoords: lat != null && lon != null ? { lat, lon } : undefined }))
                        }
                      />
                    </Field>
                    <button
                      type="button"
                      className={cx(r.btn, 'sm:mt-[26px]')}
                      onClick={() => patch(line.key, { stops: [...line.stops, { id: stopId(), address: '' }] })}
                      data-testid="log-trips-add-stop"
                    >
                      <MapPin className="w-4 h-4" aria-hidden="true" /> Add a stop
                    </button>
                    <Field label="Km" className="sm:w-[120px]">
                      <input
                        inputMode="decimal"
                        aria-label={`Trip ${n} km`}
                        className={cx(fieldClass, 'tabular-nums')}
                        value={line.km}
                        onChange={(e) => patch(line.key, { km: e.target.value, kmTyped: e.target.value.trim() !== '' })}
                      />
                      {line.km && !line.kmTyped && line.pickupCoords && line.dropoffCoords ? (
                        <p className={cx(r.xs, r.muted, 'mt-1')}>Worked out from the addresses</p>
                      ) : null}
                    </Field>
                  </div>

                  <div className="mt-4 pt-4 border-t border-[#c7c4d8]/50 flex flex-col sm:flex-row sm:items-center gap-3 dark:border-[#2a2a35]">
                    <div className="flex items-center gap-3 sm:flex-1">
                      <label htmlFor={`lt-note-${line.key}`} className={cx(r.small, r.muted, 'font-medium')}>
                        Note
                      </label>
                      <input
                        id={`lt-note-${line.key}`}
                        className={fieldClass}
                        placeholder="Anything to remember about this trip"
                        value={line.note}
                        onChange={(e) => patch(line.key, { note: e.target.value })}
                      />
                    </div>
                  </div>
                </Row>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => addLine()}
            data-testid="log-trips-add"
            className="w-full min-h-[56px] rounded-[16px] border-2 border-dashed border-[#c7c4d8] bg-[#ffffff] hover:bg-[#f6f6ff] transition-colors flex items-center justify-center gap-3 dark:bg-[#16161f] dark:border-[#2a2a35] dark:hover:bg-[#1f1f2a]"
          >
            <span className={cx('inline-flex items-center gap-1.5 text-[15px] font-semibold', r.indigo)}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Add another trip
            </span>
            <span className={cx(r.small, r.muted, 'hidden sm:inline')}>or press Enter in the last box</span>
          </button>
        </fieldset>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <span className={cx(r.small, r.muted)}>Need the route drawn on a map?</span>
          <button type="button" className={cx(r.btn, '!min-h-[40px]')} onClick={() => leave('one')} data-testid="log-trips-one">
            Log one trip on a map
          </button>
        </div>

        {saveError ? (
          <div className="rounded-[16px] border border-[#ffdad6] bg-[#fff5f4] p-4 dark:bg-[#3b1414] dark:border-[#7f1d1d]" role="alert">
            <p className={cx(r.small, r.red)}>{saveError}</p>
          </div>
        ) : null}
      </div>
    </Window>
  );
}
