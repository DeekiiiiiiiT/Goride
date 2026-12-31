/** A new booking in four steps (S3). What was picked stays on the device until it is saved or thrown away. */
import React, { useState } from 'react';
import { CarFront, Check, ChevronDown, IdCard, Pencil, Percent, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import type { FreeCar, RenterRow } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { JobFrame } from './JobFrame';
import { RenterForm } from './RenterForm';
import { btn, Busy, CarPicture, Checks, DepositLine, headingFont, Initials, MoneyField, Month, Note, Pass, Plate, Problem, ReasonField, Row, RSheet, smallBtn, Tag, TextField, TimeStep } from './rentalLook';
import { addDays, atTime, dateText, dayOf, dayText, daysApart, initials, minorOf, minutesOf, mixText, money, plural, rNumber, timeText, today, typedOf } from './rentalTime';
import { useDraft, useLater, useRental, useSave } from './rentalUse';

type Person = { id: string; name: string; phone?: string | null; expiry?: string | null; blocked?: boolean };
type D = { step: number; startAt: string; dueAt: string; vehicleId: string | null; renter: Person | null; others: Person[]; discount: string; discountReason: string; cancelFee: string | null; noShowFee: string | null; place: string; note: string; pastReason: string; allow: string };
const roundUp = () => { const m = minutesOf(Date.now()); return Math.min(1410, Math.ceil(m / 30) * 30); };

export function NewBooking({ vehicleId, day, renterId, onClose, onSaved }: { vehicleId: string | null; day: string | null; renterId: string | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { can } = usePermissions();
  const phone = useIsMobile();
  const [d, set, forget] = useDraft<D>(`booking:${vehicleId ?? ''}:${day ?? ''}:${renterId ?? ''}`, () => {
    const start = day && day > today() ? atTime(day, 600) : atTime(today(), roundUp());
    return { step: 1, startAt: start, dueAt: atTime(addDays(dayOf(start), 1), minutesOf(start)), vehicleId, renter: null, others: [], discount: '', discountReason: '', cancelFee: null, noShowFee: null, place: '', note: '', pastReason: '', allow: '' };
  });
  const [side, setSide] = useState<'out' | 'back'>('out');
  const when = { startAt: d.startAt, dueAt: d.dueAt };
  const later = useLater(JSON.stringify(when), 200);
  const good = Date.parse(d.dueAt) > Date.parse(d.startAt) && Date.parse(d.dueAt) > Date.now();
  const free = useRental('free', JSON.parse(later), { on: good, keep: true });
  const given = useRental('renter', { id: renterId }, { on: Boolean(renterId) && !d.renter }).data;
  const renter: Person | null = d.renter ?? (given && !given.removedAt ? { id: given.id, name: given.name, phone: given.phone, expiry: given.licenceExpiry, blocked: Boolean(given.blockedAt) } : null);
  const car = free.data?.cars.find((c) => c.id === d.vehicleId);
  const carOk = car && !car.inTheWay && !car.checks.some((c) => c.level === 'stop');
  const people = [renter, ...d.others].filter((p): p is Person => Boolean(p));
  const checks = useRental('checks', { renterIds: people.map((p) => p.id), ...JSON.parse(later) }, { on: good && people.length > 0 && d.step >= 3 }).data?.checks ?? [];
  const stops = checks.filter((c) => c.level === 'stop');
  const hard = stops.filter((c) => !(c.passable && can('rentals.override')));
  const { save, busy, error } = useSave('book');
  const [sheet, setSheet] = useState<'discount' | 'fees' | 'driver' | 'new' | 'newDriver' | null>(null);
  const past = Date.parse(d.startAt) < Date.now() - 30 * 60_000;
  const days = free.data?.days;
  const discount = minorOf(d.discount) ?? 0, total = car ? car.quote.total - discount : 0;
  const cancelFee = d.cancelFee === null ? free.data?.cancelFeeMinor ?? 0 : minorOf(d.cancelFee) ?? 0, noShowFee = d.noShowFee === null ? free.data?.noShowFeeMinor ?? 0 : minorOf(d.noShowFee) ?? 0;

  const pick = (x: string) => {
    if (side === 'out') {
      const start = atTime(x, minutesOf(d.startAt)), gap = Math.max(1, daysApart(dayOf(d.startAt), dayOf(d.dueAt)));
      set({ startAt: start, dueAt: x < dayOf(d.dueAt) ? d.dueAt : atTime(addDays(x, gap), minutesOf(d.dueAt)) });
      setSide('back');
    } else if (x < dayOf(d.startAt)) set({ startAt: atTime(x, minutesOf(d.startAt)) });
    else set({ dueAt: atTime(x, minutesOf(d.dueAt)) });
  };
  const ready: Record<number, boolean> = { 1: good && Boolean(days) && later === JSON.stringify(when), 2: Boolean(carOk), 3: Boolean(renter) && !hard.length && (!stops.length || Boolean(d.allow.trim())), 4: !past || Boolean(d.pastReason.trim()) };
  const canOpen = (n: number) => Array.from({ length: n - 1 }, (_, i) => ready[i + 1]).every(Boolean);
  const step = canOpen(d.step) || free.isPending ? d.step : [1, 2, 3].find((n) => !ready[n]) ?? 1;
  const book = async () => {
    const out = await save({
      vehicleId: d.vehicleId, renterId: renter!.id, extraDriverIds: d.others.map((o) => o.id), ...when, ...(past ? { pastReason: d.pastReason } : {}), ...(discount ? { discountMinor: discount, discountReason: d.discountReason } : {}),
      cancelFeeMinor: cancelFee, noShowFeeMinor: noShowFee, pickupPlace: d.place, note: d.note, ...(d.allow.trim() && stops.length ? { overrideReason: d.allow } : {}),
    });
    if (!out?.id) return;
    forget();
    toast.success(`${rNumber(out.number!)} is booked.`);
    onSaved(out.id);
  };
  const pass = (
    <Pass car={car ?? null} startAt={good ? d.startAt : null} dueAt={d.dueAt} days={good ? days : undefined}>
      {renter || car ? (
        <div className="space-y-3">
          {renter ? <div className="flex items-center gap-3"><Initials className="h-10 w-10">{initials(renter.name)}</Initials><span className="min-w-0"><span className="block text-[13px] text-[#64748b]">Renter</span><span className="block text-[16px] font-bold leading-5">{renter.name}</span></span></div> : null}
          {car ? <><Row label="Total" big>{money(total)}</Row><DepositLine right={money(car.depositMinor)}>Deposit</DepositLine></> : null}
        </div>
      ) : null}
    </Pass>
  );
  const next = step < 4
    ? <button type="button" className={btn.primary} disabled={!ready[step]} onClick={() => set({ step: step + 1 })}>Next</button>
    : <button type="button" className={btn.primary} disabled={busy || !ready[4]} onClick={() => void book()}><Busy on={busy}>Save booking</Busy></button>;

  return (
    <>
      <JobFrame title="New booking" testId="new-booking" steps={['Dates', 'Car', 'Renter', 'Check']} step={step} canOpen={canOpen} onStep={(n) => set({ step: n })} onClose={onClose} back={step > 1 ? () => set({ step: step - 1 }) : undefined} next={next} pass={pass}
        extra={step === 1 ? (good && days ? <p className="text-[16px] font-bold text-[#0b1026]" role="status">{plural(days, 'day')}</p> : null) : step === 4 && car && phone ? <Row label="Total" big>{money(total)}</Row> : null}>
        {step === 1 ? (
          <div className="space-y-4">
            <h2 className="text-[20px] font-bold leading-7 text-[#0b1026]" style={headingFont}>When?</h2>
            <div role="tablist" aria-label="Which day to pick" className="grid grid-cols-2 gap-3">
              {([['out', 'Out', d.startAt], ['back', 'Back', d.dueAt]] as const).map(([k, name, at]) => (
                <button key={k} type="button" role="tab" aria-selected={side === k} onClick={() => setSide(k)} className={cn('rounded-[18px] border-[1.5px] bg-white p-3.5 text-left', side === k ? 'border-[#4f46e5] shadow-[0_0_0_3px_#e0e7ff]' : 'border-[#d7dbe8]')}>
                  <span className="block text-[13px] text-[#64748b]">{name}</span><span className="block text-[17px] font-bold leading-6 text-[#0b1026]">{dayText(at)}</span><span className="block text-[14px] text-[#475569]">{timeText(at)}</span>
                </button>
              ))}
            </div>
            <div className="rounded-[20px] border border-[#eef0f6] bg-white p-3 md:max-w-[440px]"><Month from={dayOf(d.startAt)} to={dayOf(d.dueAt)} min={side === 'out' ? addDays(today(), -7) : today()} max={addDays(today(), side === 'out' ? 540 : 939)} onPick={pick} /></div>
            <div className="space-y-2 md:max-w-[440px]">
              <TimeStep label="Out at" at={d.startAt} onChange={(startAt) => set({ startAt })} />
              <TimeStep label="Back at" at={d.dueAt} onChange={(dueAt) => set({ dueAt })} />
            </div>
            {!good ? <Note role="alert" tone="rose">{Date.parse(d.dueAt) <= Date.parse(d.startAt) ? 'The return has to be after the pickup.' : 'The return has to be after now.'}</Note> : null}
            {past && good ? <Note tone="amber">This pickup is in the past.</Note> : null}
            {free.isError ? <StateError title="The cars didn't load" message={free.error.message} onRetry={() => void free.refetch()} /> : null}
          </div>
        ) : step === 2 ? <PickCar title="Which car?" cars={free.data?.cars ?? null} value={d.vehicleId} onPick={(id) => set({ vehicleId: id })} /> : step === 3 ? (
          <PickRenter renter={renter} others={d.others} checks={checks} allow={d.allow} onAllow={(allow) => set({ allow })} canAllow={can('rentals.override')}
            onRenter={(renter) => set({ renter, allow: '', others: d.others.filter((o) => o.id !== renter?.id) })} onOthers={(others) => set({ others, allow: '' })} onNew={() => setSheet('new')} onDriver={() => setSheet('driver')} hasStops={stops.length > 0} hard={hard.length > 0} />
        ) : car && renter ? (
          <div className="space-y-5">
            <h2 className="text-[20px] font-bold leading-7 text-[#0b1026]" style={headingFont}>Check</h2>
            {phone ? <Pass car={car} startAt={d.startAt} dueAt={d.dueAt} days={days}><div className="flex items-center gap-3"><Initials className="h-10 w-10">{initials(renter.name)}</Initials><span className="text-[16px] font-bold">{renter.name}{d.others.length ? <span className="block text-[13px] font-normal text-[#475569]">with {d.others.map((o) => o.name).join(', ')}</span> : null}</span></div></Pass> : null}
            <div className="space-y-2.5 rounded-[20px] border border-[#eef0f6] bg-white p-4">
              {priceLines(car).map(([k, v]) => <Row key={k} label={k}>{money(v)}</Row>)}
              {discount ? <Row label={`Discount: ${d.discountReason}`} tone="good">{money(-discount)}</Row> : null}
              <div className="border-t border-[#eef0f6] pt-2.5"><Row label="Total" big>{money(total)}</Row></div>
              <DepositLine right={money(car.depositMinor)}>Deposit</DepositLine>
              {can('rentals.money') ? <button type="button" className={cn(smallBtn, 'w-full')} onClick={() => setSheet('discount')}><Percent className="h-4 w-4" aria-hidden />{discount ? 'Change discount' : 'Add discount'}</button> : null}
            </div>
            <div className="flex items-center gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-4">
              <div className="min-w-0 flex-1 space-y-1.5"><Row label="Fee if cancelled">{money(cancelFee)}</Row><Row label="Fee if not picked up">{money(noShowFee)}</Row></div>
              <button type="button" aria-label="Change the fees" className={cn(smallBtn, '!w-12 !px-0')} onClick={() => setSheet('fees')}><Pencil className="h-4 w-4" aria-hidden /></button>
            </div>
            {past ? <ReasonField label="Why is the pickup in the past?" value={d.pastReason} onChange={(v) => set({ pastReason: v })} picks={['Car already left', 'Added late']} error={error?.field === 'pastReason' ? error.message : null} /> : null}
            <TextField label="Pickup place (optional)" value={d.place} onChange={(place) => set({ place })} maxLength={160} />
            <TextField label="Note (optional)" value={d.note} onChange={(note) => set({ note })} maxLength={1000} rows={2} />
            <Checks list={car.checks} />
            <Problem fail={error} onRetry={() => void book()} />
            {error?.code === 'taken' ? <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => { void free.refetch(); set({ step: 2 }); }}><CarFront className="h-5 w-5" aria-hidden />Pick another car</button> : null}
          </div>
        ) : <StateLoading />}
      </JobFrame>
      {sheet === 'discount' && car ? <DiscountSheet most={car.quote.total} value={d.discount} reason={d.discountReason} onSave={(discount, discountReason) => { set({ discount, discountReason }); setSheet(null); }} onClose={() => setSheet(null)} /> : null}
      {sheet === 'fees' ? <FeesSheet a={cancelFee} b={noShowFee} onSave={(a, b) => { set({ cancelFee: a, noShowFee: b }); setSheet(null); }} onClose={() => setSheet(null)} /> : null}
      {sheet === 'driver' ? <RSheet title="Who else will drive?" icon={UserPlus} onClose={() => setSheet(null)} footer={<button type="button" className={btn.secondary} onClick={() => setSheet('newDriver')}><Plus className="h-5 w-5" aria-hidden />New renter</button>}><FindRenter skip={people.map((p) => p.id)} onPick={(p) => { set({ others: [...d.others, p], allow: '' }); setSheet(null); }} /></RSheet> : null}
      {sheet === 'new' || sheet === 'newDriver' ? <RenterForm onClose={() => setSheet(null)} onSaved={(p) => { if (sheet === 'new') set({ renter: p, allow: '' }); else if (!people.some((x) => x.id === p.id)) set({ others: [...d.others, p], allow: '' }); setSheet(null); }} /> : null}
    </>
  );
}

/** "1 week at J$30,000" */
export function priceLines(p: { quote: FreeCar['quote']; dayMinor: number; weekMinor: number | null; monthMinor: number | null }): Array<[string, number]> {
  const q = p.quote, out: Array<[string, number]> = [];
  if (q.months) out.push([`${plural(q.months * 30, 'day')} at ${money(p.monthMinor)} for 30`, q.months * (p.monthMinor ?? 0)]);
  if (q.weeks) out.push([`${plural(q.weeks, 'week')} at ${money(p.weekMinor)}`, q.weeks * (p.weekMinor ?? 0)]);
  if (q.days) out.push([`${plural(q.days, 'day')} at ${money(p.dayMinor)}`, q.days * p.dayMinor]);
  return out;
}

export function PickCar({ title, cars, value, onPick, now, skip, plain }: { title: string; cars: FreeCar[] | null; value: string | null; onPick: (id: string) => void; /** No prices: the price stays. */ plain?: boolean; /** The price now, to show the difference. */ now?: number; skip?: string }) {
  const [more, setMore] = useState(false);
  const list = (cars ?? []).filter((c) => c.id !== skip);
  const why = (c: FreeCar) => c.inTheWay?.say ?? c.checks.find((x) => x.level === 'stop')?.title;
  const free = list.filter((c) => !why(c)), not = list.filter(why);
  if (!cars) return <StateLoading label="Looking for free cars" />;
  return (
    <div className="space-y-4">
      <h2 className="text-[20px] font-bold leading-7 text-[#0b1026]" style={headingFont}>{title}</h2>
      {!free.length ? <Note role="status" tone="amber">No car is free for these dates. Change the dates, or pick another day.</Note> : null}
      <div role="radiogroup" aria-label={title} className="space-y-3">
        {free.map((c) => {
          const on = c.id === value, gap = now == null ? null : c.quote.total - now;
          return (
            <div key={c.id}>
              <button type="button" role="radio" aria-checked={on} data-testid={`car-${c.id}`} onClick={() => onPick(c.id)} className={cn('flex w-full items-center gap-3 rounded-[20px] border-[1.5px] bg-white p-3.5 text-left', on ? 'border-[#4f46e5] shadow-[0_0_0_3px_#e0e7ff]' : 'border-[#e2e6f0] hover:bg-[#fafbff]')}>
                <CarPicture car={c} className="h-14 w-16" />
                <span className="min-w-0 flex-1"><Plate>{c.plate}</Plate><span className="mt-1 block text-[16px] font-bold leading-5 text-[#0b1026]">{c.name} {c.year}</span>{plain ? null : <><span className="block text-[13px] text-[#475569]">{mixText(c.quote)}</span><span className="block text-[13px] font-semibold text-[#5b21b6]">Deposit {money(c.depositMinor)}</span></>}{!on && c.checks.length ? <span className="mt-1.5 flex flex-wrap gap-1.5">{c.checks.map((x) => <Tag key={x.code + x.title} tone="amber">{x.title}</Tag>)}</span> : null}</span>
                <span className="flex shrink-0 flex-col items-end gap-1">{plain ? null : <span className="text-[17px] font-bold tabular-nums text-[#0b1026]">{money(c.quote.total)}</span>}{gap === null ? null : <span className={cn('text-[13px] font-semibold', gap > 0 ? 'text-[#92400e]' : 'text-[#047857]')}>{gap === 0 ? 'Same price' : `${money(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'}`}</span>}{on ? <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-[#4f46e5] text-white"><Check className="h-4 w-4" /></span> : null}</span>
              </button>
              {on ? <Checks list={c.checks} className="mt-2" /> : null}
            </div>
          );
        })}
      </div>
      {not.length ? (
        <div className="rounded-[20px] border border-[#e2e6f0] bg-white">
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-[52px] w-full items-center justify-between px-4 text-left text-[15px] font-semibold text-[#334155]">{plural(not.length, 'car')} not free<ChevronDown className={cn('h-5 w-5 transition', more && 'rotate-180')} aria-hidden /></button>
          {more ? <ul className="border-t border-[#eef0f6] px-4">{not.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#f1f3f9] py-3 last:border-b-0"><Plate>{c.plate}</Plate><span className="text-[15px] font-semibold">{c.name}</span><span className="w-full text-[14px] text-[#475569]">{why(c)}</span></li>)}</ul> : null}
        </div>
      ) : null}
    </div>
  );
}

export function FindRenter({ onPick, skip = [] }: { onPick: (p: Person) => void; skip?: string[] }) {
  const [q, setQ] = useState('');
  const words = useLater(q);
  const read = useRental('renters', words.trim() ? { q: words.trim() } : {}, { keep: true });
  const rows = (read.data?.rows ?? []).filter((r) => !skip.includes(r.id));
  return (
    <div className="space-y-3">
      <label className="relative block"><span className="sr-only">Find a renter</span><Search aria-hidden className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or last 3 of licence" className="h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-3 text-[16px] outline-none focus:border-[#4f46e5]" /></label>
      {read.isPending ? <StateLoading label="Loading renters" /> : read.isError && !read.data ? <StateError title="The renters didn't load" message={read.error.message} onRetry={() => void read.refetch()} /> : !rows.length ? <p role="status" className="py-3 text-[15px] text-[#475569]">{words.trim() ? 'No renter matches. Add a new one.' : 'No renters yet.'}</p> : (
        <ul className="space-y-2">{rows.slice(0, 8).map((r: RenterRow) => (
          <li key={r.id}><button type="button" onClick={() => onPick({ id: r.id, name: r.name, phone: r.phone, expiry: r.licenceExpiry, blocked: r.blocked })} className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-[#e2e6f0] bg-white px-3 py-2 text-left hover:bg-[#f8f9fe]">
            <Initials>{initials(r.name)}</Initials><span className="min-w-0 flex-1"><span className="block text-[16px] font-bold leading-5">{r.name}</span><span className="block text-[14px] text-[#475569]">{r.phone}{r.licenceLast3 ? ` · ${r.licenceLast3}` : ''}</span></span>{r.blocked ? <Tag tone="rose">Do not rent</Tag> : r.owedMinor > 0 ? <Tag tone="rose">Owes {money(r.owedMinor)}</Tag> : null}
          </button></li>
        ))}</ul>
      )}
    </div>
  );
}

function PickRenter({ renter, others, checks, allow, onAllow, canAllow, onRenter, onOthers, onNew, onDriver, hasStops, hard }: { renter: Person | null; others: Person[]; checks: Parameters<typeof Checks>[0]['list']; allow: string; onAllow: (v: string) => void; canAllow: boolean; onRenter: (p: Person | null) => void; onOthers: (p: Person[]) => void; onNew: () => void; onDriver: () => void; hasStops: boolean; hard: boolean }) {
  const newBtn = <button type="button" className={cn(btn.secondary, 'w-full')} onClick={onNew}><Plus className="h-5 w-5" aria-hidden />New renter</button>;
  return (
    <div className="space-y-4">
      <h2 className="text-[20px] font-bold leading-7 text-[#0b1026]" style={headingFont}>Who is renting?</h2>
      {!renter ? <><FindRenter skip={others.map((o) => o.id)} onPick={onRenter} />{newBtn}</> : (
        <>
          <div className="flex items-center gap-3 rounded-[20px] border-[1.5px] border-[#4f46e5] bg-white p-3.5 shadow-[0_0_0_3px_#e0e7ff]">
            <Initials>{initials(renter.name)}</Initials>
            <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold leading-6">{renter.name}</span>{renter.expiry ? <span className="flex items-center gap-1.5 text-[14px] text-[#475569]"><IdCard className="h-4 w-4" aria-hidden />{renter.expiry < today() ? 'Licence ran out' : 'Licence good to'} {dateText(renter.expiry)}</span> : null}</span>
            <button type="button" className={smallBtn} onClick={() => onRenter(null)}>Change</button>
          </div>
          <div>
            <h3 className="mb-2 text-[16px] font-bold">Who else will drive?</h3>
            {others.length ? <ul className="mb-2.5 space-y-2">{others.map((o) => <li key={o.id} className="flex items-center gap-3 rounded-2xl border border-[#e2e6f0] bg-white px-3 py-2"><Initials className="h-10 w-10">{initials(o.name)}</Initials><span className="min-w-0 flex-1 text-[15px] font-bold">{o.name}</span><button type="button" aria-label={`Take ${o.name} off`} className={cn(smallBtn, '!w-12 !px-0')} onClick={() => onOthers(others.filter((x) => x.id !== o.id))}><Trash2 className="h-4 w-4" aria-hidden /></button></li>)}</ul> : null}
            <button type="button" className={cn(btn.secondary, 'w-full')} onClick={onDriver}><UserPlus className="h-5 w-5" aria-hidden />Add driver</button>
          </div>
          <Checks list={checks} />
          {hasStops && !hard && canAllow ? <ReasonField label="Allow it anyway? Say why" value={allow} onChange={onAllow} picks={['Known customer', 'Checked with the owner']} /> : null}
        </>
      )}
    </div>
  );
}

function DiscountSheet({ most, value, reason, onSave, onClose }: { most: number; value: string; reason: string; onSave: (v: string, why: string) => void; onClose: () => void }) {
  const [v, setV] = useState(value), [why, setWhy] = useState(reason);
  const minor = minorOf(v) ?? 0, much = minor >= most;
  return (
    <RSheet title="Discount" icon={Percent} onClose={onClose} footer={<>{value ? <button type="button" className={btn.secondary} onClick={() => onSave('', '')}>Take it off</button> : <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>}<button type="button" className={btn.primary} disabled={!minor || much || !why.trim()} onClick={() => onSave(typedOf(minor), why.trim())}>Save discount</button></>}>
      <MoneyField label="Amount" value={v} onChange={setV} error={much ? `It has to be less than ${money(most)}.` : null} />
      <ReasonField value={why} onChange={setWhy} picks={['Returning customer', 'Long rental', 'Family']} />
    </RSheet>
  );
}
function FeesSheet({ a, b, onSave, onClose }: { a: number; b: number; onSave: (a: string, b: string) => void; onClose: () => void }) {
  const [x, setX] = useState(typedOf(a)), [y, setY] = useState(typedOf(b));
  return (
    <RSheet title="Fees for this booking" icon={Pencil} about="Tell the renter before you save." onClose={onClose} footer={<><button type="button" className={btn.secondary} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={minorOf(x || '0') === null || minorOf(y || '0') === null} onClick={() => onSave(x || '0', y || '0')}>Save fees</button></>}>
      <MoneyField label="If cancelled" value={x} onChange={setX} /><MoneyField label="If not picked up" value={y} onChange={setY} />
    </RSheet>
  );
}
