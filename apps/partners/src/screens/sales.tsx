import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { count, date, isoDay, money, plural, span } from '../lib/format';
import { pages, useNotSelling, useSalesReport } from '../lib/queries';
import { change, daysIn, MOST_DAYS, RANGES, salesDates } from '../lib/salesDates';
import { useBusiness } from '../lib/session';
import type { BestSeller, SalesReport, Unsold } from '../lib/types';
import { Page } from '../shell/frame';
import { Bars, unitOf } from '../ui/bars';
import { Badge, Button, cx, Field, Icon, IconTile, PartTile, Tip } from '../ui/kit';
import { Menu, Sheet } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';

/** Dates and shop live in the address, so reload, Back and a shared link keep them. */
function useSalesFilters() {
  const [p, setP] = useSearchParams(); const { business } = useBusiness();
  const put = (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true }); };
  const shop = business.shops.length > 1 && business.shops.some((s) => s.id === p.get('shop')) ? p.get('shop') : null; const days = ['30', '90'].includes(p.get('days') ?? '') ? Number(p.get('days')) : 60;
  return { dates: salesDates({ range: p.get('range'), from: p.get('from'), to: p.get('to') }), shop, days, put };
}
type Put = ReturnType<typeof useSalesFilters>['put'];
const tick = (on: boolean) => (on ? 'check_circle' : 'circle');
function ShopChip({ shop, put }: { shop: string | null; put: Put }) {
  const { business, shopName } = useBusiness(); if (business.shops.length < 2) return null; const label = shop ? shopName(shop) : 'All shops';
  return <Menu label="Shop" items={[{ label: 'All shops', icon: tick(!shop), onPick: () => put({ shop: null }) }, ...business.shops.map((s) => ({ label: s.name, icon: tick(shop === s.id), onPick: () => put({ shop: s.id }) }))]}
    trigger={<button type="button" aria-label={`Shop: ${label}`} className={cx('chip min-w-0 max-w-[220px]', shop && 'on')}><Icon name="location_on" size={18} /><span className="truncate">{label}</span><Icon name="expand_more" size={18} /></button>} />;
}

