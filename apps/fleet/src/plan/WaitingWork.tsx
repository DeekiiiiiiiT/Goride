/**
 * Driver work that was kept: sent while a feature was paused, or for a feature that isn't in the plan (screens 10 to 12).
 * Nothing is lost: it is added now, moved to next week, or kept as a note.
 */
import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { MoneyPopup, PlateBox, btn, inputCls, labelCls } from '../components/money/moneyLook';
import { Chip } from '../components/settings/settingsLook';
import { PhoneAlert } from '../components/phone/PhoneFrame';
import { useIsMobile } from '../components/ui/use-mobile';
import { cn } from '../components/ui/utils';
import { api, type HeldDriverWork } from '../services/api';
import { askedWords, dayWords, weekWords } from './planLook';
import { Sym, Tile } from './AskPlan';
import { usePlan } from './PlanContext';
import { featureName } from './PlanPages';

const KINDS: Record<string, { name: string; low: string; photo: string; tile: string; feature: string }> = {
  fuel_fill: { name: 'Fuel fill', low: 'fuel fill', photo: 'Receipt photo', tile: 'fuel', feature: 'fuel' },
  split_fill: { name: 'Split fill', low: 'split fill', photo: 'Receipt photo', tile: 'fuel', feature: 'split_fill' },
  toll_receipt: { name: 'Toll receipt', low: 'toll receipt', photo: 'Receipt photo', tile: 'tolls', feature: 'tolls' },
  service_paper: { name: 'Service paper', low: 'service paper', photo: 'Service paper', tile: 'maintenance', feature: 'service_papers' },
  maintenance_request: { name: 'Service request', low: 'service request', photo: 'Photo', tile: 'maintenance', feature: 'inspections' },
  inspection: { name: 'Inspection', low: 'inspection', photo: 'Photo', tile: 'maintenance', feature: 'inspections' },
  car_kit: { name: 'Car kit', low: 'car kit', photo: 'Photo', tile: 'inventory', feature: 'driver_car_kit' },
  question: { name: 'Question', low: 'question', photo: 'Photo', tile: 'base', feature: 'fuel' },
};
export const isKept = (w: { workType: string }) => w.workType in KINDS;
const WEEKLY = new Set(['fuel_fill', 'split_fill', 'toll_receipt']);
export const NOTE = 'Kept as a note';

/** The Monday of the week it happened in, Jamaica time. */
export function weekOf(iso: string): string {
  const day = new Date(new Date(iso).getTime() - 5 * 3_600_000);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

type Waiting = Pick<HeldDriverWork, 'id' | 'workType' | 'capturedAt' | 'summary'> & { driverName: string | null; vehiclePlate?: string | null };
/** A fill without its money or litres can't go in until someone reads them off the photo. */
const needsNumbers = (w: Waiting) => w.workType === 'fuel_fill' && !(w.summary.amount && w.summary.litres);

/** Every button for kept work, with one place that sends, says what happened and brings the lists up to date. */
function useKept(after?: () => void) {
  const qc = useQueryClient();
  const keys = useRef(new Map<string, string>());
  const [busy, setBusy] = useState<string | null>(null);
  const [typing, setTyping] = useState<Waiting | null>(null);
  const run = async (w: Waiting, what: string, go: (key: string) => Promise<void>, said: string) => {
    const k = `${w.id}:${what}`;
    if (!keys.current.has(k)) keys.current.set(k, crypto.randomUUID());
    setBusy(k);
    try {
      await go(keys.current.get(k)!);
      toast.success(said);
      setTyping(null);
      after?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['held-driver-work'] });
      void qc.invalidateQueries({ queryKey: ['waiting-work'] });
    }
  };
  return {
    busy,
    typing,
    setTyping,
    add: (w: Waiting) => (needsNumbers(w) ? setTyping(w) : void run(w, 'add', (key) => api.decideHeldDriverWork(w.id, 'add_anyway', null, key), 'Added')),
    addTyped: (w: Waiting, typed: Typed) => void run(w, `add${JSON.stringify(typed)}`, (key) => api.decideHeldDriverWork(w.id, 'add_anyway', null, key, typed), 'Added'),
    move: (w: Waiting, week: string) => void run(w, 'move', () => api.moveHeldDriverWork(w.id, week), 'Moved to next week'),
    note: (w: Waiting) => void run(w, 'note', (key) => api.decideHeldDriverWork(w.id, 'dont_add', NOTE, key), NOTE),
    dismiss: (w: Waiting) => void run(w, 'dismiss', (key) => api.decideHeldDriverWork(w.id, 'dont_add', 'Dismissed', key), 'Dismissed'),
  };
}
type Typed = { amount?: number; litres?: number; odometer?: number };

