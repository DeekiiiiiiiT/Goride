import { Link, useNavigate } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { useNow, useOnline, usePhone } from '../lib/device';
import { count, day, plural, time, when } from '../lib/format';
import { stillAsking } from '../lib/holdAsks';
import { useCanSell, useKept, useWaiting } from '../lib/offline';
import { api } from '../lib/api';
import { pages, type Notice, useHolds, useHome, useMoves, useReorder, useStock } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import { Page } from '../shell/frame';
import { Badge, Button, Icon, PartTile, Ring, type RingColour } from '../ui/kit';
import { Menu } from '../ui/overlay';
import { StockBadge, StockSearch } from '../ui/search';
import { LoadFailed, Loading, StateCard } from '../ui/states';
import { Timeline } from '../ui/moves';
import { isOnline } from '../lib/link';
import { FirstDay, GarageHome } from './garage';
import { GarageToday } from './jobs';

export function Home() {
  const { business, shop, isManager, canSave, openShops, sells, fixes } = useBusiness(); const phone = usePhone(); const nav = useNavigate(); const { open } = useActions(); const online = useOnline(); const canSell = useCanSell(); const waiting = useWaiting().length;
  const totals = useHome(shop?.id ?? null); const feed = useMoves({ shop: shop?.id, limit: 10 }, sells);
  // From the list that keeps itself current, so it comes and goes with each ask.
  const list = useHolds(sells); const now = useNow(); const asking = list.data ? stillAsking(list.data.asks, now).filter((a) => a.shopId === shop?.id).length : totals.data?.holds?.asking ?? 0;
  const t = totals.data; const moves = pages(feed.data, (p) => p.moves).slice(0, phone ? 6 : 8);
  const more = <Menu items={[
    { label: 'Customer return', icon: 'undo', disabled: !canSave, onPick: () => open({ do: 'return' }) },
    isManager && openShops.length > 1 && { label: 'Move to another shop', icon: 'swap_horiz', disabled: !canSave, onPick: () => open({ do: 'transfer' }) },
    isManager && { label: 'Load a stock list', icon: 'upload', disabled: !canSave, onPick: () => nav('/uploads/new') },
  ]} />;
  const title = shop?.name ?? business.name;
  if (!shop) return <Page title={title}><StateCard icon="storefront" title="No open shop"><Button look="primary" onClick={() => nav('/shops')}>Go to Shops</Button></StateCard></Page>;
  if (!online && canSell) return <OfflineHome title={title} />;
  if (totals.isError && !t) return <Page title={title}><LoadFailed what={sells ? 'your stock' : 'your shop'} error={totals.error} retry={() => void totals.refetch()} /></Page>;
  if (!t) return <Page title={title} hideTitle={phone}><Loading rings rows={4} /></Page>;
  const c = t.jobs; const anyJobs = !!c && !!((c.new ?? 0) + (c.coming ?? 0) + (c.here ?? 0) + (c.ready ?? 0));
  if (!sells) return <Page title={title} hideTitle={phone}>{t.notice ? <FromRoam key={t.notice.id} n={t.notice} /> : null}<GarageHome steps={t.garage ?? null} jobs={anyJobs} /></Page>;
  // They fix cars too: what's left before the first order sits above the stock.
  const setUp = t.garage?.some((s) => s.state !== 'done'); const firstDay = <>{fixes && (anyJobs || !setUp) ? <GarageToday /> : null}{setUp ? <FirstDay steps={t.garage!} /> : null}</>;
  if (t.items === 0) return (
    <Page title={title} hideTitle={phone}>
      {t.notice ? <FromRoam key={t.notice.id} n={t.notice} /> : null}{firstDay}
      <StateCard icon="inventory_2" title="No stock yet" text={isManager ? 'Add your parts one by one or load a stock list.' : 'An owner or manager can add parts.'}>
        {isManager ? <><Button look="primary" icon="upload_file" disabled={!canSave} onClick={() => nav('/uploads/new')}>Load a stock list</Button><Button icon="add" disabled={!canSave} onClick={() => nav('/stock/new')}>Add item</Button></> : null}
      </StateCard>
    </Page>
  );
  const gauge = (label: string, value: number, colour: RingColour, share: number, to: string) => (
    <Link to={to} className="card flex min-h-[120px] flex-col items-center justify-center gap-2.5 p-4 text-center hover:border-primary md:gap-3 md:p-6"><Ring value={value} colour={colour} share={share} size={phone ? 68 : 76} /><span className="text-[13px] text-muted">{label}</span></Link>
  );
  return (
    <Page title={title} hideTitle={phone} note={phone ? null : day(new Date())}>
      {phone ? <StockSearch /> : null}{firstDay}
      <section aria-label="Stock at a glance" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {gauge('Items', t.items, 'ok', (t.items - t.out) / t.items, '/stock')}{gauge('Low stock', t.low, 'low', t.low / t.items, '/stock?show=low')}
        {gauge('Out of stock', t.out, 'out', t.out / t.items, '/stock?show=out')}{gauge('Not linked to cars', t.notLinked, 'link', t.notLinked / t.items, '/stock?show=notLinked')}
      </section>
      {totals.dataUpdatedAt && !isOnline() ? <p className="text-[13px] text-muted">Last updated {time(new Date(totals.dataUpdatedAt))}</p> : null}
      {t.notice ? <FromRoam key={t.notice.id} n={t.notice} /> : null}
      {t.late || waiting ? <OfflineRow late={t.late ?? 0} waiting={waiting} /> : null}
      {asking ? <Link to="/holds" className="card flex min-h-14 items-center gap-3 !border-warning/60 px-4 py-2 hover:!border-warning"><Icon name="hourglass_top" className="text-warning" /><span className="flex-1 text-[14px] font-medium text-warning">{count(asking)} asking to hold</span><Icon name="chevron_right" className="text-warning" /></Link> : null}
      {t.count ? <Link to="/counts" className="card flex min-h-14 items-center gap-3 px-4 py-2 hover:border-primary"><Icon name="fact_check" className="text-primary" /><span className="flex-1 text-[14px]"><span className="font-medium">Shelf count</span> · {count(t.count.counted)} of {plural(t.count.parts, 'part')}</span><Icon name="chevron_right" className="text-muted" /></Link> : null}
      {t.holds && t.holds.held + t.holds.ranOut > 0 ? <Link to="/holds" className="card flex min-h-14 items-center gap-3 px-4 py-2 hover:border-primary"><Icon name="bookmark" className="text-primary" /><span className="flex-1 text-[14px]"><span className="font-medium">Held for customers</span> · {count(t.holds.held)}</span>{t.holds.missing ? <Badge look="out">{count(t.holds.missing)} missing</Badge> : t.holds.ranOut ? <Badge>{count(t.holds.ranOut)} ran out</Badge> : null}<Icon name="chevron_right" className="text-muted" /></Link> : null}
      {isManager && t.added ? <Link to="/asked" className="card flex min-h-14 items-center gap-3 px-4 py-2 hover:border-primary"><Icon name="link" className="text-success" /><span className="flex-1 text-[14px]"><span className="font-medium">Roam added {plural(t.added, 'part')}</span> you asked for</span><Badge look="ok">Link</Badge><Icon name="chevron_right" className="text-muted" /></Link> : null}
      {phone && isManager ? <TimeToReorder shopId={shop.id} /> : null}
      {t.faulty > 0 ? <Link to="/stock?show=faulty" className="card flex min-h-14 items-center gap-3 px-4 py-2 hover:border-primary"><Icon name="error" className="text-danger" /><span className="flex-1 text-[14px]">Faulty parts to sort out</span><Badge look="out">{count(t.faulty)}</Badge><Icon name="chevron_right" className="text-muted" /></Link> : null}
      {phone
        ? <section aria-label="Actions" className="flex items-start justify-around py-1 text-[12px] text-muted">
            <button type="button" disabled={!canSave} onClick={() => open({ do: 'receive' })} className="flex min-w-16 flex-col items-center gap-1.5 disabled:opacity-45"><span className="grid h-12 w-12 place-items-center rounded-full border border-control bg-raised text-primary"><Icon name="move_to_inbox" size={22} /></span>Receive</button>
            {isManager ? <button type="button" disabled={!canSave} onClick={() => nav('/stock/new')} className="flex min-w-16 flex-col items-center gap-1.5 disabled:opacity-45"><span className="grid h-12 w-12 place-items-center rounded-full border border-control bg-raised text-primary"><Icon name="add" size={22} /></span>Add item</button> : null}
            <span className="flex min-w-16 flex-col items-center gap-1.5">{more}<span aria-hidden="true">More</span></span>
          </section>
        : <section aria-label="Actions" className="flex flex-wrap items-center gap-3">
            <Button look="primary" icon="shopping_cart" disabled={!canSell} onClick={() => open({ do: 'sell' })}>Sell</Button><Button icon="move_to_inbox" disabled={!canSave} onClick={() => open({ do: 'receive' })}>Receive</Button>
            {isManager ? <Button icon="add" disabled={!canSave} onClick={() => nav('/stock/new')}>Add item</Button> : null}{more}
          </section>}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {phone ? null : isManager ? <ToReorder shopId={shop.id} /> : <Restock shopId={shop.id} none={t.low + t.out === 0} />}
        <section className="card flex flex-col gap-3 p-4 md:p-6 lg:col-span-5">
          <h2>Live feed</h2>
          {feed.isError && !moves.length ? <LoadFailed what="the feed" error={feed.error} retry={() => void feed.refetch()} /> : feed.isPending ? <Loading rows={3} /> : moves.length ? <Timeline moves={moves} withItem /> : <p className="py-4 text-[14px] text-muted">No moves yet</p>}
          <Button className="w-full md:w-fit" onClick={() => nav('/moves')}>All moves</Button>
        </section>
      </div>
    </Page>
  );
}
/** A message from Roam: it stays until they open or close it. */
function FromRoam({ n }: { n: Notice }) {
  const nav = useNavigate(); const online = useOnline(); const seen = useSave<boolean>((_open, key) => api(`/notices/${n.id}/seen`, { method: 'POST', key, body: {} }), (_r, open) => { if (open && n.link) nav(n.link); });
  return (
    <section aria-label="From Roam" data-testid="notice" className="card flex flex-wrap items-center gap-3 p-4">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon name="campaign" /></span>
      <span className="min-w-0 flex-1 basis-48"><span className="block break-words font-bold">{n.title}</span><span className="block break-words text-[14px]">{n.body}</span>{seen.error ? <span role="alert" className="block text-[14px] text-danger">{seen.error.message}</span> : null}</span>
      <span className="ml-auto flex gap-2">{n.link ? <Button look="primary" disabled={!online || seen.busy} onClick={() => void seen.run(true)}>Open</Button> : null}<Button aria-label={`Close ${n.title}`} disabled={!online || seen.busy} onClick={() => void seen.run(false)}>Close</Button></span>
    </section>
  );
}
const OfflineRow = ({ late = 0, waiting }: { late?: number; waiting: number }) => <Link to="/offline-sales" className="card flex min-h-14 items-center gap-3 px-4 py-2 hover:border-primary"><Icon name="cloud_upload" className="text-primary" /><span className="flex-1 text-[14px]"><span className="font-medium">Offline sales</span>{waiting ? <span className="text-muted"> · {count(waiting)} to send</span> : null}</span>{late ? <Badge look="out">{count(late)} {late === 1 ? 'needs' : 'need'} attention</Badge> : null}<Icon name="chevron_right" className="text-muted" /></Link>;
/** No connection: selling is the one job left (plan §16.20, Q1). */
function OfflineHome({ title }: { title: string }) {
  const { open } = useActions(); const phone = usePhone(); const waiting = useWaiting().length; const { list } = useKept();
  return (
    <Page title={title} hideTitle={phone}>
      <div className="flex min-h-[calc(100dvh-300px)] flex-col gap-4 md:min-h-0 md:gap-6">
        {phone ? <StockSearch /> : null}
        <section aria-label="Keep selling" className="card card-hero my-auto flex flex-col items-center gap-3 p-5 text-center md:mx-auto md:my-6 md:w-full md:max-w-[520px] md:p-8">
          <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-primary bg-primary/10 text-primary shadow-[var(--app-shadow-glow)]"><Icon name="shopping_cart" size={30} /></span>
          <h2 className="!text-[24px]">Keep selling</h2><p className="text-[14px] text-muted">Sales are saved on this {phone ? 'phone' : 'device'}.</p>
          <Button look="primary" icon="shopping_cart" className="mt-1 w-full" onClick={() => open({ do: 'sell' })}>Sell</Button>
        </section>
        {waiting ? <OfflineRow waiting={waiting} /> : null}
        {list ? <p className="text-center text-[13px] text-muted">Parts list from {when(new Date(list.got).toISOString())}</p> : null}
      </div>
    </Page>
  );
}
const toReorder = (shop: string, many: boolean) => `/reorder${many ? `?shop=${shop}` : ''}`;
function TimeToReorder({ shopId }: { shopId: string }) {
  const n = useReorder(30, shopId).data?.total ?? 0; const { openShops } = useBusiness();
  return n ? <Link to={toReorder(shopId, openShops.length > 1)} className="card flex min-h-14 items-center gap-3 px-4 py-2 hover:border-primary"><Icon name="shopping_cart_checkout" className="text-primary" /><span className="flex-1 text-[14px]"><span className="font-medium">Time to reorder</span> · {plural(n, 'part')}</span><Icon name="chevron_right" className="text-muted" /></Link> : null;
}
/** The same list as Reorder, so the two never disagree. */
function ToReorder({ shopId }: { shopId: string }) {
  const { open } = useActions(); const { canSave, openShops } = useBusiness(); const nav = useNavigate(); const q = useReorder(30, shopId); const items = q.data?.items.slice(0, 7) ?? [];
  return (
    <section className="card flex flex-col gap-3 p-6 lg:col-span-7">
      <h2>Needs restocking</h2>
      {q.data ? items.length ? <ul>{items.map((i) => (
        <li key={i.itemId} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
          <Link to={`/stock/${i.itemId}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 hover:text-primary"><PartTile name={i.name} /><span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{i.brand}</span></span></Link>
          {i.state === 'out' ? <Badge look="out">Out</Badge> : <Badge look="low">{i.state === 'low' ? 'Low' : 'Running out'}</Badge>}<span className="num w-8 text-right font-bold">{count(i.onHand)}</span>
          <Button className="!px-4" disabled={!canSave} aria-label={`Receive ${i.name}`} onClick={() => open({ do: 'receive', item: i.itemId })}>Receive</Button>
        </li>))}</ul> : <p className="py-4 text-[14px] text-muted">Nothing to reorder</p>
        : q.isError ? <LoadFailed what="this list" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}
      {items.length ? <Button className="w-fit" onClick={() => nav(toReorder(shopId, openShops.length > 1))}>See all</Button> : null}
    </section>
  );
}
function Restock({ shopId, none }: { shopId: string; none: boolean }) {
  const { open } = useActions(); const { canSave } = useBusiness(); const nav = useNavigate();
  const out = useStock({ shop: shopId, out: true, limit: 6 }, !none); const low = useStock({ shop: shopId, low: true, limit: 6 }, !none);
  const items = [...pages(out.data, (p) => p.items).slice(0, 3), ...pages(low.data, (p) => p.items).slice(0, 4)];
  return (
    <section className="card flex flex-col gap-3 p-6 lg:col-span-7">
      <h2>Needs restocking</h2>
      {none ? <p className="py-4 text-[14px] text-muted">Nothing is low</p> : out.isPending || low.isPending ? <Loading rows={3} /> : (
        <ul>{items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
            <Link to={`/stock/${i.id}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 hover:text-primary"><PartTile name={i.name} photo={i.photo} /><span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{i.brand}</span></span></Link>
            <StockBadge item={i} /><span className="num w-8 text-right font-bold">{count(i.onHand)}</span>
            <Button className="!px-4" disabled={!canSave} aria-label={`Receive ${i.name}`} onClick={() => open({ do: 'receive', item: i.id })}>Receive</Button>
          </li>))}</ul>
      )}
      {none ? null : <Button className="w-fit" onClick={() => nav('/stock?sort=count')}>See all</Button>}
    </section>
  );
}
