import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { useDelayed, useOnline, usePhone } from '../lib/device';
import { conditionName, count, money, partTypeName, plural } from '../lib/format';
import { usePriceDraft } from '../lib/priceDraft';
import { MOST } from '../lib/prices';
import { pages, useHome, usePickIds, useStock, useSuppliers, type StockFilters, type StockTotals } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Condition, Item, PartType } from '../lib/types';
import { Page } from '../shell/frame';
import { Badge, Button, Chips, cx, Icon, Notice, PartTile, RoundButton, SelectField, Switch, Tick } from '../ui/kit';
import { Menu, Sheet, type MenuItem } from '../ui/overlay';
import { StockBadge, subline } from '../ui/search';
import { LoadFailed, Loading, LoadMore, NoMatch, StateCard } from '../ui/states';

const SHOWS = ['low', 'out', 'notLinked', 'faulty', 'archived'] as const;
type Show = (typeof SHOWS)[number];
const showName: Record<Show, string> = { low: 'Low', out: 'Out', notLinked: 'Not linked', faulty: 'Faulty', archived: 'Archived' };
const SORTS = [{ value: 'name', label: 'Name' }, { value: 'count', label: 'Count' }, { value: 'recent', label: 'Recently changed' }];

/** The filters live in the address, so reload and Back keep them. */
export function useStockFilters() {
  const [p, setP] = useSearchParams(); const { shop, openShops } = useBusiness();
  const one = <T extends string>(k: string, ok: readonly string[]) => (ok.includes(p.get(k) ?? '') ? (p.get(k) as T) : null);
  const f = { q: p.get('q') ?? '', show: one<Show>('show', SHOWS), condition: one<Condition>('condition', ['new', 'used', 'rebuilt']), type: one<PartType>('type', ['genuine', 'aftermarket']), sort: one<string>('sort', ['count', 'recent']) ?? 'name', supplier: /^[0-9a-f-]{36}$/i.test(p.get('supplier') ?? '') ? p.get('supplier') : null, noPhoto: p.get('photo') === 'none', all: p.get('shop') === 'all' && openShops.length > 1 };
  const put = (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true }); };
  const shopId = f.all ? null : shop?.id ?? null;
  const server: StockFilters = { shop: shopId, q: f.q.trim() || undefined, condition: f.condition ?? undefined, partType: f.type ?? undefined, supplier: f.supplier ?? undefined, ...(f.noPhoto ? { noPhoto: true } : {}), sort: f.sort, ...(f.show ? { [f.show]: true } : {}) };
  return { f, put, server, shopId, picking: p.get('pick') === 'prices' };
}
const totalFor = (t: StockTotals | undefined, s: Show | null) => (!t ? null : s === null ? t.items : s === 'low' ? t.low : s === 'out' ? t.out : s === 'notLinked' ? t.notLinked : null);

