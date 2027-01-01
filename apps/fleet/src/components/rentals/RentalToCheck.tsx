/** What someone has to look at (S15): tolls with no clear renter, damage costs to come, bookings whose car isn't free. */
import React, { useState } from 'react';
import { ArrowLeftRight, CarFront, Clock, Route } from 'lucide-react';
import { toast } from 'sonner';
import type { ToCheck } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../ui/utils';
import { StateEmpty, StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { EnterCost, PhotoRow } from './RentalMoneySheets';
import { btn, Busy, cardCls, Choices, Field, inputCls, Note, Plate, Problem, ReasonField, RSheet, smallBtn, StatusChip, Tag, rowStatus } from './rentalLook';
import { dayText, money, rangeText, rNumber, whenText } from './rentalTime';
import { useRental, useRentalRoute, useSave } from './rentalUse';

type Toll = ToCheck['tolls'][number];
export function RentalToCheck() {
  const { go } = useRentalRoute();
  const { can } = usePermissions();
  const read = useRental('to_check', {}, { every: 60_000 }), d = read.data;
  const [pick, setPick] = useState<'tolls' | 'costs' | 'clashes' | null>(null), [toll, setToll] = useState<Toll | null>(null), [not, setNot] = useState<Toll | null>(null), [cost, setCost] = useState<ToCheck['costs'][number] | null>(null);
  if (read.isPending) return <StateLoading />;
  if (!d) return <StateError title="This list didn't load" message={read.error?.message} onRetry={() => void read.refetch()} />;
  const n = { tolls: d.tolls.length, costs: d.costs.length, clashes: d.clashes.length };
  const on = pick ?? (n.tolls ? 'tolls' : n.costs ? 'costs' : 'clashes'), money_ = can('rentals.money');
  if (!n.tolls && !n.costs && !n.clashes) return <StateEmpty icon="task_alt" title="Nothing to check" />;
  const row = cn(cardCls, 'space-y-3 !rounded-[20px] !p-4 md:!shadow-none');
  return (
    <div className="space-y-4" data-testid="to-check">
      <div role="tablist" aria-label="What to check" className="flex gap-1 rounded-2xl bg-[#e9ecf8] p-1 md:max-w-[420px]">{([['tolls', 'Tolls'], ['costs', 'Costs'], ['clashes', 'Clashes']] as const).map(([k, name]) => <button key={k} type="button" role="tab" aria-selected={on === k} onClick={() => setPick(k)} className={cn('min-h-12 flex-1 rounded-xl text-[14px] font-semibold md:min-h-11', on === k ? 'bg-white text-[#3730a3] shadow-sm' : 'text-[#475569]')}>{name} {n[k]}</button>)}</div>
      {!n[on] ? <p className="py-6 text-center text-[15px] text-[#475569]">Nothing here.</p> : (
        <ul className="grid gap-3 xl:grid-cols-2">
          {on === 'tolls' ? d.tolls.map((t) => (
            <li key={t.id} className={row}>
              <div className="flex items-start gap-3"><span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#eef0ff] text-[#4338ca]"><Route className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block text-[16px] font-bold leading-6">{t.place}</span><span className="block text-[14px] text-[#475569]">{t.car.plate} · {t.precision === 'date_only' ? dayText(t.at) : whenText(t.at)}</span></span><strong className="text-[17px] tabular-nums">{money(t.amountMinor)}</strong></div>
              {t.precision === 'date_only' ? <Tag tone="amber" icon={Clock}>No time given</Tag> : t.why ? <p className="text-[14px] text-[#475569]">{t.why}</p> : null}
              {money_ ? <div className="grid grid-cols-2 gap-2.5"><button type="button" className={smallBtn} onClick={() => setNot(t)}>Not a renter</button><button type="button" className={smallBtn} onClick={() => setToll(t)}>Pick renter</button></div> : null}
            </li>
          )) : on === 'costs' ? d.costs.map((c) => (
            <li key={c.chargeId} className={row}>
              <div><strong className="block text-[16px]">{[c.note, c.place?.toLowerCase()].filter(Boolean).join(', ') || 'Damage'}</strong><span className="text-[14px] text-[#475569]">{rNumber(c.rental.number)} · {c.rental.renter.name} · {c.rental.car.plate}</span></div>
              <PhotoRow photos={c.photos} />
              <div className="grid grid-cols-2 gap-2.5"><button type="button" className={smallBtn} onClick={() => go({ rental: c.rental.id })}>Open rental</button>{money_ ? <button type="button" className={smallBtn} onClick={() => setCost(c)}>Enter cost</button> : null}</div>
            </li>
          )) : d.clashes.map((r) => (
            <li key={r.id} className={row}>
              <div className="flex items-start justify-between gap-2"><strong className="text-[16px]">{rNumber(r.number)} · {r.renter.name}</strong><StatusChip status={rowStatus(r)} /></div>
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#475569]"><Plate>{r.car.plate}</Plate>{rangeText(r.startAt, r.dueAt)}</div>
              <Note tone="amber" icon={CarFront}>{r.carNotBack ? "The car isn't back yet." : r.clash === 'shop' ? 'The car is in the shop on these dates.' : 'The car is off the road on these dates.'}</Note>
              <button type="button" className={cn(smallBtn, 'w-full')} onClick={() => go({ rental: r.id })}>Open booking</button>
            </li>
          ))}
        </ul>
      )}
      {toll ? <WhoseToll toll={toll} onClose={() => setToll(null)} onNot={() => { setNot(toll); setToll(null); }} /> : null}
      {not ? <NotRenter toll={not} onClose={() => setNot(null)} /> : null}
      {cost ? <EnterCost chargeId={cost.chargeId} about={`${rNumber(cost.rental.number)} · ${cost.rental.renter.name}`} photos={cost.photos} onClose={() => setCost(null)} /> : null}
    </div>
  );
}

const TollBox = ({ t }: { t: Toll }) => <div className="flex items-center gap-3 rounded-2xl bg-[#f5f6fe] p-4"><span className="min-w-0 flex-1"><strong className="block text-[16px]">{t.place}</strong><span className="block text-[14px] text-[#475569]">{t.precision === 'date_only' ? dayText(t.at) : whenText(t.at)} · {t.car.plate} {t.car.name}</span></span><strong className="text-[22px] tabular-nums">{money(t.amountMinor)}</strong></div>;
function WhoseToll({ toll: t, onClose, onNot }: { toll: Toll; onClose: () => void; onNot: () => void }) {
  const [id, setId] = useState<string | null>(null);
  const { save, busy, error } = useSave('toll_pick');
  const one = t.choices.find((r) => r.id === id);
  const go = async () => {
    if (id === 'none') return onNot();
    if (!(await save({ tollId: t.id, id }))) return;
    toast.success(`${money(t.amountMinor)} added to ${rNumber(one!.number)}.`);
    onClose();
  };
  return (
    <RSheet title="Whose toll is this?" icon={Route} busy={busy} onClose={onClose} testId="whose-toll" footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !id} onClick={() => void go()}><Busy on={busy}>{one ? `Charge ${one.renter.name.split(' ')[0]} ${money(t.amountMinor)}` : 'Next'}</Busy></button></>}>
      <TollBox t={t} />
      <Choices columns={1} label="Who had the car that day" value={id} onChange={setId} items={[...t.choices.map((r) => ({ id: r.id, name: r.renter.name, help: `${rNumber(r.number)} · ${whenText(r.outAt ?? r.startAt)} to ${r.backAt ? whenText(r.backAt) : 'now'}` })), { id: 'none', name: 'Nobody renting' }]} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}
