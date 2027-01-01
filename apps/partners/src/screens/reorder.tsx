import { useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { count, date, isoDay, money } from '../lib/format';
import { useAllowed, wasTold } from '../lib/alerts';
import { canAlert, clearAlerts, onAlert } from '../lib/phone';
import { pages, useMorningAlerts, useOrdered, useReorder, useSuppliers } from '../lib/queries';
import { amountOf, groupsOf, totalLine, type Group } from '../lib/reorder';
import { daysIn } from '../lib/salesDates';
import { useBusiness, useSave } from '../lib/session';
import type { OrderedItem, ReorderItem } from '../lib/types';
import { Page } from '../shell/frame';
import { useAmounts, useMarkOrdered } from '../sheets/reorder';
import { Badge, Button, cx, Icon, IconTile, PartTile, RoundButton, Stepper, Tip } from '../ui/kit';
import { Menu, useToast } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';

const COVERS = [{ value: 14, label: '2 weeks' }, { value: 30, label: '1 month' }, { value: 60, label: '2 months' }];
/** How long, which shop and which tab live in the address, so reload and Back keep them. */
export function useReorderFilters() {
  const [p, setP] = useSearchParams(); const { openShops } = useBusiness();
  const put = (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true }); };
  return { cover: ['14', '60'].includes(p.get('cover') ?? '') ? Number(p.get('cover')) : 30, shop: openShops.length > 1 && openShops.some((s) => s.id === p.get('shop')) ? p.get('shop') : null, tab: p.get('tab') === 'ordered' ? 'ordered' as const : 'order' as const, put };
}
const tick = (on: boolean) => (on ? 'check_circle' : 'circle');