export function KeptWorkCard({ w }: { w: HeldDriverWork }) {
  const plan = usePlan();
  const kept = useKept();
  const kind = KINDS[w.workType];
  const feature = w.feature ?? kind.feature;
  const inPlan = plan.on(feature);
  const photo = w.summary.photos?.[0];
  const week = w.laterWeek ?? (w.capturedAt ? weekOf(w.capturedAt) : null);
  const button = (what: string, label: string, go: () => void, main = false) => (
    <button type="button" disabled={kept.busy !== null} onClick={go} className={cn(main ? btn.primary : btn.secondary, '!w-full !px-3')}>
      {kept.busy === `${w.id}:${what}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{label}
    </button>
  );
  return (
    <li data-testid="kept-work" className="rounded-[20px] border border-[#eef0f6] bg-white p-4 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-slate-800 dark:bg-slate-900">
      {photo ? (
        <a href={photo} target="_blank" rel="noreferrer" aria-label={`Open the ${kind.photo.toLowerCase()}`} className="mb-4 block"><img src={photo} alt="" className="h-36 w-full rounded-[14px] bg-[#f5f6fe] object-cover" /></a>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Tile feature={kind.tile} size={40} />
        <p className="flex-1 text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{kind.name}</p>
        <Chip tone="amber" icon={<Sym name={inPlan ? 'schedule' : 'info'} className="!text-[16px]" />}>{inPlan ? 'Waiting' : `${featureName(feature) === feature ? 'This' : featureName(feature)} isn’t in your plan`}</Chip>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 rounded-[14px] bg-[#f5f6fe] px-3.5 py-2.5 dark:bg-slate-800/60">
        <div className="min-w-0"><p className="truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{w.driverName || 'Driver'}</p><p className="break-words text-[13px] text-[#475569] dark:text-slate-300">{[w.summary.note, w.capturedAt ? askedWords(w.capturedAt) : null].filter(Boolean).join(' · ')}</p></div>
        {w.vehiclePlate ? <PlateBox plate={w.vehiclePlate} className="!bg-white dark:!bg-slate-900" /> : null}
      </div>
      <div className={cn('mt-4 grid gap-3', inPlan && !(week && WEEKLY.has(w.workType)) ? '' : 'grid-cols-2')}>
        {inPlan ? <>{button('add', 'Add now', () => kept.add(w), true)}{week && WEEKLY.has(w.workType) ? button('move', 'Move to next week', () => kept.move(w, week)) : null}</> : <>{button('note', 'Keep as a note', () => kept.note(w))}{button('dismiss', 'Dismiss', () => kept.dismiss(w))}</>}
      </div>
      {kept.typing ? <AddFill w={kept.typing} busy={kept.busy !== null} onClose={() => kept.setTyping(null)} onAdd={(t) => kept.addTyped(w, t)} /> : null}
    </li>
  );
}

/** Reading the numbers off the photos by hand, while photo reading is stopped. */
function AddFill({ w, busy, onClose, onAdd }: { w: Waiting; busy: boolean; onClose: () => void; onAdd: (t: Typed) => void }) {
  const was = (n?: number | null) => (n ? n.toLocaleString('en-US') : '');
  const [litres, setLitres] = useState(was(w.summary.litres)), [total, setTotal] = useState(was(w.summary.amount)), [km, setKm] = useState(was(w.summary.odometer));
  const num = (t: string) => Number(t.replace(/[^0-9.]/g, '')) || undefined;
  const ready = !!num(litres) && !!num(total);
  const field = (label: string, value: string, set: (v: string) => void, before?: string) => (
    <label className="block"><span className={labelCls}>{label}</span><span className="relative block">{before ? <span aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-[#475569]">{before}</span> : null}<input className={cn(inputCls, before && '!pl-11')} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} /></span></label>
  );
  return (
    <MoneyPopup open onOpenChange={(o) => (!o && !busy ? onClose() : undefined)} title="Add this fill" icon={<Tile feature="fuel" />} footer={
      <>
        <button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className={btn.primary} disabled={busy || !ready} onClick={() => onAdd({ litres: num(litres), amount: num(total), odometer: num(km) })}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Add fill</button>
      </>
    }>
      <div className="space-y-4">
        {w.summary.photos?.length ? <div className="grid grid-cols-2 gap-3">{w.summary.photos.slice(0, 4).map((p, i) => <a key={p} href={p} target="_blank" rel="noreferrer" aria-label={`Open photo ${i + 1}`} className="relative block"><img src={p} alt="" className="h-28 w-full rounded-[14px] bg-[#f5f6fe] object-cover" /><span aria-hidden className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-white shadow"><Sym name="zoom_in" className="!text-[20px]" /></span></a>)}</div> : null}
        <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[#f5f6fe] px-3.5 py-2.5 dark:bg-slate-800/60"><div><p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{w.driverName || 'Driver'}</p><p className="text-[13px] text-[#475569] dark:text-slate-300">{w.capturedAt ? askedWords(w.capturedAt) : ''}</p></div>{w.vehiclePlate ? <PlateBox plate={w.vehiclePlate} className="!bg-white" /> : null}</div>
        {field('Litres', litres, setLitres)}
        {field('Total', total, setTotal, 'J$')}
        {field('Kilometres on the dashboard', km, setKm)}
      </div>
    </MoneyPopup>
  );
}

/**
 * Before a week closes: each thing still waiting in it is added now or moved on (rule 10). Shown from the first step,
 * because a fill added late opens the fuel step again. `inBar` = on a phone it waits behind the alert button.
 */
export function WaitingThisWeek({ week, onDone, className, inBar }: { week: string; onDone: () => void; className?: string; inBar?: boolean }) {
  const phone = useIsMobile();
  const { data } = useQuery({ queryKey: ['waiting-work', week], queryFn: () => api.waitingDriverWork(week), staleTime: 15_000 });
  const [open, setOpen] = useState(false);
  const kept = useKept(onDone);
  const items = data ?? [];
  if (!items.length) return null;
  const title = `${items.length} ${items.length === 1 ? 'thing' : 'things'} to settle first`;
  return (
    <>
      {phone && inBar ? <PhoneAlert id="waiting-week" tone="warning" count title={title} actionLabel="See them" opensDetails onAction={() => setOpen(true)} /> : <div data-testid="waiting-week" className={cn('flex flex-col gap-3 rounded-[20px] border border-[#fde68a] bg-[#fffbeb] p-4 md:flex-row md:items-center md:justify-between md:p-5', className)}>
        <p className="flex items-center gap-3 text-[16px] font-semibold text-[#92400e]"><Sym name="front_hand" className="text-[#b45309]" />{title}</p>
        <button type="button" className={btn.primary} onClick={() => setOpen(true)}>See them</button>
      </div>}
      {open ? (
        <MoneyPopup open onOpenChange={setOpen} title={title} description={`Week of ${weekWords(week)}`} icon={<span aria-hidden className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#fef3c7] text-[#b45309]"><Sym name="front_hand" /></span>} footer={<button type="button" className={btn.secondary} onClick={() => setOpen(false)}>Not yet</button>}>
          <ul className="space-y-3">
            {items.map((w) => {
              const kind = w.workType === 'manual_trip' ? { ...KINDS.question, low: 'trip' } : KINDS[w.workType] ?? KINDS.question;
              return (
                <li key={w.id} className="rounded-[16px] border border-[#eef0f6] bg-[#f5f6fe] p-3 dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center gap-3"><Tile feature={kind.tile} size={40} /><div className="min-w-0"><p className="break-words text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{`${w.driverName ?? 'Driver'}, ${kind.low}`}</p><p className="text-[13px] text-[#475569] dark:text-slate-300">{w.capturedAt ? dayWords(w.capturedAt) : ''}</p></div></div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <button type="button" className={cn(btn.secondary, '!w-full !px-3')} disabled={kept.busy !== null} onClick={() => kept.add(w)}>Add now</button>
                    <button type="button" className={cn(btn.secondary, '!w-full !px-3')} disabled={kept.busy !== null} onClick={() => kept.move(w, week)}>Next week</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {kept.typing ? <AddFill w={kept.typing} busy={kept.busy !== null} onClose={() => kept.setTyping(null)} onAdd={(t) => kept.addTyped(kept.typing!, t)} /> : null}
        </MoneyPopup>
      ) : null}
    </>
  );
}

/** On the driver's Notes: what the fleet chose to keep without adding. */
export function KeptNotes({ driverIds }: { driverIds: string[] }) {
  const { data } = useQuery({ queryKey: ['held-driver-work', 'notes'], queryFn: () => api.listHeldDriverWork('resolved'), staleTime: 60_000, retry: false });
  const mine = (data ?? []).filter((w) => isKept(w) && w.decisionReason === NOTE && driverIds.includes(w.driverId));
  if (!mine.length) return null;
  return (
    <ul aria-label="Sent from the driver app" className="mt-4 space-y-3">
      {mine.map((w) => (
        <li key={w.id} className="flex items-center gap-3 rounded-[16px] border border-[#eef0f6] bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <Tile feature={KINDS[w.workType].tile} size={40} />
          <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{KINDS[w.workType].name}</p><p className="break-words text-[13px] text-[#475569] dark:text-slate-300">{[w.summary.note, w.capturedAt ? dayWords(w.capturedAt) : null, w.vehiclePlate].filter(Boolean).join(' · ')}</p></div>
          {w.summary.photos?.[0] ? <a className={btn.secondary} href={w.summary.photos[0]} target="_blank" rel="noreferrer">See photo</a> : null}
        </li>
      ))}
    </ul>
  );
}
