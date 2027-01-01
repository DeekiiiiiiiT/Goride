/** What each car costs to rent (S11). */
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, CheckCircle2, Copy, FileText, KeyRound, Pencil, Plus, Settings, Tag as TagIcon, TriangleAlert, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import type { Price } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Switch } from '../ui/switch';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { BarIcon, PhoneActions, PhoneFooter, PhoneSearch } from '../phone/PhoneFrame';
import { StateError, StateLoading, StateNoMatch } from '../vehicles/maintenance-logging/maintLook';
import { NoCars, type TabProps } from './RentalCalendar';
import { FileButton } from './FileButton';
import { btn, Busy, Card, cardCls, CarPicture, Choices, MoneyField, Plate, Problem, RSheet, smallBtn, Tag, TextField } from './rentalLook';
import { minorOf, money, typedOf } from './rentalTime';
import { useDraft, useLater, useRental, useRentalRoute, useSave } from './rentalUse';

const terms = (p: Price) => ({ vehicleId: p.id, offered: p.offered, dayMinor: p.dayMinor, weekMinor: p.weekMinor, monthMinor: p.monthMinor, depositMinor: p.depositMinor, kmPerDay: p.kmPerDay, extraKmMinor: p.extraKmMinor, tankLitres: p.tankLitres, insuranceCoversHire: p.insuranceCoversHire, insuranceFile: p.insuranceFile });

export function OfferSwitch({ price, onNeedsPrice }: { price: Price; onNeedsPrice: () => void }) {
  const { save, busy } = useSave('prices_save');
  const { can } = usePermissions();
  const change = async (on: boolean) => {
    if (on && !price.dayMinor) return onNeedsPrice();
    const out = await save({ ...terms(price), offered: on });
    if (!out) toast.error('That did not save. Try again.');
  };
  return (
    <span className="flex h-12 items-center md:h-11">
      <Switch checked={price.offered} disabled={busy || !can('rentals.settings')} onCheckedChange={(v) => void change(v)} aria-label={`${price.plate ?? price.name} for rent`} className="!h-7 !w-12 data-[state=checked]:!bg-[#047857] data-[state=unchecked]:!bg-[#94a3b8] [&>span]:!h-6 [&>span]:!w-6 [&>span]:data-[state=checked]:!translate-x-5" />
    </span>
  );
}