export function Reorder() {
  const phone = usePhone(); const nav = useNavigate(); const { action, open } = useActions(); const { openShops, shopName } = useBusiness(); const { cover, shop, tab, put } = useReorderFilters();
  const q = useReorder(cover, shop); const r = q.data; const { amounts } = useAmounts(); const label = COVERS.find((c) => c.value === cover)!.label; const where = shop ? shopName(shop) : 'All shops';
  // The email's "Turn it off" opens the switch, once the app is in the business the link names.
  const { search } = useLocation();
  useEffect(() => {
    const at = new URLSearchParams(search); if (!at.has('morning') || at.has('business')) return;
    at.delete('morning'); nav(`/reorder${at.size ? `?${at}` : ''}`, { replace: true }); open({ do: 'morning-alerts' });
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  // The phone's messages about this list are read now. A new one refreshes it.
  const { refetch } = q; useEffect(() => { clearAlerts(); return onAlert(() => void refetch()); }, [refetch]);
  // The app explains alerts once, when there is something they would have told (P1-105).
  const [allowed] = useAllowed('reorder'); const asking = canAlert && !!allowed && allowed !== 'no' && !!r?.items.length && !action && !wasTold() && !/[?&](morning|business)=/.test(search); const alerts = useMorningAlerts(asking);
  useEffect(() => { if (asking && alerts.data && !(alerts.data.push && allowed === 'yes')) open({ do: 'phone-alerts' }); }, [asking, alerts.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const menu = <Menu items={[{ label: 'Suppliers', icon: 'local_shipping', onPick: () => nav('/suppliers') }, { label: 'Morning alerts', icon: 'notifications', onPick: () => open({ do: 'morning-alerts' }) }]} />;
  const chips = <>{tab === 'order' ? <Menu label="How long it should last" items={COVERS.map((c) => ({ label: `Enough for ${c.label}`, icon: tick(c.value === cover), onPick: () => put({ cover: c.value === 30 ? null : String(c.value) }) }))} trigger={<button type="button" className="chip max-md:!min-h-12 min-w-0"><Icon name="calendar_month" size={18} className="text-primary" /><span className="truncate">Enough for {label}</span><Icon name="expand_more" size={18} /></button>} /> : null}
    {openShops.length > 1 ? <Menu label="Shop" items={[{ label: 'All shops', icon: tick(!shop), onPick: () => put({ shop: null }) }, ...openShops.map((s) => ({ label: s.name, icon: tick(shop === s.id), onPick: () => put({ shop: s.id }) }))]} trigger={<button type="button" aria-label={`Shop: ${where}`} className={cx('chip max-md:!min-h-12 min-w-0 max-w-[220px]', shop && 'on')}><Icon name="location_on" size={18} className="text-primary" /><span className="truncate">{where}</span><Icon name="expand_more" size={18} /></button>} /> : null}</>;
  const tabs = <div role="group" aria-label="Show" className="card flex gap-1 p-1 md:w-fit">{([['order', 'To order', r?.total], ['ordered', 'Ordered', r?.ordered]] as const).map(([k, name, n]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => put({ tab: k === 'order' ? null : k })} className={cx('min-h-12 flex-1 rounded-xl border px-5 text-[15px] font-medium md:min-h-11 md:flex-none', tab === k ? 'border-primary bg-primary/15 text-ink' : 'border-transparent text-muted hover:text-ink')}>{name}{n === undefined ? '' : ` ${count(n)}`}</button>)}</div>;
  const total = r?.items.length && tab === 'order' ? <p className="flex items-center gap-2"><span className="num text-[16px] font-bold md:text-[18px]" data-testid="reorder-total">{totalLine(r.items, amounts, true)}</span><Tip label="About these amounts">Based on what you sold in the last 90 days, plus your low-stock level. Change any amount.</Tip></p> : null;
  return (
    <Page title="Reorder" back={phone ? { to: '/more', label: 'More' } : undefined} menu={menu} actions={phone ? null : chips}>
      <div className="flex flex-wrap items-center justify-between gap-4 max-md:flex-col max-md:items-stretch">{tabs}{phone ? <div className="flex flex-wrap gap-2 empty:hidden">{chips}</div> : null}{total}</div>
      {tab === 'ordered' ? <Ordered shop={shop} /> : r ? <div className={cx('flex flex-col gap-4 transition-opacity md:gap-6', q.isPlaceholderData && 'opacity-50')} aria-busy={q.isPlaceholderData || undefined}>
        {!r.items.length ? r.started ? <StateCard icon="check_circle" title="Nothing to reorder" text="Parts show here when they run low." /> : <StateCard icon="inventory_2" title="Nothing to reorder yet" text="Sell parts or set low-stock levels, and we'll tell you what to buy."><Button look="primary" onClick={() => nav('/stock')}>Set low-stock levels</Button></StateCard> : null}
        {r.total > r.items.length ? <p className="text-[13px] text-muted">Showing the {count(r.items.length)} most urgent of {count(r.total)}</p> : null}
        {groupsOf(r).map((g) => <GroupCard key={g.id ?? '-'} g={g} />)}
      </div> : q.isError ? <LoadFailed what="your list" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={5} />}
    </Page>
  );
}
function GroupCard({ g }: { g: Group }) {
  const phone = usePhone(); const { open } = useActions(); const { canSave } = useBusiness(); const { amounts } = useAmounts(); const none = g.items.every((i) => amountOf(i, amounts) === 0);
  const go = g.id ? <Button icon="send" disabled={!canSave || none} aria-label={`Send list to ${g.name}`} className="shrink-0 enabled:!border-primary enabled:!bg-primary/10" onClick={() => open({ do: 'send-list', supplier: g.id! })}>Send list</Button>
    : <Button disabled={!canSave} className="shrink-0" onClick={() => open({ do: 'pick-supplier' })}>Pick supplier</Button>;
  const th = 'px-2 py-2 text-left align-bottom text-[12px] font-medium text-muted';
  return (
    <section aria-label={g.name} className="card flex flex-col gap-1 p-4 lg:p-6">
      <div className="flex items-center justify-between gap-3 pb-2"><div className="min-w-0 md:flex md:flex-wrap md:items-baseline md:gap-x-3"><h2>{g.name}</h2><p className="text-[13px] text-muted">{totalLine(g.items, amounts)}</p></div>{go}</div>
      {phone ? <ul>{g.items.map((i) => <PhoneRow key={i.itemId} i={i} />)}</ul>
        : <table className="w-full table-fixed text-[14px]"><colgroup><col /><col className="w-[58px] lg:w-[90px]" /><col className="w-[112px] lg:w-[140px]" /><col className="w-[66px] lg:w-[120px]" /><col className="w-[176px] lg:w-[190px]" /><col className="w-[98px] lg:w-[130px]" /><col className="w-[52px]" /></colgroup>
          <thead><tr className="border-b border-line"><th className={cx(th, '!pl-0')}>Part</th><th className={cx(th, '!text-right')}>In stock</th><th className={th}>Lasts</th><th className={cx(th, '!text-right')}>Sold in 90 days</th><th className={cx(th, '!text-center')}>Order</th><th className={cx(th, '!text-right')}>Cost</th><th className={th}><span className="sr-only">Options</span></th></tr></thead>
          <tbody>{g.items.map((i) => <TableRow key={i.itemId} i={i} />)}</tbody></table>}
    </section>
  );
}
const days = (n: number) => (n < 1 ? 'less than a day' : `about ${count(n)} ${n === 1 ? 'day' : 'days'}`);
const lasts = (i: ReorderItem) => (i.state === 'out' ? 'Out of stock' : [`${count(i.onHand)} left`, i.daysLeft === null ? null : days(i.daysLeft)].filter(Boolean).join(' · '));
function useRow(i: ReorderItem) {
  const { openShops, shopName } = useBusiness(); const { shop } = useReorderFilters(); const { amounts, setAmount } = useAmounts(); const qty = amountOf(i, amounts);
  return { qty, under: [i.brand, openShops.length > 1 && !shop ? shopName(i.shopId) : null].filter(Boolean).join(' · '), step: <Stepper value={qty} min={0} label={`Order ${i.name}`} onChange={(n) => setAmount(i.itemId, n)} />, menu: <RowMenu i={i} qty={qty} /> };
}
function RowMenu({ i, qty }: { i: ReorderItem; qty: number }) {
  const nav = useNavigate(); const { open } = useActions(); const { canSave, path } = useBusiness(); const toast = useToast(); const mark = useMarkOrdered(() => undefined);
  const remind = useSave<boolean>((reorder, key) => api(path(`/stock/${i.itemId}`), { method: 'PATCH', key, body: { reorder } }), (_r, on) => (on ? toast('Back on the list') : toast(`${i.name} won't be listed again`, false, { label: 'Undo', icon: 'undo', onPick: () => void remind.run(true) })));
  const wrong = mark.error ?? remind.error; useEffect(() => { if (wrong) toast(wrong.message, true); }, [wrong]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Menu label={`Options for ${i.name}`} items={[
    { label: 'Open part', icon: 'inventory_2', onPick: () => nav(`/stock/${i.itemId}`) }, { label: 'Mark as ordered', icon: 'check', disabled: !canSave || qty === 0 || mark.busy, onPick: () => void mark.run([{ itemId: i.itemId, qty }]) },
    { label: 'Change supplier', icon: 'local_shipping', disabled: !canSave, onPick: () => open({ do: 'pick-supplier', item: i.itemId }) }, { label: "Don't reorder this part", icon: 'block', disabled: !canSave || remind.busy, onPick: () => void remind.run(false) },
  ]} />;
}
/** The name keeps the whole first line; the amount and ⋯ sit under it. */
function PhoneRow({ i }: { i: ReorderItem }) {
  const { under, step, menu } = useRow(i);
  return (
    <li className="flex flex-col gap-2 border-t border-line py-3 last:pb-0"><div className="flex items-center gap-3"><PartTile name={i.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{i.name}</span>{under ? <span className="block text-[13px] text-muted">{under}</span> : null}<span className={cx('block text-[13px]', i.state === 'out' ? 'text-danger' : 'text-warning')}>{lasts(i)}</span></span></div>
      <div className="flex items-center justify-between pl-[56px]">{step}{menu}</div></li>
  );
}
function TableRow({ i }: { i: ReorderItem }) {
  const { qty, under, step, menu } = useRow(i); const td = 'px-2 py-2.5';
  return (
    <tr className="border-b border-line last:border-0"><td className="py-2.5 pr-2"><Link to={`/stock/${i.itemId}`} className="flex min-h-11 items-center gap-3 hover:text-primary"><PartTile name={i.name} className="max-lg:!hidden" /><span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{under}</span></span></Link></td>
      <td className={cx(td, 'num text-right font-bold')}>{count(i.onHand)}</td><td className={td}>{i.state === 'out' ? <Badge look="out">Out</Badge> : i.daysLeft === null ? <Badge look="low">Low</Badge> : <Badge look="low">{days(i.daysLeft).replace(/^a/, 'A').replace(/^l/, 'L')}</Badge>}</td><td className={cx(td, 'num text-right text-muted')}>{count(i.sold)}</td>
      <td className={td}>{step}</td><td className={cx(td, 'num text-right font-medium')}>{i.cost === null ? '—' : money(Math.round(i.cost * 100) * qty / 100)}</td><td className="py-2.5 text-right">{menu}</td></tr>
  );
}

function Ordered({ shop }: { shop: string | null }) {
  const phone = usePhone(); const q = useOrdered(shop); const items = pages(q.data, (p) => p.items);
  if (!q.data) return q.isError ? <LoadFailed what="what you ordered" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />;
  if (!items.length) return <StateCard icon="local_shipping" title="Nothing on order" />;
  return <><ul className={cx('flex flex-col transition-opacity', phone ? 'gap-3' : 'card px-6 py-2', q.isPlaceholderData && 'opacity-50')}>{items.map((x) => <OrderedRow key={x.itemId} x={x} />)}</ul><LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} /></>;
}
function OrderedRow({ x }: { x: OrderedItem }) {
  const phone = usePhone(); const { open } = useActions(); const { canSave, path, openShops, shopName } = useBusiness(); const { shop } = useReorderFilters(); const toast = useToast(); const day = isoDay(x.at); const ago = daysIn({ from: day, to: isoDay() }) - 1; const late = ago >= 30;
  const drop = useSave<void>((_a, key) => api(path(`/reorder/ordered/${x.itemId}`), { method: 'DELETE', key }), () => toast('Back on the list'));
  useEffect(() => { if (drop.error) toast(drop.error.message, true); }, [drop.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <li className={cx('flex items-center gap-3', phone ? 'card flex-wrap p-4' : 'border-b border-line py-3 last:border-0')}><Link to={`/stock/${x.itemId}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 hover:text-primary max-md:basis-full"><PartTile name={x.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{x.name}</span>
      <span className="block text-[13px] text-muted">{[x.brand, openShops.length > 1 && !shop ? shopName(x.shopId) : null].filter(Boolean).join(' · ')}</span><span className={cx('block text-[13px]', late ? 'text-warning' : 'text-muted')}>{[`${count(x.qty)} ordered ${late ? `${count(ago)} days ago` : date(day)}`, x.supplier].filter(Boolean).join(' · ')}</span></span></Link>
      <Button icon="move_to_inbox" disabled={!canSave} aria-label={`Receive ${x.name}`} className="max-md:flex-1" onClick={() => open({ do: 'receive', item: x.itemId, qty: x.qty })}>Receive</Button>
      <Menu label={`Options for ${x.name}`} items={[{ label: 'Not coming', icon: 'block', disabled: !canSave || drop.busy, onPick: () => void drop.run() }]} /></li>
  );
}

export function Suppliers() {
  const q = useSuppliers(); const phone = usePhone(); const { canSave } = useBusiness(); const { open } = useActions(); const list = q.data?.suppliers ?? []; const add = () => open({ do: 'supplier' });
  const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5'; const last = (at: string | null | undefined, year?: boolean) => (at ? date(isoDay(at), year) : null);
  return (
    <Page title="Suppliers" back={{ to: '/reorder', label: 'Reorder' }} menu={phone ? <RoundButton look="primary" icon="add" label="Add supplier" disabled={!canSave} onClick={add} /> : null} actions={phone ? null : <Button look="primary" icon="add" disabled={!canSave} onClick={add}>Add supplier</Button>}>
      {!q.data ? q.isError ? <LoadFailed what="your suppliers" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />
        : !list.length ? <StateCard icon="local_shipping" title="No suppliers yet"><Button look="primary" icon="add" disabled={!canSave} onClick={add}>Add supplier</Button></StateCard>
          : phone ? <ul className="flex flex-col gap-3">{list.map((s) => <li key={s.id}><button type="button" onClick={() => open({ do: 'supplier', id: s.id })} className="card flex w-full items-center gap-3 p-4 text-left active:border-primary"><IconTile name="local_shipping" /><span className="min-w-0 flex-1"><span className="block font-heading font-semibold">{s.name}</span>{s.phone ? <span className="num block text-[14px] text-muted">{s.phone}</span> : null}<span className="block text-[13px] text-muted">{[`${count(s.parts ?? 0)} ${s.parts === 1 ? 'part' : 'parts'}`, s.lastDelivery ? `last delivery ${last(s.lastDelivery)}` : null].filter(Boolean).join(' · ')}</span></span><Icon name="chevron_right" className="text-muted" /></button></li>)}</ul>
            : <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Supplier</th><th className={th}>Phone</th><th className={cx(th, '!text-right')}>Parts</th><th className={th}>Last delivery</th><th className={th}>Note</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{list.map((s) => <tr key={s.id} onClick={() => open({ do: 'supplier', id: s.id })} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised"><td className={td}><button type="button" onClick={(e) => { e.stopPropagation(); open({ do: 'supplier', id: s.id }); }} className="flex min-h-11 items-center gap-3 text-left font-heading font-semibold"><IconTile name="local_shipping" />{s.name}</button></td><td className={cx(td, 'num whitespace-nowrap text-muted')}>{s.phone ?? '—'}</td><td className={cx(td, 'num text-right')}>{count(s.parts ?? 0)}</td><td className={cx(td, 'whitespace-nowrap text-muted')}>{last(s.lastDelivery, true) ?? '—'}</td><td className={cx(td, 'text-muted')}>{s.note ?? '—'}</td><td className={td}><Icon name="chevron_right" className="text-muted" /></td></tr>)}</tbody></table></div>}
    </Page>
  );
}
