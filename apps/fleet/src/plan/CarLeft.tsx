/** A car that left the fleet (screen 9): every record stays, and it stops counting from the next 1st. */
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { MoneyPopup, PlateBox, btn, inputCls, labelCls } from '../components/money/moneyLook';
import { cn } from '../components/ui/utils';
import { api } from '../services/api';
import type { Vehicle } from '../types/vehicle';
import { Sym } from './AskPlan';

const WHY = [{ key: 'sold', name: 'Sold', icon: 'sell' }, { key: 'written_off', name: 'Written off', icon: 'car_crash' }, { key: 'gave_back', name: 'Gave it back', icon: 'assignment_return' }];
const today = () => new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);

export function CarLeft({ car, onClose }: { car: Vehicle; onClose: () => void }) {
  const qc = useQueryClient();
  const [on, setOn] = useState(car.leftFleetOn ?? today());
  const [why, setWhy] = useState(car.leftFleetWhy ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gone = !!car.leftFleetOn;
  // Counted on the 1st of each month, so the next 1st is the first count without it.
  const now = today();
  const from = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)), 1, 12)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const save = async (day: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api.carLeftFleet(car.id, day, why);
      toast.success(day ? 'Saved' : 'Back in the fleet');
      await qc.invalidateQueries({ queryKey: ['vehicles'] });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <MoneyPopup open onOpenChange={(o) => (!o && !busy ? onClose() : undefined)} title="Left the fleet" icon={<span aria-hidden className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0284c7]"><Sym name="directions_car" /></span>} footer={
      <>
        {gone ? <button type="button" className={btn.secondary} disabled={busy} onClick={() => void save(null)}>Back in the fleet</button> : <button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button>}
        <button type="button" className={btn.primary} disabled={busy || !on || !why} onClick={() => void save(on)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Save</button>
      </>
    }>
      <div className="space-y-5">
        <div className="flex items-center gap-3 rounded-[14px] bg-[#f5f6fe] px-3.5 py-3 text-[15px] font-semibold text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100"><PlateBox plate={car.licensePlate} className="!bg-white" />{[car.make, car.model, car.year].filter(Boolean).join(' ')}</div>
        <label className="block"><span className={labelCls}>Which day?</span><input type="date" className={inputCls} max={today()} value={on} onChange={(e) => setOn(e.target.value)} /></label>
        <fieldset>
          <legend className={labelCls}>What happened?</legend>
          <div className="grid grid-cols-3 gap-3">
            {WHY.map((w) => (
              <button key={w.key} type="button" aria-pressed={why === w.key} onClick={() => setWhy(w.key)} className={cn('flex !h-auto !min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] px-2 text-center text-[14px] font-semibold', why === w.key ? 'border-[#4f46e5] bg-[#eef2ff] text-[#4338ca]' : 'border-[#d7dbe8] bg-white text-[#0b1026] dark:bg-slate-900 dark:text-slate-100')}>
                <Sym name={w.icon} className="!text-[22px]" />{w.name}
              </button>
            ))}
          </div>
        </fieldset>
        <ul className="space-y-2 text-[15px] text-[#0b1026] dark:text-slate-100">
          <li className="flex items-center gap-3 rounded-[14px] bg-[#f5f6fe] px-3.5 py-3 dark:bg-slate-800/60"><Sym name="folder" className="text-[#4338ca]" />All its records stay</li>
          <li className="flex items-center gap-3 rounded-[14px] bg-[#f5f6fe] px-3.5 py-3 dark:bg-slate-800/60"><Sym name="calendar_month" className="text-[#4338ca]" />{`Not counted from ${from}`}</li>
        </ul>
        {error ? <p role="alert" className="rounded-2xl bg-[#fff1f2] px-4 py-3 text-[15px] text-[#be123c]">{error}</p> : null}
      </div>
    </MoneyPopup>
  );
}