export function RentalPrices({ actions, onNavigate }: TabProps) {
  const { at, go } = useRentalRoute();
  const { can } = usePermissions();
  const phone = useIsMobile();
  const read = useRental('prices', {}, { keep: true });
  const settings = can('rentals.settings');
  const all = read.data?.cars ?? [], offered = all.filter((c) => c.saved), q = at.get('q') ?? '';
  const cars = offered.filter((c) => `${c.plate} ${c.name} ${c.year}`.toLowerCase().includes(q.toLowerCase().trim()));
  const open = all.find((c) => c.id === at.get('car'));
  const edit = (id: string) => go({ tab: 'prices', car: id });
  const offer = settings ? <button type="button" className={cn(btn.primary, phone && 'w-full')} onClick={() => go({ tab: 'prices', offer: '1' })}><Plus className="h-5 w-5" aria-hidden />Offer a car for rent</button> : null;
  const warn = (c: Price) => (c.offered && !c.insuranceCoversHire ? <Tag tone="amber" icon={TriangleAlert}>Insurance not ticked</Tag> : c.offered && c.driver ? <Tag tone="amber" icon={TriangleAlert}>Has a driver</Tag> : null);
  const body = read.isPending ? <StateLoading label="Loading prices" /> : read.isError && !read.data ? <StateError title="The prices didn't load" message={read.error.message} onRetry={() => void read.refetch()} />
    : !offered.length ? <NoCars owned={all.length} onNavigate={onNavigate} /> : !cars.length ? <StateNoMatch onClear={() => go({ tab: 'prices' }, { replace: true })} />
      : phone ? (
        <ul className="space-y-2.5">
          {cars.map((c) => (
            <li key={c.id} className={cn(cardCls, 'relative !rounded-[20px] !p-4')}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0"><Plate>{c.plate}</Plate><div className="mt-1 text-[16px] font-bold leading-5 text-[#0b1026]">{c.name} {c.year}</div></div>
                <OfferSwitch price={c} onNeedsPrice={() => edit(c.id)} />
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2 border-t border-[#eef0f6] pt-3">
                {([['Day', c.dayMinor], ['Week', c.weekMinor], ['30 days', c.monthMinor]] as const).map(([n, v]) => <div key={n}><dt className="text-[13px] text-[#64748b]">{n}</dt><dd className="text-[15px] font-bold tabular-nums text-[#0b1026]">{money(v)}</dd></div>)}
              </dl>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[14px] font-semibold text-[#5b21b6]">Deposit {money(c.depositMinor)}</span>{warn(c)}</div>
              {settings ? <button type="button" className={cn(smallBtn, 'mt-3 w-full')} onClick={() => edit(c.id)}><Pencil className="h-4 w-4" aria-hidden />Change price</button> : null}
            </li>
          ))}
        </ul>
      ) : (
        <Card><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-[14px]">
          <thead><tr className="border-b border-[#e6e9f3] text-[13px] text-[#475569]"><th scope="col" className="px-3 py-2.5 text-left font-semibold">Car</th>{['Day', 'Week', '30 days', 'Deposit'].map((h) => <th key={h} scope="col" className="px-3 py-2.5 text-right font-semibold">{h}</th>)}<th scope="col" className="px-3 py-2.5 text-center font-semibold">For rent</th><th className="w-14"><span className="sr-only">Change</span></th></tr></thead>
          <tbody>{cars.map((c) => (
            <tr key={c.id} className="border-b border-[#eef0f6] last:border-b-0">
              <td className="px-3 py-2"><span className="flex flex-wrap items-center gap-3"><CarPicture car={c} className="h-11 w-14" /><Plate>{c.plate}</Plate><span className="text-[15px] font-bold text-[#0b1026]">{c.name} {c.year}</span>{warn(c)}</span></td>
              {[c.dayMinor, c.weekMinor, c.monthMinor, c.depositMinor].map((v, i) => <td key={i} className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{money(v)}</td>)}
              <td className="px-3 py-2"><span className="flex justify-center"><OfferSwitch price={c} onNeedsPrice={() => edit(c.id)} /></span></td>
              <td className="pr-1">{settings ? <button type="button" aria-label={`Change the price of ${c.plate ?? c.name}`} className={cn(smallBtn, '!w-11 !px-0')} onClick={() => edit(c.id)}><Pencil className="h-4 w-4" aria-hidden /></button> : null}</td>
            </tr>
          ))}</tbody>
        </table></div></Card>
      );
  return (
    <>
      {actions && settings ? createPortal(<><button type="button" className={btn.secondary} onClick={() => go({ settings: '1' })}><Settings className="h-5 w-5" aria-hidden />Rental settings</button>{offer}</>, actions) : null}
      <PhoneSearch value={q} onChange={(v) => go({ q: v }, { keep: true, replace: true })} label="Search cars" />
      {settings ? (
        <PhoneActions order={6}><DropdownMenu>
          <DropdownMenuTrigger asChild><BarIcon label="More" icon={MoreHorizontal} /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-2xl p-2"><DropdownMenuItem className="min-h-12 gap-3 rounded-xl px-3 text-[15px] font-semibold" onSelect={() => go({ settings: '1' })}><Settings className="h-5 w-5" aria-hidden />Rental settings</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu></PhoneActions>
      ) : null}
      {body}
      {phone && offer && offered.length ? <PhoneFooter>{offer}</PhoneFooter> : null}
      {at.has('offer') && settings ? <PickCar cars={all.filter((c) => !c.saved)} onPick={(id) => go({ tab: 'prices', car: id }, { replace: true })} onClose={() => go({ tab: 'prices' }, { replace: true })} onNavigate={onNavigate} /> : null}
      {open && settings ? <CarPriceForm key={open.id} price={open} cars={all} onClose={() => go({ tab: 'prices' }, { replace: true })} onNavigate={onNavigate} /> : null}
    </>
  );
}

function PickCar({ cars, onPick, onClose, onNavigate }: { cars: Price[]; onPick: (id: string) => void; onClose: () => void; onNavigate: (page: string) => void }) {
  const [q, setQ] = useState('');
  const shown = cars.filter((c) => `${c.plate} ${c.name} ${c.year}`.toLowerCase().includes(q.toLowerCase().trim()));
  return (
    <RSheet title="Offer a car for rent" icon={KeyRound} onClose={onClose} footer={<button type="button" className={btn.secondary} onClick={() => onNavigate('vehicles')}><Plus className="h-5 w-5" aria-hidden />Add a new car</button>}>
      {cars.length > 6 ? <TextField label="Find a car" value={q} onChange={setQ} placeholder="Plate or name" /> : null}
      {!cars.length ? <p className="py-4 text-[15px] text-[#475569]">Every car already has a rental price.</p> : (
        <ul className="space-y-2">{shown.map((c) => (
          <li key={c.id}><button type="button" onClick={() => onPick(c.id)} className="flex min-h-[64px] w-full items-center gap-3 rounded-2xl border-[1.5px] border-[#e2e6f0] bg-white px-3 py-2 text-left hover:bg-[#f8f9fe]">
            <CarPicture car={c} /><span className="min-w-0 flex-1"><Plate>{c.plate}</Plate><span className="mt-0.5 block text-[15px] font-bold text-[#0b1026]">{c.name} {c.year}</span></span>{c.driver ? <Tag tone="amber">Has a driver</Tag> : null}
          </button></li>
        ))}</ul>
      )}
    </RSheet>
  );
}

export function CarPriceForm({ price, cars, onClose, onNavigate }: { price: Price; cars: Price[]; onClose: () => void; onNavigate?: (page: string) => void }) {
  const phone = useIsMobile();
  const now = [price.saved, price.offered, price.dayMinor, price.weekMinor, price.monthMinor, price.depositMinor, price.kmPerDay, price.extraKmMinor, price.tankLitres, price.insuranceCoversHire].join('|');
  const [f, set, forget] = useDraft(`price:${price.id}:${now}`, () => ({
    offered: price.saved ? price.offered : true, day: typedOf(price.dayMinor), week: typedOf(price.weekMinor), month: typedOf(price.monthMinor), deposit: price.saved ? typedOf(price.depositMinor) : '', limit: (price.kmPerDay ? 'limit' : 'none') as 'limit' | 'none', km: price.kmPerDay ? String(price.kmPerDay) : '', extra: price.extraKmMinor ? typedOf(price.extraKmMinor) : '',
    tank: price.tankLitres ? String(price.tankLitres) : '', covers: (price.insuranceCoversHire ? 'yes' : 'no') as 'yes' | 'no',
  }));
  // Not kept on the device: a paper that was sent but never saved is deleted after two days.
  const [paper, setPaper] = useState(price.insuranceFile);
  const { save, busy, error } = useSave('prices_save');
  const [copying, setCopying] = useState(false);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const amounts = { dayMinor: minorOf(f.day), weekMinor: minorOf(f.week), monthMinor: minorOf(f.month) };
  const later = useLater(JSON.stringify(amounts));
  const ask = useMemo(() => JSON.parse(later) as typeof amounts, [later]);
  const example = useRental('price_example', ask, { on: Boolean(ask.dayMinor), keep: true }).data;
  const err = (k: string) => wrong[k] ?? (error?.field === k ? error.message : null);
  const go = async () => {
    const w: Record<string, string> = {};
    if (f.offered && !amounts.dayMinor) w.dayMinor = 'Add a price for one day.';
    for (const [k, v] of [['dayMinor', f.day], ['weekMinor', f.week], ['monthMinor', f.month], ['depositMinor', f.deposit], ['extraKmMinor', f.extra]] as const) if (v.trim() && minorOf(v) === null) w[k] = 'Type an amount, like 5,000';
    if (f.limit === 'limit' && !/^\d+$/.test(f.km)) w.kmPerDay = 'Add the km for a day.';
    if (f.tank.trim() && !(Number(f.tank) > 0)) w.tankLitres = 'Type the litres, like 40';
    setWrong(w);
    if (Object.keys(w).length) return;
    const limit = f.limit === 'limit';
    const out = await save({ vehicleId: price.id, offered: f.offered, ...amounts, depositMinor: minorOf(f.deposit) ?? 0, kmPerDay: limit ? Number(f.km) : null, extraKmMinor: limit ? minorOf(f.extra) ?? 0 : 0, tankLitres: f.tank.trim() ? Number(f.tank) : null, insuranceCoversHire: f.covers === 'yes', insuranceFile: paper });
    if (!out) return;
    forget();
    toast.success('Price saved. Bookings already made keep their price.');
    onClose();
  };
  return (
    <>
      <RSheet side title="Car price" icon={phone ? undefined : TagIcon} busy={busy} onClose={onClose} testId="car-price"
        footer={<>{price.saved && cars.length > 1 ? <button type="button" className={cn(btn.secondary, 'md:mr-auto')} onClick={() => setCopying(true)}><Copy className="h-5 w-5" aria-hidden />{phone ? 'Copy' : 'Copy to other cars'}</button> : null}<button type="button" className={btn.primary} disabled={busy} onClick={() => void go()}><Busy on={busy}>Save</Busy></button></>}>
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#f7f8fd] px-4 py-2.5">
          <span className="min-w-0"><Plate>{price.plate}</Plate><span className="mt-0.5 block text-[16px] font-bold text-[#0b1026]">{price.name} {price.year}</span></span>
          <label className="flex min-h-12 items-center gap-2 text-[14px] font-semibold">For rent<Switch checked={f.offered} onCheckedChange={(v) => set({ offered: v })} className="!h-7 !w-12 data-[state=checked]:!bg-[#047857] data-[state=unchecked]:!bg-[#94a3b8] [&>span]:!h-6 [&>span]:!w-6 [&>span]:data-[state=checked]:!translate-x-5" /></label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MoneyField label="Day" value={f.day} onChange={(v) => set({ day: v })} error={err('dayMinor')} />
          <MoneyField label="Week" value={f.week} onChange={(v) => set({ week: v })} error={err('weekMinor')} />
          <MoneyField label="30 days" value={f.month} onChange={(v) => set({ month: v })} error={err('monthMinor')} />
          <MoneyField label="Deposit" value={f.deposit} onChange={(v) => set({ deposit: v })} error={err('depositMinor')} />
        </div>
        {example?.length && ask.dayMinor ? (
          <dl aria-label="What a renter pays" className="grid grid-cols-3 gap-2 rounded-2xl bg-[#eef0ff] p-2.5">{example.map((x) => <div key={x.forDays} className="rounded-xl bg-white px-2.5 py-2"><dt className="text-[13px] text-[#475569]">{x.forDays} days</dt><dd className="text-[14px] font-bold tabular-nums">{money(x.total)}</dd></div>)}</dl>
        ) : null}
        <Choices label="Km" value={f.limit} onChange={(v) => set({ limit: v })} items={[{ id: 'limit', name: 'Limit' }, { id: 'none', name: 'No limit' }]} />
        <div className="grid grid-cols-2 gap-3">
          {f.limit === 'limit' ? <><TextField label="Km a day" inputMode="numeric" value={f.km} onChange={(v) => set({ km: v.replace(/\D/g, '').slice(0, 4) })} error={err('kmPerDay')} /><MoneyField label="Each extra km" value={f.extra} onChange={(v) => set({ extra: v })} error={err('extraKmMinor')} /></> : null}
          <TextField label="Fuel tank, litres" inputMode="decimal" value={f.tank} onChange={(v) => set({ tank: v.replace(/[^\d.]/g, '').slice(0, 5) })} error={err('tankLitres')} />
        </div>
        <Choices label="Insurance covers renting this car out" value={f.covers} onChange={(v) => set({ covers: v })} items={[{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }]} />
        {f.covers === 'yes' ? (
          <div className="flex items-center gap-3 rounded-2xl border border-[#e2e6f0] bg-[#f7f8fd] p-3">
            <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-[#334155]">{paper ? <CheckCircle2 className="h-6 w-6 text-[#047857]" /> : <FileText className="h-6 w-6" />}</span>
            <span className="min-w-0 flex-1 text-[15px] font-semibold text-[#0b1026]">Insurance paper</span>
            {paper && paper === price.insuranceFile && price.insuranceFileUrl ? <a href={price.insuranceFileUrl} target="_blank" rel="noopener noreferrer" className={smallBtn}>Open</a> : null}
            <FileButton pdf onFile={setPaper} className={smallBtn}><Camera className="h-4 w-4" aria-hidden />{paper ? 'Change' : 'Add'}</FileButton>
          </div>
        ) : null}
        {onNavigate && !price.saved ? <p className="text-[13px] leading-5 text-[#475569]">Add what this car cost in Set up as well, so your Balance Sheet is right.</p> : null}
        <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
      </RSheet>
      {copying ? <CopySheet price={price} cars={cars.filter((c) => c.id !== price.id)} onClose={() => setCopying(false)} /> : null}
    </>
  );
}

function CopySheet({ price, cars, onClose }: { price: Price; cars: Price[]; onClose: () => void }) {
  const { save, busy, error } = useSave('prices_copy');
  const [picked, setPicked] = useState<string[]>([]);
  const go = async () => {
    if (!(await save({ vehicleId: price.id, toVehicleIds: picked }))) return;
    toast.success(`Price copied to ${picked.length} ${picked.length === 1 ? 'car' : 'cars'}.`);
    onClose();
  };
  return (
    <RSheet title="Copy to other cars" about={`${price.plate ?? ''} ${price.name}: day ${money(price.dayMinor)}, as last saved`} icon={Copy} busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !picked.length} onClick={() => void go()}><Busy on={busy}>Copy{picked.length ? ` to ${picked.length}` : ''}</Busy></button></>}>
      <ul className="space-y-2">{cars.map((c) => {
        const on = picked.includes(c.id);
        return <li key={c.id}><label className={cn('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4', on ? 'border-[#4f46e5] bg-[#eef0ff]' : 'border-[#e2e6f0]')}><input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])} className="h-5 w-5 accent-[#4f46e5]" /><Plate>{c.plate}</Plate><span className="min-w-0 flex-1 text-[15px] font-semibold">{c.name}</span><span className="text-[13px] tabular-nums text-[#475569]">{c.dayMinor ? `${money(c.dayMinor)} a day` : 'No price'}</span></label></li>;
      })}</ul>
      <p className="text-[13px] text-[#475569]">Tank size and the insurance answer are not copied.</p>
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}
