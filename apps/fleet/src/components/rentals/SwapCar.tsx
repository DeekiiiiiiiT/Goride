/** Giving the renter another car while theirs is out (P46, W27). One page: what comes in, what goes out. */
import React, { useState } from 'react';
import { ArrowDownUp, Camera, Info, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Rental } from '../../services/rentalsService';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { NotOnPhone, PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { StateLoading } from '../vehicles/maintenance-logging/maintLook';

import { KmFuelStep, MarksStep, NextPhoto, PhotosStep, Waiting } from './CarCheckSteps';
import { endCheck, send, SIDES, sixTaken, useCheck, type Check } from './checkStore';
import { PickCar } from './NewBooking';
import { btn, Busy, cardCls, CarPicture, Checks, Choices, headingFont, Note, Plate, Problem, ReasonField, roundBtn, RSheet, smallBtn, Tag } from './rentalLook';
import { FUEL, rNumber } from './rentalTime';
import { useDraft, useRental, useSave } from './rentalUse';
import type { Change } from './CarCheckSteps';

type Car = { id: string; plate: string | null; name: string; year: string | number | null; image: string | null };
export function SwapCar({ rental: r, onClose }: { rental: Rental; onClose: () => void }) {
  const phone = useIsMobile();
  const [d, set, forget] = useDraft<{ car: Car | null; reason: string; nextUse: 'ready' | 'clean' | 'shop' }>(`swap:${r.id}`, () => ({ car: null, reason: '', nextUse: 'shop' }));
  const incoming = useCheck(r, r.car.id, 'in'), going = useCheck(r, d.car?.id ?? null, 'out');
  const free = useRental('free', { startAt: new Date(Math.floor(Date.now() / 300_000) * 300_000).toISOString(), dueAt: r.dueAt, rentalId: r.id }, { on: Date.parse(r.dueAt) > Date.now(), keep: true });
  const checks = useRental('checks', { rentalId: r.id, vehicleId: d.car?.id }, { on: Boolean(d.car) }).data?.checks.filter((c) => c.level === 'stop' && (c.about === 'car' || ['licence', 'blocked'].includes(c.code))) ?? [];
  const went = r.handovers.find((h) => h.kind === 'out' && h.doneAt && !h.undoneAt && h.car.id === r.car.id);
  const { save, busy, error } = useSave('swap_car');
  const [sheet, setSheet] = useState<'pick' | 'in' | 'out' | null>(null), [sending, setSending] = useState(false);
  const whole = (c: Check | null) => sixTaken(c) && Boolean(c!.km) && c!.fuel !== null;
  const ready = whole(incoming.check) && whole(going.check) && d.reason.trim() && !checks.length && Number(incoming.check!.km) >= (went?.km ?? 0);
  const go = async () => {
    setSending(true);
    const ok = (await send(incoming.key)) && (await send(going.key));
    setSending(false);
    if (!ok || !d.car) return;
    if (!(await save({ id: r.id, version: r.version, vehicleId: d.car.id, reason: d.reason, nextUse: d.nextUse }))) return;
    forget();
    void endCheck(incoming.key);
    void endCheck(going.key);
    toast.success(`${r.renter.name} now has ${d.car.plate ?? d.car.name}.`);
    onClose();
  };
  if (!incoming.check) return <StateLoading />;
  const main = <button type="button" className={cn(btn.primary, phone && 'w-full')} disabled={busy || sending || !ready} onClick={() => void go()}><Busy on={busy || sending}>Change car</Busy></button>;
  const Side = ({ name, car, check, on }: { name: string; car: Car | null; check: Check | null; on: () => void }) => {
    const n = SIDES.filter((s) => check?.photos[s]).length;
    return (
      <section className={cn(cardCls, 'min-w-0 space-y-3')}>
        <div className="flex items-center justify-between"><h2 className="text-[15px] font-semibold text-[#475569]">{name}</h2>{car ? <Tag tone={n === 6 ? 'emerald' : 'rose'} icon={Camera}>{n} of 6 photos</Tag> : null}</div>
        {car ? <div className="flex items-center gap-3"><CarPicture car={car} /><span className="min-w-0"><Plate>{car.plate}</Plate><span className="mt-0.5 block text-[16px] font-bold leading-5">{car.name} {car.year}</span></span></div> : null}
        {car && check ? <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-[#f5f6fb] p-3.5"><div><dt className="text-[13px] text-[#475569]">Km</dt><dd className="text-[18px] font-bold tabular-nums">{check.km ? Number(check.km).toLocaleString('en-US') : 'Not set'}</dd></div><div><dt className="text-[13px] text-[#475569]">Fuel</dt><dd className="text-[18px] font-bold">{check.fuel === null ? 'Not set' : FUEL[check.fuel]}</dd></div></dl> : null}
        <div className="flex gap-2.5">{car && name === 'Going out' ? <button type="button" className={smallBtn} onClick={() => setSheet('pick')}>Other car</button> : null}<button type="button" className={cn(whole(check) ? smallBtn : btn.secondary, 'flex-1')} onClick={on}>{!car ? 'Pick a car' : whole(check) ? 'Look again' : 'Photos, km and fuel'}</button></div>
      </section>
    );
  };
  return (
    <div className="mx-auto max-w-[960px] space-y-4" data-testid="swap-car">
      <PhoneTitle title="Change car" cross onBack={onClose} nav={false} />
      <NotOnPhone><div className="flex items-center gap-4"><button type="button" aria-label="Close" className={roundBtn} onClick={onClose}><X className="h-5 w-5" aria-hidden /></button><div><h1 className="text-[32px] font-extrabold leading-10" style={headingFont}>Change car, {rNumber(r.number)}</h1><p className="text-[15px] text-[#475569]">{r.renter.name}</p></div></div></NotOnPhone>
      <Waiting on={incoming.waiting || going.waiting} problem={incoming.problem?.message ?? going.problem?.message} />
      {Date.parse(r.dueAt) <= Date.now() ? <Note role="alert" tone="rose">The return time has passed. Change the dates first.</Note> : null}
      <div className="relative grid gap-4 md:grid-cols-2"><Side name="Coming in" car={r.car} check={incoming.check} on={() => setSheet('in')} /><span aria-hidden className="absolute left-1/2 top-1/2 z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#4f46e5] shadow-md"><ArrowDownUp className="h-5 w-5 md:rotate-90" /></span><Side name="Going out" car={d.car} check={going.check} on={() => setSheet(d.car ? 'out' : 'pick')} /></div>
      <Checks list={checks} />
      <section className={cn(cardCls, 'space-y-4')}>
        <ReasonField value={d.reason} onChange={(reason) => set({ reason })} picks={['Broke down', 'Accident', 'Renter asked']} />
        <Choices columns={3} label={`Where does ${r.car.plate ?? 'the first car'} go?`} value={d.nextUse} onChange={(nextUse) => set({ nextUse })} items={[{ id: 'shop', name: 'To the shop' }, { id: 'clean', name: 'Cleaning' }, { id: 'ready', name: 'Ready' }]} />
        <Note tone="indigo" icon={Info}>The price stays the same. Missing fuel on the first car is charged now.</Note>
      </section>
      <Problem fail={error} onRetry={() => void go()} />
      {phone ? <PhoneFooter>{main}</PhoneFooter> : <div className="flex justify-end">{main}</div>}
      {sheet === 'pick' ? <RSheet title="Which car goes out?" onClose={() => setSheet(null)}>{free.isError ? <Note role="alert" tone="rose">{free.error.message}</Note> : <PickCar plain title="Free now" cars={free.data?.cars ?? null} value={d.car?.id ?? null} skip={r.car.id} onPick={(id) => { const x = free.data!.cars.find((y) => y.id === id)!; set({ car: { id: x.id, plate: x.plate, name: x.name, year: x.year, image: x.image } }); setSheet('out'); }} />}</RSheet> : null}
      {sheet === 'in' ? <CarSheet title="Coming in" check={incoming.check} change={incoming.change} was={{ km: went?.km ?? null, fuel: went?.fuelEighths ?? null }} onClose={() => setSheet(null)} /> : null}
      {sheet === 'out' && going.check ? <CarSheet title="Going out" check={going.check} change={going.change} onClose={() => setSheet(null)} /> : null}
    </div>
  );
}
function CarSheet({ title, check, change, was, onClose }: { title: string; check: Check; change: Change; was?: { km: number | null; fuel: number | null }; onClose: () => void }) {
  return <RSheet full wide title={title} onClose={onClose} testId="car-sheet" footer={sixTaken(check) ? <button type="button" className={btn.primary} onClick={onClose}>Done</button> : <><button type="button" className={btn.secondary} onClick={onClose}>Later</button><NextPhoto check={check} change={change} /></>}><PhotosStep check={check} change={change} /><KmFuelStep showPhoto={false} check={check} change={change} was={was} /><MarksStep check={check} change={change} /></RSheet>;
}
