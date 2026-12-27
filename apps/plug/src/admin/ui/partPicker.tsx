import { useState } from 'react';
import { messageOf } from '../lib/api';
import { useDelayed } from '../lib/device';
import { carYears } from '../lib/format';
import { useCars, useModels, useParts } from '../lib/queries';
import type { Car, CatalogPart } from '../lib/types';
import { Button, cx, Icon, PartThing, Problem, SelectField } from './kit';
import { Loading } from './states';

export const carLabel = (c: Car) => [c.trim, c.drive, c.engine, c.fuel, c.frame].filter(Boolean).join(' · ') || 'Standard';
export type PickedCar = { car: Car; year: number | null };
const Retry = ({ error, again }: { error: unknown; again: () => void }) => <div className="flex flex-col gap-3"><Problem>{messageOf(error)}</Problem><Button icon="refresh" className="w-fit" onClick={again}>Try again</Button></div>;

/** Make, model, year, then the exact car. Only cars that have listed parts are offered. */
export function CarPicker({ value, onPick }: { value: PickedCar | null; onPick: (v: PickedCar | null) => void }) {
  const [make, setMake] = useState(value?.car.make ?? ''); const [model, setModel] = useState(value?.car.model ?? ''); const [year, setYear] = useState<number | null>(value?.year ?? null); const models = useModels(); const cars = useCars(make, model);
  if (value) return <div className="soft flex flex-wrap items-center gap-3 px-4 py-3"><Icon name="directions_car" size={24} className="text-primary" /><span className="min-w-0 flex-1"><span className="block font-semibold">{value.car.make} {value.car.model}</span><span className="block text-[14px] text-muted">{carLabel(value.car)} · {value.year ?? carYears(value.car)}</span></span><Button onClick={() => onPick(null)}>Change</Button></div>;
  if (models.isPending) return <Loading rows={1} />;
  if (models.isError) return <Retry error={models.error} again={() => void models.refetch()} />;
  const all = models.data.models; const makes = [...new Set(all.map((m) => m.make))]; const list = cars.data?.cars ?? []; const now = new Date().getFullYear();
  const years = [...new Set(list.flatMap((c) => (c.yearFrom ? Array.from({ length: (c.yearTo ?? now) - c.yearFrom + 1 }, (_, i) => c.yearFrom! + i) : [])))].sort((a, b) => b - a);
  const fits = list.filter((c) => !year || !c.yearFrom || (c.yearFrom <= year && (c.yearTo ?? now) >= year));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <SelectField label="Make" value={make} onChange={(e) => { setMake(e.target.value); setModel(''); setYear(null); }}><option value="" disabled>Pick one</option>{makes.map((m) => <option key={m}>{m}</option>)}</SelectField>
        <SelectField label="Model" value={model} disabled={!make} onChange={(e) => { setModel(e.target.value); setYear(null); }}><option value="" disabled>Pick one</option>{all.filter((m) => m.make === make).map((m) => <option key={m.model}>{m.model}</option>)}</SelectField>
        <SelectField label="Year" value={year ?? ''} disabled={!years.length} onChange={(e) => setYear(e.target.value ? Number(e.target.value) : null)}><option value="">Any year</option>{years.map((y) => <option key={y}>{y}</option>)}</SelectField>
      </div>
      {make && model ? cars.isPending ? <Loading rows={2} /> : cars.isError ? <Retry error={cars.error} again={() => void cars.refetch()} />
        : <ul className="grid gap-2">{fits.map((c) => <li key={c.id}><button type="button" onClick={() => onPick({ car: c, year })} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border-[1.5px] border-line bg-surface px-4 py-2 text-left text-ink hover:border-primary"><span className="min-w-0 flex-1"><span className="block font-semibold">{carLabel(c)}</span><span className="block text-[14px] text-muted">{carYears(c)}</span></span><Icon name="chevron_right" className="text-muted" /></button></li>)}</ul> : null}
    </div>
  );
}

export const partLine = (p: { manufacturer?: string | null; brand?: string | null; partNumber: string | null }) => [p.manufacturer ?? p.brand, p.partNumber].filter(Boolean).join(' · ');
/** One exact part from Roam's catalogue: by name or number, or through a car. */
export function PartPicker({ start, onChoose }: { start: string; onChoose: (p: CatalogPart) => void }) {
  const [by, setBy] = useState<'part' | 'car'>('part'); const [text, setText] = useState(start); const [car, setCar] = useState<PickedCar | null>(null); const [area, setArea] = useState<string | null>(null);
  const q = useDelayed(text, 250); const byCar = by === 'car'; const found = useParts(byCar ? { car: car?.car.id, year: car?.year } : { q });
  const looking = byCar ? !!car : text.trim().length >= 2; const parts = looking ? found.data?.parts ?? [] : [];
  const areas = byCar ? [...new Set(parts.map((p) => p.type).filter(Boolean))].sort() as string[] : []; const fit = parts.filter((p) => !area || p.type === area); const shown = fit.slice(0, 60);
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="How to find the part" className="flex gap-2">{([['part', 'By part'], ['car', 'By car']] as const).map(([v, l]) => <button key={v} type="button" className="pill" aria-pressed={by === v} onClick={() => { setBy(v); setArea(null); }}>{l}</button>)}</div>
      {byCar ? <CarPicker value={car} onPick={(c) => { setCar(c); setArea(null); }} /> : <div className="relative"><Icon name="search" className="pointer-events-none absolute left-3.5 top-3.5 text-muted" /><input type="search" autoComplete="off" aria-label="Part name or number" placeholder="Part name or number" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} className="field !pl-11" /></div>}
      {areas.length > 1 ? <div role="group" aria-label="Part area" className="flex flex-wrap gap-x-2 gap-y-3">{areas.map((a) => <button key={a} type="button" className="pill" aria-pressed={area === a} onClick={() => setArea(area === a ? null : a)}>{a}</button>)}</div> : null}
      {!looking ? null : found.isError ? <Retry error={found.error} again={() => void found.refetch()} /> : found.isPending || (!byCar && q !== text) ? <Loading rows={3} />
        : shown.length ? <ul className="flex flex-col gap-2">{shown.map((p) => <li key={p.id}><button type="button" onClick={() => onChoose(p)} className={cx('flex min-h-[68px] w-full items-center gap-3 rounded-2xl border-[1.5px] border-line bg-surface px-3 py-2 text-left hover:border-primary')}><PartThing name={p.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{p.name}{p.position ? `, ${p.position}` : ''}</span><span className="block text-[14px] text-muted">{partLine(p)}</span></span><Icon name="chevron_right" className="text-muted" /></button></li>)}</ul>
          : <p className="py-4 text-center text-muted">No match</p>}
      {looking && (found.data?.more || fit.length > 60) ? <p className="text-center text-[14px] text-muted">There are more. Type a bit more.</p> : null}
    </div>
  );
}
