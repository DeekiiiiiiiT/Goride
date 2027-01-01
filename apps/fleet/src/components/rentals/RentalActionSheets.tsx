/** The small jobs on a booking and on a car (S16). */
import React, { useState } from 'react';
import { CalendarDays, CircleSlash2, CircleX, NotebookPen, RefreshCw, TriangleAlert, Wrench, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { Rental, RentalCar } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../ui/utils';
import { InfoTip } from '../phone/InfoTip';
import { PickCar } from './NewBooking';
import { btn, Busy, Checks, dangerBtn, Field, inputCls, Month, Note, Plate, Problem, ReasonField, Row, RSheet, StatusChip, TextField, TimeStep, WhenField } from './rentalLook';
import { addDays, atTime, dayOf, dayText, minutesOf, money, plural, rNumber, timeText, today, whenText } from './rentalTime';
import { useLater, useRental, useSave } from './rentalUse';

const who = (r: Rental) => `${rNumber(r.number)} · ${r.renter.name}`;
type P = { rental: Rental; onClose: () => void };

export function ChangeDates({ rental: r, onClose }: P) {
  const { can } = usePermissions();
  const booked = r.status === 'booked';
  const [startAt, setStart] = useState(r.startAt), [dueAt, setDue] = useState(r.dueAt), [side, setSide] = useState<'out' | 'back'>('back'), [allow, setAllow] = useState('');
  const { save, busy, error } = useSave('change_dates');
  const later = useLater(JSON.stringify({ id: r.id, dueAt, ...(booked ? { startAt } : {}) }), 200);
  const good = Date.parse(dueAt) > Date.parse(startAt);
  const quote = useRental('quote', JSON.parse(later), { on: good, keep: true });
  const q = quote.data, same = startAt === r.startAt && dueAt === r.dueAt;
  const earlier = !booked && Date.parse(dueAt) < Date.parse(r.dueAt);
  const extra = q ? q.totalMinor - r.hireMinor : 0;
  const checks = (error?.more.checks ?? []) as Parameters<typeof Checks>[0]['list'];
  const passable = error?.code === 'needs_reason' || (checks.length > 0 && checks.every((c) => c.passable) && can('rentals.override'));
  const go = async () => {
    const out = await save({ id: r.id, version: r.version, dueAt, ...(booked ? { startAt } : {}), ...(allow.trim() ? { overrideReason: allow } : {}) });
    if (!out) return;
    toast.success('Dates changed.');
    onClose();
  };
  return (
    <RSheet title="Change dates" about={who(r)} icon={CalendarDays} busy={busy} onClose={onClose} testId="change-dates"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || same || !good || earlier || Boolean(q?.inTheWay) || quote.isPlaceholderData || !q} onClick={() => void go()}><Busy on={busy}>Save dates</Busy></button></>}>
      {booked ? (
        <div role="tablist" aria-label="Which day to change" className="grid grid-cols-2 gap-3">
          {([['out', 'Out', startAt], ['back', 'Back', dueAt]] as const).map(([k, n, at]) => <button key={k} type="button" role="tab" aria-selected={side === k} onClick={() => setSide(k)} className={cn('rounded-[18px] border-[1.5px] p-3 text-left', side === k ? 'border-[#4f46e5] shadow-[0_0_0_3px_#e0e7ff]' : 'border-[#d7dbe8]')}><span className="block text-[13px] text-[#64748b]">{n}</span><span className="block text-[16px] font-bold">{dayText(at)}</span><span className="text-[13px] text-[#475569]">{timeText(at)}</span></button>)}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[18px] bg-[#f5f6fb] p-3"><span className="block text-[13px] text-[#64748b]">Back now</span><span className="block text-[16px] font-bold">{dayText(r.dueAt)}</span><span className="text-[13px] text-[#475569]">{timeText(r.dueAt)}</span></div>
          <div className="rounded-[18px] border-[1.5px] border-[#4f46e5] p-3"><span className="block text-[13px] text-[#64748b]">New</span><span className="block text-[16px] font-bold">{dayText(dueAt)}</span><span className="text-[13px] text-[#475569]">{timeText(dueAt)}</span></div>
        </div>
      )}
      <Month key={side} from={dayOf(startAt)} to={dayOf(dueAt)} dot={dayOf(r.dueAt)} min={booked ? today() : dayOf(r.dueAt) > today() ? dayOf(r.dueAt) : today()} onPick={(d) => (booked && side === 'out' ? (setStart(atTime(d, minutesOf(startAt))), setSide('back')) : setDue(atTime(d, minutesOf(dueAt))))} />
      {booked ? <TimeStep label="Out at" at={startAt} onChange={setStart} /> : null}
      <TimeStep label="Back at" at={dueAt} onChange={setDue} />
      {!good ? <Note role="alert" tone="rose">The return has to be after the pickup.</Note> : earlier ? <Note role="alert" tone="amber">The car is out. If it comes back early, take it back early. The agreed price stays.</Note> : null}
      {q && !same && good && !earlier ? (
        q.inTheWay ? <Note role="alert" tone="rose" icon={TriangleAlert}>Not free. {q.inTheWay.say}</Note> : (
          <div className="space-y-2.5 rounded-2xl bg-[#f5f6fe] p-4">
            <Note tone="emerald">The car is free.</Note>
            <Row label={`${plural(q.oldDays, 'day')} now`}>{money(q.oldMinor)}</Row><Row label={plural(q.days, 'day')}>{money(q.totalMinor)}</Row>
            <Row label={extra < 0 ? 'Less to pay' : 'Extra to pay'} big>{money(Math.abs(extra))}</Row>
          </div>
        )
      ) : null}
      <Checks list={checks} />
      {passable ? <ReasonField label="Allow it anyway? Say why" value={allow} onChange={setAllow} picks={['Known customer', 'Checked with the owner']} /> : null}
      <Problem fail={error && !checks.length ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}

export function ChangeCar({ rental: r, onClose }: P) {
  const [vehicleId, setCar] = useState<string | null>(null), [reason, setReason] = useState('');
  const { save, busy, error } = useSave('change_car');
  const free = useRental('free', { startAt: r.startAt, dueAt: r.dueAt, rentalId: r.id });
  const go = async () => {
    if (!(await save({ id: r.id, version: r.version, vehicleId, reason }))) return void free.refetch();
    toast.success('Car changed.');
    onClose();
  };
  return (
    <RSheet title="Change car" about={who(r)} icon={RefreshCw} busy={busy} onClose={onClose} testId="change-car"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !vehicleId} onClick={() => void go()}><Busy on={busy}>Change car</Busy></button></>}>
      <div className="flex flex-wrap items-center gap-2 text-[15px]"><Plate>{r.car.plate}</Plate><strong>{r.car.name}</strong><span className="text-[#475569]">{money(r.hireMinor)}</span></div>
      {r.carNotBack ? <Note tone="amber" icon={TriangleAlert}>This car isn't back yet.</Note> : r.clash ? <Note tone="amber" icon={TriangleAlert}>This car is {r.clash === 'shop' ? 'in the shop' : 'off the road'} on these dates.</Note> : null}
      {free.isError ? <Note role="alert" tone="rose">{free.error.message}</Note> : <PickCar title="Free cars" cars={free.data?.cars ?? null} value={vehicleId} onPick={setCar} now={r.hireMinor} skip={r.car.id} />}
      <ReasonField needed={false} value={reason} onChange={setReason} picks={['Car not back', 'In the shop', 'Renter asked']} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function EndBooking({ rental: r, how, onClose }: P & { how: 'cancel' | 'no_show' }) {
  const cancel = how === 'cancel', fee = cancel ? r.cancelFeeMinor : r.noShowFeeMinor, held = Math.max(0, r.money.paidMinor - r.money.refundedMinor) + r.money.depositHeldMinor;
  const [reason, setReason] = useState('');
  const { save, busy, error } = useSave(how);
  const early = !cancel && Date.now() < Date.parse(r.startAt);
  const go = async () => {
    if (!(await save({ id: r.id, version: r.version, reason }))) return;
    toast.success(cancel ? 'Booking cancelled. The car is free.' : 'Marked not picked up. The car is free.');
    onClose();
  };
  return (
    <RSheet title={cancel ? 'Cancel booking' : 'Not picked up'} about={who(r)} icon={XCircle} tone="rose" busy={busy} onClose={onClose}
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Keep booking</button><button type="button" className={dangerBtn} disabled={busy || !reason.trim() || early} onClick={() => void go()}><Busy on={busy}>{cancel ? 'Cancel booking' : 'Not picked up'}</Busy></button></>}>
      <div className="space-y-2 rounded-2xl bg-[#f5f6fb] p-4"><Row label="Agreed fee">{money(fee)}</Row><Row label="Paid so far">{money(held)}</Row></div>
      {held > 0 ? <Note tone="indigo">You settle the money next.</Note> : null}
      {early ? <Note tone="amber">The pickup is {whenText(r.startAt)}. It can't be marked before then.</Note> : null}
      <ReasonField value={reason} onChange={setReason} picks={cancel ? ['Changed plans', 'Found another car', "Can't reach them"] : ["Didn't come", "Can't reach them"]} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function OffRoadSheet({ cars, vehicleId, onClose }: { cars: RentalCar[]; vehicleId?: string; onClose: () => void }) {
  const [car, setCar] = useState(vehicleId ?? ''), [from, setFrom] = useState(() => atTime(today(), Math.floor(minutesOf(Date.now()) / 30) * 30)), [open, setOpen] = useState(false), [until, setUntil] = useState(() => atTime(today(), 1410)), [reason, setReason] = useState('');
  const { save, busy, error } = useSave('off_road');
  const span = { from: dayOf(from), to: dayOf(open ? from : until) };
  const good = open || Date.parse(until) > Date.parse(from);
  // The calendar gives up to 62 days at a time. With no end, or a later one, the note says how far it looked.
  const far = addDays(span.from, 61), whole = !open && span.to <= far, seen = whole ? span.to : far;
  const look = useRental('calendar', { from: span.from, to: seen }, { on: good && Boolean(car) }).data?.cars.find((c) => c.id === car);
  const clash = look?.bars.filter((b) => b.rental && ['booked', 'out'].includes(b.rental.status) && Date.parse(b.from) < (open ? Infinity : Date.parse(until)) && Date.parse(b.heldUntil ?? b.until ?? b.from) > Date.parse(from)) ?? [];
  const go = async () => {
    const out = await save({ vehicleId: car, from, until: open ? null : until, reason });
    if (!out) return;
    if (out.clash) toast.warning('Saved. A booking is on those dates: change its car.');
    else toast.success('Off the road.');
    onClose();
  };
  return (
    <RSheet title="Off the road" icon={CircleSlash2} tone="violet" busy={busy} onClose={onClose} testId="off-road"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !car || !good || !reason.trim()} onClick={() => void go()}><Busy on={busy}>Save</Busy></button></>}>
      <Field label="Car">{(a) => <select {...a} value={car} onChange={(e) => setCar(e.target.value)} className={cn(inputCls, '!text-[16px]')}><option value="">Pick a car</option>{cars.map((c) => <option key={c.id} value={c.id}>{[c.plate, c.name, c.year].filter(Boolean).join(' ')}</option>)}</select>}</Field>
      <WhenField label="From" value={from} onChange={setFrom} />
      {open ? null : <WhenField label="Until" value={until} onChange={setUntil} min={dayOf(from)} error={good ? (error?.field === 'until' ? error.message : null) : 'The end has to be later.'} />}
      <label className="flex min-h-12 cursor-pointer items-center gap-3 text-[15px] font-semibold"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="h-5 w-5 accent-[#4f46e5]" />I don't know when it ends</label>
      <ReasonField value={reason} onChange={setReason} picks={['Own use', 'Waiting on parts', 'Papers', 'Other']} />
      {clash.length ? <Note role="status" tone="amber" icon={TriangleAlert}>{clash.map((b) => `${rNumber(b.rental!.number)} ${b.rental!.renter.name}, ${dayText(b.from)}`).join('. ')} is on these dates.</Note> : car && look && good ? <Note role="status" tone={whole ? 'emerald' : 'sky'}>{whole ? 'No bookings in the way.' : `No bookings up to ${dayText(seen)}.`}</Note> : null}
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}

export type HoldLook = { id: string; kind: 'shop' | 'off_road'; from: string; until: string | null; reason: string | null; clash?: boolean };
export function HoldSheet({ car, hold, onClose, onNavigate }: { car: RentalCar; hold: HoldLook; onClose: () => void; onNavigate?: (page: string) => void }) {
  const shop = hold.kind === 'shop';
  const { can } = usePermissions();
  const { save, busy, error } = useSave('off_road_end');
  const go = async () => {
    if (!(await save({ holdId: hold.id }))) return;
    toast.success('Back on the road.');
    onClose();
  };
  return (
    <RSheet title={shop ? 'In the shop' : 'Off the road'} icon={shop ? Wrench : CircleSlash2} tone={shop ? 'amber' : 'violet'} busy={busy} onClose={onClose}
      footer={shop ? (onNavigate && can('nav.maintenance') ? <button type="button" className={btn.primary} onClick={() => onNavigate('maintenance-hub')}>Open Maintenance</button> : <button type="button" className={btn.secondary} onClick={onClose}>Close</button>) : can('rentals.manage') ? <><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Close</button><button type="button" className={btn.primary} disabled={busy} onClick={() => void go()}><Busy on={busy}>Back on the road</Busy></button></> : undefined}>
      <div className="flex flex-wrap items-center gap-2"><Plate>{car.plate}</Plate><strong className="text-[16px]">{car.name} {car.year}</strong><StatusChip status={hold.kind} /></div>
      <div className="space-y-2 rounded-2xl bg-[#f5f6fb] p-4"><Row label="From">{whenText(hold.from)}</Row><Row label="Until">{hold.until ? whenText(hold.until) : 'Not known yet'}</Row>{hold.reason ? <Row label="Why"><span className="whitespace-normal">{hold.reason}</span></Row> : null}</div>
      {hold.clash ? <Note tone="amber" icon={TriangleAlert}>A booking is on these dates.</Note> : null}
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function NoteSheet({ rental: r, onClose }: P) {
  const [note, setNote] = useState(r.note ?? ''), [place, setPlace] = useState(r.pickupPlace ?? '');
  const { save, busy, error } = useSave('note');
  const go = async () => { if (await save({ id: r.id, version: r.version, note, pickupPlace: place })) onClose(); };
  return (
    <RSheet title="Note and pickup place" about={who(r)} icon={NotebookPen} busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy} onClick={() => void go()}><Busy on={busy}>Save</Busy></button></>}>
      <TextField label="Pickup place" value={place} onChange={setPlace} maxLength={160} /><TextField label="Note" value={note} onChange={setNote} maxLength={1000} rows={3} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function UndoHandOver({ rental: r, onClose }: P) {
  const [reason, setReason] = useState('');
  const { save, busy, error } = useSave('undo_hand_over');
  const go = async () => { if (!(await save({ id: r.id, version: r.version, reason }))) return; toast.success('Hand over undone. It is booked again.'); onClose(); };
  return (
    <RSheet title="Undo hand over" about={who(r)} icon={CircleX} tone="rose" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Keep it</button><button type="button" className={dangerBtn} disabled={busy || !reason.trim()} onClick={() => void go()}><Busy on={busy}>Undo hand over</Busy></button></>}>
      <p className="text-[15px] leading-6 text-[#334155]">Use this when the car never left. Money already taken stays on the booking. <InfoTip label="How long">It can be undone for one hour after the hand over.</InfoTip></p>
      <ReasonField value={reason} onChange={setReason} picks={['Wrong booking', 'Renter changed their mind', 'Car has a problem']} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}