export function Sales() {
  const phone = usePhone(); const { open } = useActions(); const { dates, shop, put } = useSalesFilters(); const q = useSalesReport(dates, shop); const r = q.data;
  const label = [dates.label, span(dates.from, dates.to)].filter(Boolean).join(' · ');
  const chips = <><Menu label="Dates" items={[...RANGES.map((x) => ({ label: x.label, icon: tick(dates.range === x.value), onPick: () => put({ range: x.value === 'month' ? null : x.value, from: null, to: null }) })), { label: 'Pick dates', icon: 'calendar_month', onPick: () => open({ do: 'sales-dates' }) }]}
    trigger={<button type="button" aria-label={`Dates: ${label}`} className="chip on min-w-0"><Icon name="calendar_month" size={18} /><span className="truncate">{label}</span><Icon name="expand_more" size={18} /></button>} /><ShopChip shop={shop} put={put} /></>;
  const empty = !!r && r.totals.saleCount === 0 && r.totals.returnedParts === 0;
  return (
    <Page title="Sales" back={phone ? { to: '/more', label: 'More' } : undefined} actions={phone ? null : chips}>
      {phone ? <div className="flex flex-wrap gap-x-2 gap-y-3">{chips}</div> : null}
      {r ? <div className={cx('flex flex-col gap-4 transition-opacity md:gap-6', q.isPlaceholderData && 'opacity-50')} aria-busy={q.isPlaceholderData || undefined}>
        {empty ? <StateCard icon="bar_chart" title="No sales in these dates">{dates.range !== '30-days' ? <Button onClick={() => put({ range: '30-days', from: null, to: null })}>See last 30 days</Button> : null}</StateCard> : <Report r={r} before={span(dates.before.from, dates.before.to)} days={daysIn(dates)} allShops={!shop} />}
        {phone || empty ? <Unsolds shop={shop} /> : null}
      </div> : q.isError ? <LoadFailed what="your sales" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={6} />}
    </Page>
  );
}
function Figure({ icon, label, value, note, tip, main }: { icon: string; label: string; value: string; note?: ReactNode; tip?: string; main?: boolean }) {
  return (
    <section aria-label={label} className={cx('card flex min-w-0 flex-col gap-1.5 p-3.5 md:p-5', main && 'card-hero')}>
      <span className="flex min-h-6 items-center gap-1.5 text-[13px] text-muted md:gap-2"><Icon name={icon} size={18} className="text-primary" /><span className="min-w-0 flex-1 whitespace-nowrap">{label}</span>{tip ? <Tip label={`About ${label}`}>{tip}</Tip> : null}</span>
      <span className={cx('num font-bold leading-8 md:text-[26px]', value.length > 13 ? 'text-[16px]' : value.length > 10 ? 'text-[18px]' : 'text-[22px]')}>{value}</span>
      <span className="min-h-[18px] text-[12px] leading-[18px] text-muted">{note}</span>
    </section>
  );
}
function Change({ now, before, on }: { now: number | null; before: number | null | undefined; on?: string }) {
  const c = change(now, before); if (c === null) return null;
  return c === 0 ? <>Same{on ? ` as ${on}` : ''}</> : <span className={c > 0 ? 'text-success' : 'text-warning'}><span aria-hidden="true">{c > 0 ? '▲' : '▼'} </span><span className="sr-only">{c > 0 ? 'Up ' : 'Down '}</span>{count(Math.abs(c))}%{on ? ` on ${on}` : ''}</span>;
}
function Report({ r, before, days, allShops }: { r: SalesReport; before: string; days: number; allShops: boolean }) {
  const phone = usePhone(); const { open } = useActions(); const t = r.totals; const b = r.before; const fair = !!b && b.sales > 0; const long = Math.max(money(t.sales).length, money(t.profit).length) > 10; const unit = unitOf(days);
  return (
    <>
      <div className={cx('grid grid-cols-2 gap-3 md:gap-4', long ? 'lg:grid-cols-4' : 'md:grid-cols-4')}>
        <Figure main icon="payments" label="Sales" value={money(t.sales)} note={fair ? <Change now={t.sales} before={b.sales} on={before} /> : null} />
        <Figure icon="trending_up" label="Profit on parts" value={money(t.profit)} tip="Sales less what the parts cost you. Rent, wages, faulty and lost stock aren't taken off." note={fair ? <Change now={t.profit} before={b.profit} /> : null} />
        <Figure icon="inventory_2" label="Parts sold" value={count(t.parts).replace('-', '−')} note={t.returnedParts ? `${count(t.returnedParts)} returned` : null} />
        <Figure icon="receipt_long" label="Sales made" value={count(t.saleCount)} note={fair ? <Change now={t.saleCount} before={b.saleCount} /> : null} />
      </div>
      {t.noCostParts > 0 ? <button type="button" onClick={() => open({ do: 'no-cost' })} className="badge-low flex min-h-12 items-center gap-3 rounded-card border px-4 py-2 text-left text-[14px] font-medium"><Icon name="warning" /><span className="flex-1 text-ink">Cost missing on {plural(t.noCostParts, 'part')}</span><Icon name="chevron_right" /></button> : null}
      {r.bars.length > 1 && r.bars.some((x) => x.sales > 0) ? <section className="card flex flex-col gap-3 p-4 md:p-6"><h2>{`Each ${unit}`}</h2><Bars key={r.bars[0].from + r.bars.length} bars={r.bars} unit={unit} /></section> : null}
      <div className="grid items-start gap-6 lg:grid-cols-12"><Best r={r} allShops={allShops} />{phone ? null : <UnsoldCard />}</div>
    </>
  );
}
function Best({ r, allShops }: { r: SalesReport; allShops: boolean }) {
  const [by, setBy] = useState<'money' | 'count'>('money'); const phone = usePhone(); const nav = useNavigate(); const { business, shopName } = useBusiness();
  const list = by === 'money' ? r.bestByMoney : r.bestByCount; const of = (x: BestSeller) => (by === 'money' ? x.sales : x.parts); const most = Math.max(...list.map(of), 1);
  const line = (x: BestSeller) => <span aria-hidden="true" className="block h-[3px] overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(0, (of(x) / most) * 100)}%` }} /></span>;
  const where = (x: BestSeller) => (allShops && business.shops.length > 1 ? shopName(x.shopId) : null); const th = 'whitespace-nowrap px-2 py-2 text-right text-[12px] font-medium text-muted'; const td = 'num whitespace-nowrap px-2 py-2.5 text-right';
  if (!list.length) return null;
  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4 md:p-6 lg:col-span-7">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2>Best sellers</h2>
        <div role="group" aria-label="Best sellers by" className="flex rounded-full border border-line bg-raised p-0.5">{(['money', 'count'] as const).map((k) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={cx('chip', by !== k && '!border-transparent')}>By {k}</button>)}</div></div>
      {phone ? <ul>{list.map((x) => <li key={x.itemId}><Link to={`/stock/${x.itemId}`} className="block pb-3 pt-2"><span className="flex items-center gap-3 pb-2.5"><PartTile name={x.name} /><span className="min-w-0 flex-1"><span className="block font-medium">{x.name}{x.archived ? <> <Badge>Archived</Badge></> : null}</span><span className="block text-[13px] text-muted">{[x.brand, where(x), by === 'money' ? `${count(x.parts)} sold` : money(x.sales)].filter(Boolean).join(' · ')}</span></span><span className="num shrink-0 font-bold">{by === 'money' ? money(x.sales) : count(x.parts)}</span></span>{line(x)}</Link></li>)}</ul>
        : <table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={cx(th, '!pl-0 !text-left')}>Part</th><th className={th}>Sold</th><th className={th}>Sales</th><th className={cx(th, '!pr-0')}>Profit</th></tr></thead>
          <tbody>{list.map((x) => <tr key={x.itemId} onClick={() => nav(`/stock/${x.itemId}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised"><td className="w-full py-2.5 pr-2"><Link to={`/stock/${x.itemId}`} onClick={(e) => e.stopPropagation()} className="flex min-h-11 items-center gap-3"><PartTile name={x.name} /><span className="min-w-0 flex-1"><span className="block font-medium">{x.name}{x.archived ? <> <Badge>Archived</Badge></> : null}</span><span className="mb-1.5 block text-[13px] text-muted">{[x.brand, where(x)].filter(Boolean).join(' · ')}</span>{line(x)}</span></Link></td><td className={td}>{count(x.parts)}</td><td className={cx(td, 'font-medium')}>{money(x.sales)}</td><td className={cx(td, '!pr-0')}>{money(x.profit)}</td></tr>)}</tbody></table>}
    </section>
  );
}
const lastSold = (x: Unsold) => (x.lastSoldAt ? `Last sold ${date(isoDay(x.lastSoldAt), true)}` : 'Never sold');
const shelfLine = (t: { items: number; tiedUp: number | null }) => (t.items ? [plural(t.items, 'part'), t.tiedUp !== null ? `${money(t.tiedUp)} on the shelf` : null].filter(Boolean).join(' · ') : 'Nothing has sat for 60 days');
const toUnsold = (shop: string | null) => `/sales/not-selling${shop ? `?shop=${shop}` : ''}`;
/** The way to Not selling on a phone, and when there's nothing else to show. */
function Unsolds({ shop }: { shop: string | null }) {
  const nav = useNavigate(); const t = useNotSelling(60, shop, 4).data?.pages[0]?.totals;
  return <button type="button" onClick={() => nav(toUnsold(shop))} className="card flex min-h-16 items-center gap-3 p-3 text-left hover:border-primary"><IconTile name="hourglass_empty" /><span className="min-w-0 flex-1"><span className="block font-medium">Not selling</span><span className="block text-[13px] text-muted">{t ? shelfLine(t) : ' '}</span></span><Icon name="chevron_right" className="text-muted" /></button>;
}
function UnsoldCard() {
  const nav = useNavigate(); const { shop } = useSalesFilters(); const q = useNotSelling(60, shop, 4); const p = q.data?.pages[0];
  return (
    <section className="card flex flex-col gap-3 p-6 lg:col-span-5"><div><h2 className="flex items-center gap-2"><Icon name="hourglass_empty" className="text-primary" />Not selling</h2>{p ? <p className="mt-1 text-[13px] text-muted">{shelfLine(p.totals)}</p> : null}</div>
      {p ? p.items.length ? <ul>{p.items.slice(0, 4).map((x) => <li key={x.itemId} className="border-b border-line last:border-0"><Link to={`/stock/${x.itemId}`} className="flex min-h-11 items-center gap-3 py-2.5 hover:text-primary"><PartTile name={x.name} /><span className="min-w-0 flex-1"><span className="block font-medium">{x.name}</span><span className="block text-[13px] text-muted">{[x.brand, lastSold(x)].filter(Boolean).join(' · ')}</span></span><span className="num whitespace-nowrap text-[14px] font-medium">{money(x.tiedUp)}</span></Link></li>)}</ul> : null
        : q.isError ? <Button icon="refresh" onClick={() => void q.refetch()}>Try again</Button> : <span role="status" aria-label="Loading" className="skeleton h-40" />}
      <Button onClick={() => nav(toUnsold(shop))}>See all</Button></section>
  );
}

export function NotSelling() {
  const phone = usePhone(); const nav = useNavigate(); const { shop, days, put } = useSalesFilters(); const { business, shopName } = useBusiness(); const q = useNotSelling(days, shop); const p = q.data?.pages[0]; const items = pages(q.data, (x) => x.items);
  const chips = <>{[30, 60, 90].map((d) => <button key={d} type="button" className="chip" aria-pressed={days === d} onClick={() => put({ days: d === 60 ? null : String(d) })}>{d} days</button>)}<ShopChip shop={shop} put={put} /></>;
  const where = (x: Unsold) => (business.shops.length > 1 ? shopName(x.shopId) : null); const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
  return (
    <Page title="Not selling" back={{ to: '/sales', label: 'Sales' }} actions={phone ? null : chips}>
      {phone ? <div className="flex flex-wrap gap-x-2 gap-y-3">{chips}</div> : null}
      {!p ? q.isError ? <LoadFailed what="this list" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={6} />
        : !p.inStock ? <StateCard icon="inventory_2" title="No parts in stock" /> : !items.length ? <StateCard icon="check_circle" title={`Nothing has sat for ${days} days`} />
          : <div className={cx('flex flex-col gap-2.5 transition-opacity md:gap-6', q.isPlaceholderData && 'opacity-50')} aria-busy={q.isPlaceholderData || undefined}>
            <section aria-label="On the shelf" className="card flex items-center gap-3 p-4"><IconTile name="hourglass_empty" className="!text-warning" /><span className="flex min-w-0 flex-col md:flex-row md:items-baseline md:gap-3"><span className="num text-[24px] font-bold leading-8">{money(p.totals.tiedUp)}</span><span className="text-[14px] text-muted">on the shelf · {plural(p.totals.items, 'part')}{p.totals.noCostItems ? ` · ${count(p.totals.noCostItems)} with no cost` : ''}</span></span></section>
            {phone ? <ul className="flex flex-col gap-2.5">{items.map((x) => <li key={x.itemId}><Link to={`/stock/${x.itemId}`} className="card flex items-center gap-3 p-3 active:border-primary"><PartTile name={x.name} /><span className="min-w-0 flex-1"><span className="block font-medium">{x.name}</span><span className="block text-[13px] text-muted">{[x.brand, where(x)].filter(Boolean).join(' · ')}</span><span className={cx('block text-[12px]', x.lastSoldAt ? 'text-muted' : 'text-warning')}>{lastSold(x)}</span></span><span className="shrink-0 text-right"><span className="num block font-bold">{money(x.tiedUp)}</span><span className="block text-[13px] text-muted">{count(x.onHand)} in stock</span></span></Link></li>)}</ul>
              : <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Part</th><th className={th}>Shop</th><th className={cx(th, '!text-right')}>In stock</th><th className={th}>Last sold</th><th className={cx(th, '!text-right')}>Cost on the shelf</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
                <tbody>{items.map((x) => <tr key={x.itemId} onClick={() => nav(`/stock/${x.itemId}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised"><td className={td}><Link to={`/stock/${x.itemId}`} onClick={(e) => e.stopPropagation()} className="flex min-h-11 items-center gap-3"><PartTile name={x.name} /><span className="min-w-0"><span className="block font-medium">{x.name}</span><span className="block text-[13px] text-muted">{x.brand}</span></span></Link></td><td className={cx(td, 'text-muted')}>{shopName(x.shopId)}</td><td className={cx(td, 'num text-right font-bold')}>{count(x.onHand)}</td><td className={td}>{x.lastSoldAt ? date(isoDay(x.lastSoldAt), true) : <Badge look="low">Never sold</Badge>}</td><td className={cx(td, 'num whitespace-nowrap text-right font-medium')}>{money(x.tiedUp)}</td><td className={td}><Icon name="chevron_right" className="text-muted" /></td></tr>)}</tbody></table></div>}
            <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
          </div>}
    </Page>
  );
}

export function SalesDatesSheet({ onClose }: { onClose: () => void }) {
  const { dates, put } = useSalesFilters(); const [v, setV] = useState({ from: dates.from, to: dates.to });
  const wrong = !v.from || !v.to ? null : v.from > v.to ? 'This is before the first day.' : daysIn(v) > MOST_DAYS ? `Pick ${MOST_DAYS} days or fewer.` : null; const ready = !!v.from && !!v.to && !wrong;
  const box = (k: 'from' | 'to', label: string) => <Field label={label} error={k === 'to' ? wrong : null}>{(p) => <input {...p} type="date" className="field" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}</Field>;
  return <Sheet title="Pick dates" icon="calendar_month" onClose={onClose} onSubmit={() => { if (ready) put({ range: null, from: v.from, to: v.to }); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" disabled={!ready}>Show sales</Button></>}><div className="grid grid-cols-2 gap-3">{box('from', 'From')}{box('to', 'To')}</div></Sheet>;
}
export function NoCostSheet({ onClose }: { onClose: () => void }) {
  const { dates, shop } = useSalesFilters(); const { canSave } = useBusiness(); const q = useSalesReport(dates, shop); const list = q.data?.noCostItems ?? [];
  return (
    <Sheet title="Cost missing" icon="warning" onClose={onClose}>
      <p className="text-[14px] text-muted">These are left out of your profit. Costs you add count from the next sale.</p>
      {q.data ? <ul className="flex flex-col gap-2.5">{list.map((x) => <li key={x.itemId}><Link to={`/stock/${x.itemId}${canSave ? '/edit' : ''}`} className="card flex min-h-14 items-center gap-3 p-3 hover:border-primary"><PartTile name={x.name} /><span className="min-w-0 flex-1 font-medium">{x.name}</span>{canSave ? <span className="text-[13px] text-muted">Add cost</span> : null}<Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul> : q.isError ? <LoadFailed what="these parts" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}
      {list.length === 20 ? <p className="text-[13px] text-muted">These are the first 20.</p> : null}
    </Sheet>
  );
}
