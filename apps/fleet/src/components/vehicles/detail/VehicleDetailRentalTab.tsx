/** The car's own rentals: who has it, is it for rent, and past rentals (docs/plans/fleet-rental.md S13). */
import React, { useState } from 'react';
import { ChevronRight, CircleSlash2, Clock, Pencil } from 'lucide-react';
import { usePermissions } from '../../../hooks/usePermissions';
import { CarPriceForm, OfferSwitch } from '../../rentals/RentalPrices';
import { HoldSheet, OffRoadSheet, type HoldLook } from '../../rentals/RentalActionSheets';
import { btn, Card, rowStatus, StatusChip, Tag } from '../../rentals/rentalLook';
import { money, rangeText, rNumber, whenText } from '../../rentals/rentalTime';
import { openRentals, useRental } from '../../rentals/rentalUse';
import { StateError, StateLoading } from '../maintenance-logging/maintLook';
import { TabsContent } from '../../ui/tabs';
import type { RentalRow } from '../../../services/rentalsService';

export function VehicleDetailRentalTab({ vehicleId }: { vehicleId: string }) {
  return <TabsContent value="rental" className="mt-6 max-md:mt-3"><CarRentals id={vehicleId} /></TabsContent>;
}

function Who({ r }: { r: RentalRow }) {
  return (
    <div className="mb-4 rounded-2xl bg-[#f5f6fb] p-4">
      <div className="flex items-center justify-between gap-3"><strong className="min-w-0 text-[16px]">{r.renter.name}</strong><StatusChip status={rowStatus(r)} /></div>
      <p className="mt-2 flex items-center gap-2 text-[14px] text-[#475569]"><Clock className="h-4 w-4" aria-hidden />{r.status === 'out' ? `Back ${whenText(r.dueAt)}` : `Out ${whenText(r.startAt)}`}</p>
    </div>
  );
}

function CarRentals({ id }: { id: string }) {
  const { can } = usePermissions();
  const read = useRental('car', { vehicleId: id }), prices = useRental('prices', {}, { on: can('rentals.view') });
  const [form, setForm] = useState(false), [offRoad, setOffRoad] = useState(false), [hold, setHold] = useState<HoldLook | null>(null);
  if (read.isPending) return <StateLoading label="Loading rentals" />;
  const c = read.data, price = prices.data?.cars.find((x) => x.id === id);
  if (!c) return <StateError title="The rentals didn't load" message={read.error?.message} onRetry={() => void read.refetch()} />;
  const now = c.now ?? c.next, held = c.holds.find((h) => Date.parse(h.from) <= Date.now());
  const past = c.history.filter((r) => r.id !== c.now?.id && r.id !== c.next?.id);
  return (
    <div className="space-y-4 md:space-y-5" data-testid="car-rentals">
      <div className="grid gap-4 md:grid-cols-2 md:gap-5">
        <Card title={c.now || !c.next ? 'Now' : 'Next'}>
          {now ? <><Who r={now} /><button type="button" className={btn.secondary} onClick={() => openRentals({ rental: now.id })}>Open rental</button></>
            : held ? <button type="button" className="flex min-h-12 w-full items-center justify-between rounded-2xl bg-[#f5f6fb] px-4 text-left" onClick={() => setHold(held)}><span className="text-[15px] font-semibold">{held.reason ?? 'Not free'}</span><StatusChip status={held.kind} /></button>
              : <p className="text-[15px] text-[#475569]">{c.offered ? 'Free. No bookings yet.' : 'Not for rent.'}</p>}
          {c.now && c.next ? <p className="mt-3 text-[14px] text-[#475569]">Next: {c.next.renter.name}, {whenText(c.next.startAt)}</p> : null}
        </Card>
        <Card title="For rent" right={price?.saved ? <OfferSwitch price={price} onNeedsPrice={() => setForm(true)} /> : undefined}>
          {c.saved && c.dayMinor ? <p className="mb-4 rounded-2xl bg-[#f5f6fb] p-4 text-[15px] leading-6">Day <strong>{money(c.dayMinor)}</strong>{c.weekMinor ? <> · Week <strong>{money(c.weekMinor)}</strong></> : null}{c.monthMinor ? <> · 30 days <strong>{money(c.monthMinor)}</strong></> : null}</p> : <p className="mb-4 text-[15px] text-[#475569]">No price yet.</p>}
          <div className="flex flex-wrap gap-3">
            {can('rentals.settings') ? <button type="button" className={btn.secondary} disabled={!price} onClick={() => setForm(true)}><Pencil className="h-5 w-5" aria-hidden />{c.saved ? 'Change price' : 'Add a price'}</button> : null}
            {can('rentals.manage') && c.saved ? <button type="button" className={btn.secondary} onClick={() => setOffRoad(true)}><CircleSlash2 className="h-5 w-5" aria-hidden />Off the road</button> : null}
          </div>
        </Card>
      </div>
      <Card title="Past rentals" right={c.incomeMinor ? <Tag tone="emerald">{money(c.incomeMinor)} earned</Tag> : undefined}>
        {past.length ? <ul>{past.map((r) => <li key={r.id}><button type="button" onClick={() => openRentals({ rental: r.id })} className="flex min-h-[56px] w-full items-center gap-3 border-b border-[#f1f3f9] py-2 text-left hover:bg-[#fafbff]"><span className="min-w-0 flex-1 text-[15px]"><strong>{r.renter.name}</strong><span className="block text-[14px] text-[#475569]">{rNumber(r.number)} · {rangeText(r.outAt ?? r.startAt, r.backAt ?? r.dueAt)}</span></span><span className="text-[15px] font-bold tabular-nums">{money(r.hireMinor)}</span><ChevronRight className="h-5 w-5 text-[#94a3b8]" aria-hidden /></button></li>)}</ul> : <p className="text-[15px] text-[#475569]">None yet.</p>}
      </Card>
      {form && price ? <CarPriceForm price={price} cars={prices.data!.cars} onClose={() => setForm(false)} /> : null}
      {offRoad ? <OffRoadSheet cars={[c.car]} vehicleId={id} onClose={() => setOffRoad(false)} /> : null}
      {hold ? <HoldSheet car={c.car} hold={hold} onClose={() => setHold(null)} /> : null}
    </div>
  );
}
