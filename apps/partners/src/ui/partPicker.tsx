import { useState } from 'react';
import { messageOf } from '../lib/api';
import { useDelayed } from '../lib/device';
import { carYears } from '../lib/format';
import { useCars, useModels, useParts } from '../lib/queries';
import type { Car, CatalogPart } from '../lib/types';
import { Badge, Button, cx, Icon, IconTile, Notice, PartTile, SelectField } from './kit';
import { Loading } from './states';

export const carLabel = (c: Car) => [c.trim, c.drive, c.engine, c.fuel, c.frame].filter(Boolean).join(' · ') || 'Standard';
export type PickedCar = { car: Car; year: number | null };

/** Make → model → year → version. Only cars that have listed parts are offered. */
export function CarPicker({ value, onPick }: { value: PickedCar | null; onPick: (v: PickedCar | null) => void }) {
  const [make, setMake] = useState(value?.car.make ?? ''); const [model, setModel] = useState(value?.car.model ?? ''); const [year, setYear] = useState<number | null>(value?.year ?? null);
  const models = useModels(); const cars = useCars(make, model);
  if (value) return (
    <div className="card flex flex-wrap items-center gap-2 p-3 md:px-4"><Icon name="directions_car" className="text-primary" /><span className="min-w-0 flex-1 text-[14px] font-medium">{value.car.make} {value.car.model} · {carLabel(value.car)} · <span className="num">{carYears(value.car)}</span></span><Button className="!px-4" onClick={() => onPick(null)}>Change car</Button></div>
  );
  if (models.isPending) return <Loading rows={1} />;
  if (models.isError) return <Notice look="out" action={<Button icon="refresh" onClick={() => void models.refetch()}>Try again</Button>}>{messageOf(models.error)}</Notice>;
  const all = models.data.models; const makes = [...new Set(all.map((m) => m.make))];
  const list = cars.data?.cars ?? []; const now = new Date().getFullYear();
  const years = [...new Set(list.flatMap((c) => (c.yearFrom ? Array.from({ length: (c.yearTo ?? now) - c.yearFrom + 1 }, (_, i) => c.yearFrom! + i) : [])))].sort((a, b) => b - a);
  const fits = list.filter((c) => !year || !c.yearFrom || (c.yearFrom <= year && (c.yearTo ?? now) >= year));
  return (
    <div className="flex flex-col gap-3">
      <div className="card grid gap-4 p-4 md:grid-cols-3">
        <SelectField label="Make" value={make} onChange={(e) => { setMake(e.target.value); setModel(''); setYear(null); }}><option value="" disabled>Choose a make</option>{makes.map((m) => <option key={m}>{m}</option>)}</SelectField>
        <SelectField label="Model" value={model} disabled={!make} onChange={(e) => { setModel(e.target.value); setYear(null); }}><option value="" disabled>Choose a model</option>{all.filter((m) => m.make === make).map((m) => <option key={m.model}>{m.model}</option>)}</SelectField>
        <SelectField label="Year" value={year ?? ''} disabled={!years.length} onChange={(e) => setYear(e.target.value ? Number(e.target.value) : null)}><option value="">Any year</option>{years.map((y) => <option key={y}>{y}</option>)}</SelectField>
      </div>
      {make && model ? cars.isPending ? <Loading rows={2} /> : cars.isError ? <Notice look="out" action={<Button icon="refresh" onClick={() => void cars.refetch()}>Try again</Button>}>{messageOf(cars.error)}</Notice>
        : <ul className="grid gap-2.5 md:grid-cols-2">{fits.map((c) => <li key={c.id}><button type="button" onClick={() => onPick({ car: c, year })} className="card flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:border-primary"><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{carLabel(c)}</span><span className="num block text-[13px] text-muted">{carYears(c)}</span></span><Icon name="chevron_right" className="text-muted" /></button></li>)}</ul> : null}
      <Notice look="cyan">Your car isn't here? Search by name or number instead.</Notice>
    </div>
  );
}

const partLine = (p: CatalogPart) => [p.manufacturer, p.partNumber].filter(Boolean).join(' · ');
export type PickerState = { by: 'search' | 'car'; q: string; car: PickedCar | null; area: string | null };
export const emptyPicker = (q = ''): PickerState => ({ by: 'search', q, car: null, area: null });

