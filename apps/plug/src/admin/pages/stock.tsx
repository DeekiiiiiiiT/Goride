import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { usePhone } from '../lib/device';
import { conditionName, count, dayWord, money, PARISHES, partTypeName } from '../lib/format';
import { pages, useBusiness } from '../lib/queries';
import type { Condition, PartType } from '../lib/types';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { Button, cx, Icon, PartThing, Pills, SelectField, Switch, Tag } from '../ui/kit';
import { Pick, Sheet } from '../ui/overlay';
import { CarPicker, partLine, type PickedCar } from '../ui/partPicker';
import { SearchBox } from '../ui/searchBox';
import { ListState, NoMatch, ShowMore, State } from '../ui/states';

type Found = { id: string; businessId: string; store: string; shop: string; parish: string; name: string; brand: string | null; partNumber: string | null; condition: Condition; partType: PartType | null; price: number | null; onHand: number; updatedAt: string };
type FoundPage = { items: Found[]; next: { afterName: string; afterId: string } | null };
const CONDITIONS = (['new', 'used', 'rebuilt'] as Condition[]).map((c) => ({ value: c, label: conditionName[c] })); const TYPES = (['genuine', 'aftermarket'] as PartType[]).map((c) => ({ value: c, label: partTypeName[c] })); const AREAS = PARISHES.map((x) => ({ value: x, label: x }));
const CAR = 'plug-admin-kept-car';
type Filter = { area: string | null; condition: Condition | null; type: PartType | null; all: boolean };
/** The business a list is narrowed to, by name, with a way out. */
export function OneBusiness({ id, onClear }: { id: string; onClear: () => void }) { const name = useBusiness(id).data?.name ?? 'One business'; return <button type="button" className="pill on" aria-label={`Only ${name}. Remove`} onClick={onClear}><Icon name="storefront" size={20} /><span className="max-w-[220px] truncate">{name}</span><Icon name="close" size={18} /></button>; }