export function StockList() {
  const phone = usePhone(); const nav = useNavigate(); const { open } = useActions(); const { isManager, canSave, readOnly, openShops, shop, shopName } = useBusiness();
  const { f, put, server, shopId, picking } = useStockFilters(); const pickOn = picking && isManager; const suppliers = useSuppliers().data?.suppliers ?? []; const totals = useHome(shopId); const list = useStock(pickOn && f.all ? { ...server, openOnly: true } : server);
  const items = pages(list.data, (p) => p.items); const plain = !f.q && !f.condition && !f.type && !f.supplier && !f.noPhoto; const total = plain ? totalFor(totals.data, f.show) : null;
  const [q, setQ] = useState(f.q); const typed = useDelayed(q, 300); const last = useRef(f.q);
  useEffect(() => { if (typed !== last.current) { last.current = typed; put({ q: typed.trim() || null }); } }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (f.q !== last.current.trim()) { last.current = f.q; setQ(f.q); } }, [f.q]);
  const clear = () => { setQ(''); last.current = ''; put({ q: null, show: null, condition: null, type: null, supplier: null, photo: null }); };
  const t = totals.data; const add = isManager; const online = useOnline();
  const menu = <Menu items={[{ label: 'Print labels', icon: 'label', onPick: () => nav('/labels') }, { label: 'Holds', icon: 'bookmark', onPick: () => nav('/holds') }, { label: 'Shelf count', icon: 'fact_check', onPick: () => nav('/counts') }, isManager && { label: 'Asked Roam', icon: 'playlist_add', onPick: () => nav('/asked') }, isManager && (readOnly ? { label: 'Price changes', icon: 'sell', onPick: () => nav('/prices/changes') } : { label: 'Change prices', icon: 'sell', onPick: () => { const n = new URLSearchParams(window.location.search); n.set('pick', 'prices'); if (f.show === 'archived') n.delete('show'); nav(`/stock?${n}`); } }), isManager && { label: 'Download', icon: 'download', disabled: !online, onPick: () => open({ do: 'download', what: 'stock' }) }]} />;
  const chip = (s: Show | null, label: string) => <button key={label} type="button" className="chip" aria-pressed={f.show === s} onClick={() => put({ show: s })}>{label}</button>;
  const pick = (label: string, items2: MenuItem[], on: boolean) => <Menu label={label} items={items2} trigger={<button type="button" className={cx('chip', on && 'on')}>{label}<Icon name="expand_more" size={18} /></button>} />;
  const choice = (label: string, on: boolean, onPick: () => void): MenuItem => ({ label, icon: on ? 'check_circle' : 'circle', onPick });
  const search = (
    <div role="search" className="relative min-w-0 flex-1 md:min-w-[260px] md:max-w-[360px]"><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
      <input type="search" aria-label="Search your stock" placeholder="Name, number or barcode" value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-11 !pr-11 md:!min-h-11 [&::-webkit-search-cancel-button]:hidden" />
      {q ? <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-0 top-1/2 grid h-12 w-12 -translate-y-1/2 md:h-11 md:w-11 place-items-center text-muted"><Icon name="close" /></button> : null}</div>
  );
  const extra = [f.condition, f.type, f.supplier, f.noPhoto, f.all, f.sort !== 'name'].filter(Boolean).length;
  const chips = <>{chip(null, 'All')}{chip('low', `Low${t ? ` ${count(t.low)}` : ''}`)}{chip('out', `Out${t ? ` ${count(t.out)}` : ''}`)}{chip('notLinked', `Not linked${t ? ` ${count(t.notLinked)}` : ''}`)}{chip('faulty', 'Faulty')}</>;
  // Picking parts for new prices: the same list, and a tap ticks.
  const { sort: _s, archived: _a, ...wanted } = server; const every = usePickIds(wanted, pickOn); const draft = usePriceDraft(); const picked = useMemo(() => new Set(draft.d.ids), [draft.d.ids]); const [tooMany, setTooMany] = useState(false);
  useEffect(() => { if (pickOn && f.show === 'archived') put({ show: null }); }, [pickOn, f.show]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setTooMany(false), [JSON.stringify(wanted)]);
  const setPicked = (next: string[]) => { if (next.length > MOST) { setTooMany(true); return; } setTooMany(false); draft.pick(next); };
  const tick = (id: string) => setPicked(picked.has(id) ? draft.d.ids.filter((x) => x !== id) : [...draft.d.ids, id]); const found = every.data; const allIn = !!found?.ids.length && found.total === found.ids.length && found.ids.every((id) => picked.has(id));
  const lost = !found && every.isError;
  const pickAll = lost ? <Button icon="refresh" className="!px-4" busy={every.isFetching} onClick={() => void every.refetch()}>Try again</Button> : !found?.total ? null : <Button icon={allIn ? 'remove_done' : 'done_all'} className="!px-4" onClick={() => { if (allIn) { const off = new Set(found.ids); setPicked(draft.d.ids.filter((id) => !off.has(id))); } else if (found.total > MOST) setTooMany(true); else setPicked([...new Set([...draft.d.ids, ...found.ids])]); }}>{allIn ? 'Unpick all' : `Pick all ${count(found.total)}`}</Button>;
  const frame = pickOn ? { title: 'Pick parts', note: found ? plural(found.total, 'part') : lost ? NO_COUNT : null, back: { to: leaving(), label: 'Stock', close: true, straight: true }, actions: pickAll, bar: true,
    bottom: <><span className="num flex items-center font-bold !flex-none" data-testid="picked">{count(picked.size)} picked</span><Button look="primary" icon="sell" disabled={!picked.size} onClick={() => nav('/prices')}>Change prices</Button></> } : null;
  return (
    <Page title="Stock" note={total !== null && list.data ? plural(total, 'item') : null} actions={<>{!add ? null : phone ? <RoundButton look="primary" icon="add" label="Add item" disabled={!canSave} onClick={() => nav('/stock/new')} /> : <Button look="primary" icon="add" disabled={!canSave} onClick={() => nav('/stock/new')}>Add item</Button>}{menu}</>} {...frame}>
      {phone ? <>
        <div className="flex gap-2">{search}<span className="relative"><RoundButton icon="tune" label={`Filters${extra ? `, ${extra} on` : ''}`} onClick={() => open({ do: 'stock-filter' })} />{extra ? <span className="absolute right-0 top-0 h-3 w-3 rounded-full bg-primary" /> : null}</span></div>
        <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 py-1.5">{chips}{pickOn ? null : chip('archived', 'Archived')}</div>
        {pickOn && (found || lost) ? <div className="flex min-h-12 items-center justify-between gap-3"><span className="text-[14px] text-muted">{found ? plural(found.total, 'part') : NO_COUNT}</span>{pickAll}</div> : null}
      </> : <div className="flex flex-wrap items-center gap-x-2 gap-y-3">{search}{chips}<button type="button" className="chip" aria-pressed={f.noPhoto} onClick={() => put({ photo: f.noPhoto ? null : 'none' })}>No photo</button>
        {pick(f.condition ? conditionName[f.condition] : 'Condition', [choice('Any', !f.condition, () => put({ condition: null })), ...(['new', 'used', 'rebuilt'] as Condition[]).map((c) => choice(conditionName[c], f.condition === c, () => put({ condition: c })))], !!f.condition)}
        {pick(f.type ? partTypeName[f.type] : 'Genuine / Aftermarket', [choice('Any', !f.type, () => put({ type: null })), ...(['genuine', 'aftermarket'] as PartType[]).map((c) => choice(partTypeName[c], f.type === c, () => put({ type: c })))], !!f.type)}
        {suppliers.length ? pick(f.supplier ? suppliers.find((s) => s.id === f.supplier)?.name ?? 'Supplier' : 'Supplier', [choice('Any', !f.supplier, () => put({ supplier: null })), ...suppliers.map((s) => choice(s.name, f.supplier === s.id, () => put({ supplier: s.id })))], !!f.supplier) : null}
        {openShops.length > 1 ? pick(f.all ? 'All shops' : `Shop: ${shop?.name}`, [choice(shop?.name ?? '', !f.all, () => put({ shop: null })), choice('All shops', f.all, () => put({ shop: 'all' }))], f.all) : null}
        {pickOn ? null : chip('archived', 'Archived')}<span className="ml-auto">{pick(`Sort: ${SORTS.find((s) => s.value === f.sort)!.label}`, SORTS.map((s) => choice(s.label, f.sort === s.value, () => put({ sort: s.value === 'name' ? null : s.value }))), false)}</span></div>}
      {pickOn && tooMany ? <Notice>5,000 at a time. Use a filter to pick fewer.</Notice> : null}
      {list.isPending ? <Loading rows={8} /> : list.isError && !items.length ? <LoadFailed what="your stock" error={list.error} retry={() => void list.refetch()} />
        : !items.length ? (plain && !f.show ? <StateCard icon="inventory_2" title="No stock yet" text={add ? 'Add your parts one by one or load a stock list.' : undefined}>{add ? <><Button look="primary" icon="upload_file" disabled={!canSave} onClick={() => nav('/uploads/new')}>Load a stock list</Button><Button icon="add" disabled={!canSave} onClick={() => nav('/stock/new')}>Add item</Button></> : null}</StateCard>
          : plain ? <StateCard icon="check_circle" title={f.show === 'archived' ? 'Nothing archived' : f.show === 'notLinked' ? 'Everything is linked' : `No ${showName[f.show!].toLowerCase()} parts`}><Button onClick={clear}>Show all</Button></StateCard> : <NoMatch onClear={clear} text="Try another name or part number." />)
          : phone ? <ul className="flex flex-col gap-2.5">{items.map((i) => pickOn ? <PickRow key={i.id} i={i} shop={f.all ? shopName(i.shopId) : null} on={picked.has(i.id)} onTick={() => tick(i.id)} /> : <PhoneRow key={i.id} i={i} shop={f.all ? shopName(i.shopId) : null} faulty={f.show === 'faulty'} />)}</ul> : pickOn ? <PickTable items={items} shopOf={f.all ? (i) => shopName(i.shopId) : null} picked={picked} onTick={tick} /> : <Table items={items} shopOf={f.all ? (i) => shopName(i.shopId) : null} faulty={f.show === 'faulty'} />}
      {items.length ? <div className="flex items-center justify-between gap-4">{!phone && (pickOn ? found : total !== null) ? <span className="text-[13px] text-muted">Showing {count(items.length)} of {count(pickOn ? found!.total : total!)}</span> : <span />}<span className={phone ? 'w-full' : ''}><LoadMore more={!!list.hasNextPage} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} /></span></div> : null}
    </Page>
  );
}
const NO_COUNT = "Couldn't count these parts";
/** The same list without the ticks. */
const leaving = () => { const n = new URLSearchParams(window.location.search); n.delete('pick'); return `/stock${n.size ? `?${n}` : ''}`; };
function PickRow({ i, shop, on, onTick }: { i: Item; shop: string | null; on: boolean; onTick: () => void }) {
  return (
    <li><button type="button" role="checkbox" aria-checked={on} onClick={onTick} className={cx('card flex w-full items-center gap-3 p-3 text-left', on && '!border-primary shadow-[0_0_14px_color-mix(in_srgb,var(--app-primary)_18%,transparent)]')}>
      <Tick on={on} /><PartTile name={i.name} photo={i.photo} /><span className="min-w-0 flex-1"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{[i.brand, shop].filter(Boolean).join(' · ') || conditionName[i.condition]}</span></span><span className="num shrink-0 text-[16px] font-bold">{money(i.price)}</span>
    </button></li>
  );
}
function PickTable({ items, shopOf, picked, onTick }: { items: Item[]; shopOf: ((i: Item) => string) | null; picked: Set<string>; onTick: (id: string) => void }) {
  const th = 'whitespace-nowrap px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
  return (
    <div className="card overflow-hidden"><table className="w-full text-[14px]">
      <thead><tr className="border-b border-line"><th className={cx(th, 'w-14')}><span className="sr-only">Pick</span></th><th className={th}>Part</th><th className={cx(th, 'hidden min-[1100px]:table-cell')}>Part number</th><th className={th}>Condition</th>{shopOf ? <th className={th}>Shop</th> : null}<th className={cx(th, '!text-right')}>Count</th><th className={cx(th, '!text-right')}>Price</th></tr></thead>
      <tbody>{items.map((i) => { const on = picked.has(i.id); return (
        <tr key={i.id} onClick={() => onTick(i.id)} className={cx('cursor-pointer border-b border-line last:border-0', on ? 'bg-primary/10' : 'hover:bg-raised')}>
          <td className={td}><button type="button" role="checkbox" aria-checked={on} aria-label={`Pick ${i.name}`} onClick={(e) => { e.stopPropagation(); onTick(i.id); }} className="grid h-11 w-11 place-items-center rounded-xl"><Tick on={on} /></button></td>
          <td className={td}><span className="flex items-center gap-3"><PartTile name={i.name} photo={i.photo} /><span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{i.brand}<span className="min-[1100px]:hidden">{i.partNumber ? `${i.brand ? ' · ' : ''}${i.partNumber}` : ''}</span></span></span></span></td>
          <td className={cx(td, 'num hidden min-[1100px]:table-cell')}>{i.partNumber ?? '—'}</td><td className={td}><Badge>{conditionName[i.condition]}</Badge></td>{shopOf ? <td className={cx(td, 'text-muted')}>{shopOf(i)}</td> : null}
          <td className={cx(td, 'num text-right')}>{count(i.onHand)}</td><td className={cx(td, 'num whitespace-nowrap text-right font-medium')}>{money(i.price)}</td>
        </tr>); })}</tbody>
    </table></div>
  );
}
const tone = (i: Item) => (i.onHand === 0 ? 'text-danger' : i.lowStockAt !== null && i.onHand <= i.lowStockAt ? 'text-warning' : 'text-success');
function PhoneRow({ i, shop, faulty }: { i: Item; shop: string | null; faulty?: boolean }) {
  return (
    <li><Link to={`/stock/${i.id}`} className="card flex items-center gap-3 p-3 active:border-primary">
      <PartTile name={i.name} photo={i.photo} />
      <span className="min-w-0 flex-1"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{subline(i) || conditionName[i.condition]}</span>{i.shelfSpot || shop ? <span className="mt-0.5 flex items-center gap-1 text-[12px] text-muted"><Icon name="location_on" size={14} />{[shop, i.shelfSpot].filter(Boolean).join(' · ')}</span> : null}</span>
      <span className="flex shrink-0 flex-col items-end gap-1"><span className={`num text-[20px] font-bold leading-6 ${tone(i)}`}>{count(i.onHand)}</span>{i.held ? <span className="block text-[12px] text-muted">{count(i.held)} held</span> : null}<span className="num text-[13px] font-medium">{money(i.price)}</span>{faulty ? <Badge look="out">{count(i.faulty)} faulty</Badge> : i.archived || i.onHand === 0 || tone(i) === 'text-warning' ? <StockBadge item={i} /> : !i.linked ? <Badge look="link">Not linked</Badge> : null}</span>
    </Link></li>
  );
}
function Table({ items, shopOf, faulty }: { items: Item[]; shopOf: ((i: Item) => string) | null; faulty?: boolean }) {
  const nav = useNavigate();
  const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5';
  const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
  return (
    <div className="card overflow-hidden"><table className="w-full text-[14px]">
      <thead><tr className="border-b border-line"><th className={th}>Part</th><th className={cx(th, 'hidden min-[1100px]:table-cell')}>Part number</th><th className={th}>Condition</th><th className={th}>{shopOf ? 'Shop' : 'Shelf'}</th><th className={th}>Count</th><th className={cx(th, '!text-right')}>Price</th><th className={th}>Cars</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
      <tbody>{items.map((i) => (
        <tr key={i.id} onClick={() => nav(`/stock/${i.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised">
          <td className={td}><Link to={`/stock/${i.id}`} onClick={(e) => e.stopPropagation()} className="flex min-h-11 items-center gap-3"><PartTile name={i.name} photo={i.photo} /><span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{i.brand}<span className="min-[1100px]:hidden">{i.partNumber ? `${i.brand ? ' · ' : ''}${i.partNumber}` : ''}</span></span></span></Link></td>
          <td className={cx(td, 'num hidden min-[1100px]:table-cell')}>{i.partNumber ?? '—'}</td>
          <td className={td}><span className="flex flex-wrap gap-1"><Badge>{conditionName[i.condition]}</Badge>{i.partType ? <Badge>{partTypeName[i.partType]}</Badge> : null}</span></td>
          <td className={cx(td, 'text-muted')}>{shopOf ? shopOf(i) : i.shelfSpot ?? '—'}</td>
          <td className={td}><span className="flex items-center gap-2"><Icon name="circle" fill size={8} className={tone(i)} /><span className="num font-bold">{count(i.onHand)}</span><StockBadge item={i} />{i.held ? <span className="whitespace-nowrap text-[12px] text-muted">{count(i.held)} held</span> : null}{faulty || i.faulty > 0 ? <Badge look="out">{count(i.faulty)} faulty</Badge> : null}</span></td>
          <td className={cx(td, 'num whitespace-nowrap text-right font-medium')}>{money(i.price)}</td>
          <td className={td}>{i.linked ? <Badge look="cyan">Linked</Badge> : <Badge look="link">Not linked</Badge>}</td>
          <td className={td}><Icon name="chevron_right" className="text-muted" /></td>
        </tr>))}</tbody>
    </table></div>
  );
}
export function StockFilterSheet({ onClose }: { onClose: () => void }) {
  const { f, put } = useStockFilters(); const { openShops, shop } = useBusiness(); const suppliers = useSuppliers().data?.suppliers ?? [];
  const [v, setV] = useState({ condition: f.condition, type: f.type, supplier: f.supplier, noPhoto: f.noPhoto, sort: f.sort, all: f.all });
  return (
    <Sheet title="Filter and sort" icon="tune" onClose={onClose} onSubmit={() => put({ condition: v.condition, type: v.type, supplier: v.supplier, photo: v.noPhoto ? 'none' : null, sort: v.sort === 'name' ? null : v.sort, shop: v.all ? 'all' : null })}
      footer={<><Button onClick={() => put({ condition: null, type: null, supplier: null, photo: null, sort: null, shop: null })}>Clear</Button><Button look="primary" type="submit">Show parts</Button></>}>
      <h3>Condition</h3><Chips label="Condition" clearable value={v.condition} onChange={(condition) => setV({ ...v, condition })} options={(['new', 'used', 'rebuilt'] as Condition[]).map((c) => ({ value: c, label: conditionName[c] }))} />
      <h3>Type</h3><Chips label="Type" clearable value={v.type} onChange={(type) => setV({ ...v, type })} options={(['genuine', 'aftermarket'] as PartType[]).map((c) => ({ value: c, label: partTypeName[c] }))} />
      {suppliers.length ? <SelectField label="Supplier" value={v.supplier ?? ''} onChange={(e) => setV({ ...v, supplier: e.target.value || null })}><option value="">Any supplier</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField> : null}
      <div className="flex min-h-12 items-center justify-between gap-3"><h3>No photo</h3><Switch label="No photo" on={v.noPhoto} onChange={(noPhoto) => setV({ ...v, noPhoto })} /></div>
      {openShops.length > 1 ? <><h3>Shop</h3><Chips label="Shop" value={v.all ? 'all' : 'this'} onChange={(s) => setV({ ...v, all: s === 'all' })} options={[{ value: 'this', label: shop?.name ?? 'This shop' }, { value: 'all', label: 'All shops' }]} /></> : null}
      <h3>Sort by</h3><Chips label="Sort by" value={v.sort} onChange={(sort) => setV({ ...v, sort: sort ?? 'name' })} options={SORTS} />
    </Sheet>
  );
}