/** One exact catalogue part: by name or number, or through a car. */
export function PartPicker({ state, set, chosen, onChoose, compact, focus }: { state: PickerState; set: (s: PickerState) => void; chosen: CatalogPart | null; onChoose: (p: CatalogPart | null) => void; compact?: boolean; focus?: boolean }) {
  const q = useDelayed(state.q, 250); const byCar = state.by === 'car';
  const found = useParts(byCar ? { car: state.car?.car.id, year: state.car?.year } : { q });
  const parts = byCar ? (state.car ? found.data?.parts ?? [] : []) : q.trim().length >= 2 ? found.data?.parts ?? [] : [];
  const areas = byCar ? [...new Set(parts.map((p) => p.type).filter(Boolean))].sort() as string[] : [];
  const shown = parts.filter((p) => !state.area || p.type === state.area).slice(0, 60);
  const looking = byCar ? !!state.car : state.q.trim().length >= 2;
  const way = (by: 'search' | 'car', icon: string, label: string) => (
    <button type="button" aria-pressed={state.by === by} onClick={() => { if (state.by !== by) { set({ ...state, by, area: null }); onChoose(null); } }} className={cx('card flex min-h-14 items-center justify-center gap-3 px-3 py-2 font-semibold md:min-h-16', state.by === by ? 'card-hero text-primary' : 'text-muted hover:border-control')}><Icon name={icon} />{label}</button>
  );
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="How to find the part" className="grid grid-cols-2 gap-3 md:gap-4">{way('search', 'search', 'Search')}{way('car', 'directions_car', 'Pick a car')}</div>
      {byCar ? <CarPicker value={state.car} onPick={(car) => { set({ ...state, car, area: null }); onChoose(null); }} /> : (
        <div className="relative"><Icon name="search" className="pointer-events-none absolute left-3.5 top-3.5 text-primary" /><input data-autofocus={focus || undefined} type="search" autoComplete="off" aria-label="Part name or number" placeholder="Part name or number" value={state.q} onChange={(e) => { set({ ...state, q: e.target.value }); onChoose(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} className="field !pl-11" /></div>
      )}
      {areas.length > 1 ? <div role="group" aria-label="Part area" className="flex flex-wrap gap-x-2 gap-y-3">{areas.map((a) => <button key={a} type="button" className="chip" aria-pressed={state.area === a} onClick={() => set({ ...state, area: state.area === a ? null : a })}>{a}</button>)}</div> : null}
      {looking ? found.isError ? <Notice look="out" action={<Button icon="refresh" onClick={() => void found.refetch()}>Try again</Button>}>{messageOf(found.error)}</Notice>
        : found.isPending || (!byCar && q !== state.q) ? <Loading rows={3} />
          : shown.length ? (
            <ul className={cx('grid gap-2.5', !compact && byCar && 'md:grid-cols-2')}>
              {shown.map((p) => { const on = chosen?.id === p.id; return (
                <li key={p.id}><button type="button" aria-pressed={on} onClick={() => onChoose(on ? null : p)} className={cx('card flex min-h-[68px] w-full items-center gap-3 px-3 py-2.5 text-left', on ? 'card-hero' : 'hover:border-control')}><PartTile name={p.name} /><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{p.name}{p.position ? ` · ${p.position}` : ''}</span><span className="num block break-words text-[13px] text-muted">{partLine(p)}</span></span>{on ? <Icon name="check_circle" size={24} fill className="text-primary" /> : null}</button></li>); })}
            </ul>
          ) : <p className="py-4 text-center text-[14px] text-muted">{byCar ? 'No parts listed for this car yet. Search by name or number.' : 'No match. Try another name or number.'}</p> : null}
      {looking && (found.data?.more || parts.filter((p) => !state.area || p.type === state.area).length > 60) ? <p className="text-center text-[13px] text-muted">There are more. Type a bit more to narrow it down.</p> : null}
    </div>
  );
}
export const LinkedTo = ({ part, onChange, action = 'Change' }: { part: CatalogPart | null; onChange?: () => void; action?: string }) => (
  <div className="card flex items-center gap-3 p-3 md:px-4"><IconTile name={part ? 'link' : 'link_off'} className="!text-accent" /><span className="min-w-0 flex-1 text-[14px]">{part ? <>Linked to <span className="font-semibold">{part.name}</span> · <span className="num">{partLine(part)}</span></> : <Badge look="link">Not linked to cars yet</Badge>}</span>{onChange ? <Button className="!px-4" onClick={onChange}>{part ? action : 'Link'}</Button> : null}</div>
);