export function FindStock() {
  const [p, put] = useFilters(); const phone = usePhone(); const { sheet, open, close } = useSheet(); const byCar = p.get('by') === 'car'; const [car, setCar] = useState<PickedCar | null>(() => { try { return JSON.parse(sessionStorage.getItem(CAR) ?? 'null') as PickedCar | null; } catch { return null; } });
  const f: Filter = { area: AREAS.find((x) => x.value === p.get('area'))?.value ?? null, condition: CONDITIONS.find((x) => x.value === p.get('condition'))?.value ?? null, type: TYPES.find((x) => x.value === p.get('type'))?.value ?? null, all: p.get('all') === '1' }; const q = p.get('q') ?? ''; const business = p.get('business'); const extra = [f.area, f.condition, f.type].filter(Boolean).length;
  const enabled = !byCar || !!car; const query = { q: q || undefined, car: byCar ? car?.car.id : undefined, year: byCar ? car?.year ?? undefined : undefined, parish: f.area, condition: f.condition, partType: f.type, inStock: !f.all, business };
  const list = useInfiniteQuery({ queryKey: ['admin', 'stock', query], enabled, initialPageParam: null as FoundPage['next'], queryFn: ({ signal, pageParam }) => api<FoundPage>(`/partners/admin/stock${qs({ ...query, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (x) => x.next }); const rows = pages(list.data, (x) => x.items);
  const pickCar = (c: PickedCar | null) => { setCar(c); if (c) sessionStorage.setItem(CAR, JSON.stringify(c)); else sessionStorage.removeItem(CAR); }; const clear = () => put({ q: null, area: null, condition: null, type: null, business: null });
  const way = (car_: boolean, label: string) => <button type="button" aria-pressed={byCar === car_} onClick={() => put({ by: car_ ? 'car' : null })} className={cx('min-h-12 rounded-full px-5 md:min-h-11 font-semibold focus-visible:outline-signal', byCar === car_ ? 'bg-signal text-deep' : 'bg-white/15 text-white hover:bg-white/25')}>{label}</button>;
  const left = (i: Found) => <Tag look={i.onHand ? 'ok' : 'out'}>{i.onHand ? `${count(i.onHand)} in stock` : 'Out'}</Tag>; const only = business ? <OneBusiness id={business} onClear={() => put({ business: null })} /> : null;
  return (
    <Page title="Find stock" back={phone ? '/more' : undefined}>
      <section aria-label="Look for" className="hero flex flex-col gap-4 p-4 md:p-6"><div role="group" aria-label="How to look" className="flex gap-2">{way(false, 'By part')}{way(true, 'By car')}</div>
        {byCar ? <div className="rounded-2xl bg-surface p-4 text-ink"><CarPicker value={car} onPick={pickCar} /></div> : null}
        <div className="flex gap-3"><SearchBox className="flex-1 text-ink" label="Part name or number" value={q} onValue={(v) => put({ q: v || null })} />{phone ? <button type="button" aria-label={extra ? `Filters, ${extra} on` : 'Filters'} onClick={() => open('filters')} className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white text-deep focus-visible:outline-signal"><Icon name="tune" size={22} />{extra ? <span className="num absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-signal text-[12px] font-extrabold">{extra}</span> : null}</button> : null}</div></section>
      {phone ? only : <div className="flex flex-wrap items-center gap-2"><Pick label="Area" any="Any area" value={f.area} options={AREAS} onPick={(v) => put({ area: v })} /><Pick label="Condition" any="New or used" value={f.condition} options={CONDITIONS} onPick={(v) => put({ condition: v })} /><Pick label="Maker" any="Genuine or not" value={f.type} options={TYPES} onPick={(v) => put({ type: v })} />{only}<span className="ml-auto flex items-center gap-1 font-semibold">In stock only<Switch label="In stock only" on={!f.all} onChange={(on) => put({ all: on ? null : '1' })} /></span></div>}
      {!enabled ? null : <ListState q={list} what="stock" rows={rows.length} empty={q || extra || business ? <NoMatch onClear={clear} /> : <State thing="part" title={byCar ? 'No store has parts for this car' : 'No stock yet'} />}>
        {phone ? <ul className="flex flex-col gap-3">{rows.map((i) => <li key={i.id} data-testid="found" className="card flex items-start gap-3 p-4"><PartThing name={i.name} /><span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{i.name}</span>{partLine(i) ? <span className="block text-[14px] text-muted">{partLine(i)}</span> : null}<span className="block text-[14px] text-muted">{[...new Set([i.store, i.shop, i.parish])].join(', ')}</span><span className="mt-2 flex flex-wrap gap-1.5">{left(i)}<Tag>{conditionName[i.condition]}</Tag>{i.partType ? <Tag>{partTypeName[i.partType]}</Tag> : null}</span></span><span className="shrink-0 text-right"><span className="num block font-extrabold">{money(i.price)}</span><span className="block text-[13px] text-muted">{dayWord(i.updatedAt)}</span></span></li>)}</ul>
          : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Part</th><th>Shop</th><th>Condition</th><th>Stock</th><th>Price</th><th className="!text-right">Last changed</th></tr></thead><tbody>{rows.map((i) => <tr key={i.id} data-testid="found"><td><span className="flex items-center gap-3"><PartThing name={i.name} /><span className="min-w-0"><span className="block font-semibold">{i.name}</span><span className="block text-[14px] text-muted">{partLine(i)}</span></span></span></td><td><span className="block">{i.store}</span><span className="block text-[14px] text-muted">{[...new Set([i.shop, i.parish])].join(', ')}</span></td><td><span className="flex flex-wrap gap-1"><Tag>{conditionName[i.condition]}</Tag>{i.partType ? <Tag>{partTypeName[i.partType]}</Tag> : null}</span></td><td>{left(i)}</td><td className="num whitespace-nowrap font-extrabold">{money(i.price)}</td><td className="whitespace-nowrap text-right">{dayWord(i.updatedAt)}</td></tr>)}</tbody></table></div>}
        <ShowMore q={list} /></ListState>}
      {sheet === 'filters' && phone ? <Filters now={f} onClose={close} onShow={(v) => { put({ area: v.area, condition: v.condition, type: v.type, all: v.all ? '1' : null }); close(); }} /> : null}
    </Page>
  );
}
function Filters({ now, onClose, onShow }: { now: Filter; onClose: () => void; onShow: (v: Filter) => void }) {
  const [v, set] = useState(now); const title = (t: string) => <p className="mb-2 text-[14px] font-semibold">{t}</p>;
  return <Sheet title="Filters" icon="tune" onClose={onClose} onSubmit={() => onShow(v)} footer={<><Button onClick={() => set({ area: null, condition: null, type: null, all: false })}>Clear</Button><Button look="primary" type="submit">Show parts</Button></>}>
    <SelectField label="Area" value={v.area ?? ''} onChange={(e) => set({ ...v, area: e.target.value || null })}><option value="">Any area</option>{PARISHES.map((x) => <option key={x}>{x}</option>)}</SelectField>
    <div>{title('Condition')}<Pills label="Condition" value={v.condition ?? ''} onChange={(c) => set({ ...v, condition: (c || null) as Condition | null })} options={[{ value: '', label: 'Any' }, ...CONDITIONS]} /></div><div>{title('Maker')}<Pills label="Maker" value={v.type ?? ''} onChange={(c) => set({ ...v, type: (c || null) as PartType | null })} options={[{ value: '', label: 'Any' }, ...TYPES]} /></div>
    <div className="flex items-center justify-between border-t border-line pt-3 font-semibold">In stock only<Switch label="In stock only" on={!v.all} onChange={(on) => set({ ...v, all: !on })} /></div></Sheet>;
}