function NotRenter({ toll: t, onClose }: { toll: Toll; onClose: () => void }) {
  const [how, setHow] = useState<'own' | 'move'>('own'), [car, setCar] = useState(''), [reason, setReason] = useState('');
  const own = useSave('toll_not_renter'), move = useSave('toll_move'), s = how === 'own' ? own : move;
  const cars = useRental('prices', {}, { on: how === 'move' }).data?.cars.filter((c) => c.id !== t.car.id) ?? [];
  const go = async () => {
    const out = await s.save({ tollId: t.id, reason, ...(how === 'move' ? { vehicleId: car } : {}) });
    if (!out) return;
    toast.success(how === 'own' ? 'Kept as the company\'s own toll.' : out.went === 'renter' ? `Moved, and added to ${rNumber(out.number!)}.` : 'Moved to the other car.');
    onClose();
  };
  return (
    <RSheet title="Not a renter's toll" icon={ArrowLeftRight} busy={s.busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={s.busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={s.busy || (how === 'move' && !car)} onClick={() => void go()}><Busy on={s.busy}>Save</Busy></button></>}>
      <TollBox t={t} />
      <Choices columns={1} label="What was it?" value={how} onChange={setHow} items={[{ id: 'own', name: 'Our own trip', help: 'The company pays it' }, { id: 'move', name: 'The tag was on another car' }]} />
      {how === 'move' ? <Field label="Which car?">{(a) => <select {...a} value={car} onChange={(e) => setCar(e.target.value)} className={cn(inputCls, '!text-[16px]')}><option value="">Pick a car</option>{cars.map((c) => <option key={c.id} value={c.id}>{[c.plate, c.name].filter(Boolean).join(' ')}</option>)}</select>}</Field> : null}
      <ReasonField label="Note" needed={false} value={reason} onChange={setReason} picks={[]} />
      <Problem fail={s.error} onRetry={() => void go()} />
    </RSheet>
  );
}
