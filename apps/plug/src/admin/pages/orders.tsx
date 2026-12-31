import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { cash, count, dayWord, moment } from '../lib/format';
import { AREA, carName, eventWords, kindThing, NOT_DONE, number, PAID, SIZE, STATE, stopsOf, type OneOrder as One, type OrderRow, type OrdersHome, type RoamOrder } from '../lib/orders';
import { pages, useOrder, useOrderList, useOrders } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { Button, cx, Icon, Pills, Problem, Tag, Thing } from '../ui/kit';
import { Bar, Board } from '../ui/board';
import { Sheet, useToast } from '../ui/overlay';
import { OrderPhotos } from '../ui/orderPhotos';
import { SearchBox } from '../ui/searchBox';
import { ListState, LoadFailed, Loading, NoMatch, ShowMore, State } from '../ui/states';
import { DaysPick, daysOf } from './wanted';

type OffShop = OrdersHome['off'][number];
const SHOW = [{ value: 'all', label: 'All' }, { value: 'waiting', label: 'Waiting' }, { value: 'at_shop', label: 'At the shop' }, { value: 'done', label: 'Done' }, { value: 'ended', label: 'Ended' }] as const;
export const StateTag = ({ state }: { state: OrderRow['state'] }) => { const [look, icon, words] = STATE[state]; return <Tag look={look} icon={icon}>{words}</Tag>; };

/** How ordering a mechanic goes. Numbers by shop, and orders without who sent them. */
export function Orders() {
  const { canAct } = useMe(); const [p, put] = useFilters(); const phone = usePhone(); const days = daysOf(p); const q = useOrders(days); const d = q.data; const { sheet, open, close } = useSheet(); const [shop, setShop] = useState<OffShop | null>(null); const pick = <DaysPick value={days} onPick={(v) => put({ days: v })} />; const most = d?.shops[0]?.missed ?? 1;
  return (
    <Page title="Orders" back={phone ? '/more' : undefined} actions={pick}>{phone ? pick : null}
      {q.isPending ? <Loading rows={5} /> : !d ? <LoadFailed what="the orders" error={q.error} retry={() => void q.refetch()} /> : <>
        <Board numbers label={`${days} days`} stations={[{ key: 'sent', icon: 'build', label: 'Sent', value: count(d.sent) }, { key: 'yes', icon: 'check', label: 'Yes', value: count(d.yes) }, { key: 'no', icon: 'close', label: 'No', value: count(d.no) }, { key: 'missed', icon: 'schedule', label: 'No answer', value: count(d.missed) }, { key: 'done', icon: 'flag', label: 'Done', value: count(d.done) }]} />
        {d.off.map((s) => <div key={s.id} data-testid="off" className="card flex flex-wrap items-center gap-3 !border-2 !border-signal p-4 md:gap-4"><Thing name="shop" /><span className="min-w-0 flex-1"><Link to={`/businesses/${s.businessId}/services`} className="flex min-h-12 items-center font-semibold leading-snug hover:text-primary md:min-h-11">{s.shop}, {s.parish}</Link><span className="block text-[14px] text-muted">{s.byRoam ? 'Roam turned orders off' : 'Missed 3 in a row. Orders are off'} since {dayWord(s.offAt).replace(/^[TY]/, (c) => c.toLowerCase())}.</span></span>{canAct ? <Button onClick={() => { setShop(s); open('turn-on'); }} aria-label={`Turn on, ${s.shop}`}>Turn on</Button> : null}</div>)}
        <div className="grid items-start gap-4 md:gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <OrderList />
          {d.shops.length ? <section aria-label="Misses the most" className="card p-5 md:p-6"><h2>Misses the most</h2><ul>{d.shops.map((s) => <li key={s.id} data-testid="misses"><Link to={`/businesses/${s.businessId}/services`} className="block py-3 hover:text-primary"><span className="flex items-center gap-3"><Thing name="shop" size={36} /><span className="min-w-0 flex-1 break-words font-semibold leading-snug">{s.shop}</span><span className="num text-[20px] font-extrabold">{count(s.missed)}<span className="sr-only"> of {count(s.sent)} missed</span></span></span><Bar className="mt-2" part={s.missed / most} /></Link></li>)}</ul></section> : null}
        </div></>}
      {sheet === 'turn-on' && shop && canAct ? <TurnOn shop={shop} onClose={close} /> : null}
    </Page>
  );
}
function OrderList() {
  const [p, put] = useFilters(); const phone = usePhone(); const nav = useNavigate(); const show = SHOW.find((s) => s.value === p.get('show'))?.value ?? 'all'; const typed = p.get('order') ?? ''; const code = typed.replace(/\D/g, ''); const half = typed && code.length !== 6;
  const q = useOrderList({ show: code.length === 6 ? 'all' : show, code: code.length === 6 ? code : undefined }); const rows = pages(q.data, (x) => x.orders); const clear = () => put({ order: null, show: null });
  const bill = (o: OrderRow) => (o.bill === null ? <><span aria-hidden="true">–</span><span className="sr-only">No bill</span></> : cash(o.bill, o.money));
  return (
    <section aria-label="Orders" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3"><SearchBox className="w-full md:w-[220px]" label="Order number" value={typed} onValue={(v) => put({ order: v || null })} />{code.length === 6 ? null : <Pills label="Which" value={show} options={[...SHOW]} onChange={(v) => put({ show: v === 'all' ? null : v })} />}</div>
      {half ? <p className="text-[14px] text-muted" role="status">Type all 6 numbers</p> : null}
      <ListState q={q} what="the orders" rows={rows.length} empty={typed ? <NoMatch onClear={clear} /> : <State thing="order" title={show === 'all' ? 'No orders yet' : 'None now'} />}>
        {phone ? <ul className="card px-4 py-1">{rows.map((o) => <li key={o.id} data-testid="order" data-state={o.state} className="border-t border-line first:border-0"><Link to={`/orders/${o.id}`} className="flex items-center gap-3 py-4"><Thing name={kindThing(o.kind)} /><span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-3"><span className="num text-[17px] font-extrabold">{number(o.code)}</span>{o.bill === null ? null : <span className="num font-bold">{cash(o.bill, o.money)}</span>}</span><span className="block break-words text-[14px]">{o.shop}</span><span className="block text-[14px] text-muted">{carName(o.car)}</span><span className="mt-1.5 block"><StateTag state={o.state} /></span></span><Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul>
          : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Order</th><th>Shop</th><th>Car</th><th className="!text-right">Bill</th><th>State</th></tr></thead><tbody>{rows.map((o) => <tr key={o.id} data-testid="order" data-state={o.state} data-go onClick={() => nav(`/orders/${o.id}`)} className="cursor-pointer"><td><Link to={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()} className="num flex min-h-11 items-center gap-3 whitespace-nowrap text-[17px] font-extrabold"><Thing name={kindThing(o.kind)} />{number(o.code)}</Link></td><td>{o.shop}</td><td>{carName(o.car)}</td><td className="num whitespace-nowrap text-right font-bold">{bill(o)}</td><td className="whitespace-nowrap"><StateTag state={o.state} /></td></tr>)}</tbody></table></div>}
        <ShowMore q={q} />
      </ListState>
    </section>
  );
}
function TurnOn({ shop, onClose }: { shop: OffShop; onClose: () => void }) {
  const toast = useToast(); const online = useOnline(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/orders/shops/${shop.id}/turn-on`, { method: 'POST', key, body: {} }), () => { onClose(); toast('Orders are on'); });
  return <Sheet title="Turn orders on?" thing="order" onClose={onClose} onSubmit={() => { if (online) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy} disabled={!online}>Turn on</Button></>}><p><span className="font-semibold">{shop.business}, {shop.shop}</span> {shop.byRoam ? 'was turned off by Roam.' : 'missed 3 in a row, so orders turned themselves off.'}</p><p>Customers can order from it again.</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}

/** The bill, or what's agreed so far. */
function Bill({ o }: { o: RoamOrder }) {
  const line = (key: string, name: string, price: string, tag?: string | null, good?: boolean) => <li key={key} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1.5"><span className="min-w-0 flex-1 break-words">{name}{tag ? <span className="ml-2 inline-block align-middle"><Tag look={good ? 'ok' : 'plain'}>{tag}</Tag></span> : null}</span><span className="num font-bold">{price}</span></li>; const jobs = o.jobs.filter((j) => !j.replaced);
  return (
    <section aria-label={o.bill === null ? 'Agreed so far' : 'The bill'} className="ticket notched"><header className="ticket-strip flex items-center gap-3 px-5 py-4 md:px-6"><Thing name="bill" /><h2 className="text-white">{o.bill === null ? 'Agreed so far' : 'The bill'}</h2></header>
      <div className="px-5 py-4 md:px-6"><ul>
        {jobs.map((j) => line(j.id, j.words, cash(j.done === 'no' ? 0 : j.billed ?? j.price, o.money), j.done === 'no' ? `Not done: ${NOT_DONE[j.why ?? ''] ?? 'something else'}` : null))}
        {o.wants.map((w) => line(w.kind, w.name, '–', 'After a look'))}
        {o.fee !== null ? line('fee', 'Checking fee', cash(o.feeTaken === false ? 0 : o.fee, o.money), o.feeTaken === false ? 'Off' : null, true) : null}
      </ul><p className="mt-3 flex flex-wrap items-baseline justify-between gap-3 border-t-2 border-dashed border-line pt-4"><span className="font-semibold">{o.bill === null ? 'Total' : PAID[o.paid ?? ''] ?? 'To pay'}</span><span className="num text-[32px] font-extrabold leading-none">{cash(o.bill ?? o.agreed, o.money)}</span></p></div></section>
  );
}
export function OneOrder() {
  const { id } = useParams(); const phone = usePhone(); const nav = useNavigate(); const q = useOrder(id!); const d = q.data; const { sheet, open, close } = useSheet();
  if (!d) return <Page title="Order" back="/orders">{q.isError ? <LoadFailed what="this order" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />}</Page>;
  const at = (v: string) => moment(v, d.timeZone); const past = <Button icon="history" onClick={() => open('past')}>What happened</Button>; const complaint = d.complaintId ? <Button look="primary" onClick={() => nav(`/complaints/${d.complaintId}`)}>See the complaint</Button> : null;
  return (
    <Page title={`Order ${number(d.code)}`} back="/orders" tag={<StateTag state={d.state} />} foot={complaint} actions={past}>
      <Board label="How far it got" stations={stopsOf(d).map((s) => ({ key: s.key, icon: s.icon, label: s.label, light: s.light, value: s.at ? at(s.at) : '' }))} />
      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2"><What d={d} again={() => void q.refetch()} /><Bill o={d} /></div>
      {phone ? past : null}
      {sheet === 'past' ? <Sheet title="What happened" icon="history" onClose={close}><ol className="flex flex-col">{d.events.map((e, n) => <li key={n} data-testid="event" className="border-t border-line py-3 first:border-0"><span className="block font-semibold">{eventWords(e, at)}</span><span className="text-[14px] text-muted">{at(e.at)}</span></li>)}</ol></Sheet> : null}
    </Page>
  );
}
function What({ d, again }: { d: One; again: () => void }) {
  const row = 'flex min-h-[76px] items-center gap-3 border-t border-line py-3 first:border-0'; const line = (thing: Parameters<typeof Thing>[0]['name'], title: string, sub: string | null) => <><Thing name={thing} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{title}</span>{sub ? <span className="block break-words text-[14px] text-muted">{sub}</span> : null}</span></>;
  const photos = [...(d.photos ?? []), ...(d.lists ?? []).flatMap((l) => l.jobs.flatMap((j) => j.photos ?? []))];
  return (
    <section aria-label="The order" className="card overflow-hidden"><div className="px-5 py-2 md:px-6">
      {d.shop.businessId ? <Link to={`/businesses/${d.shop.businessId}`} className={cx(row, 'hover:text-primary')}>{line('business', d.shop.name, d.shop.area)}<Icon name="chevron_right" className="text-muted" /></Link> : <div className={row}>{line('business', d.shop.name, d.shop.area)}</div>}
      {d.customer ? <div className={row}>{line('people', d.customer.name ?? 'Customer', [d.customer.phone, d.customer.plate].filter(Boolean).join(' · '))}</div> : null}
      <div className={row}>{line('car', carName(d.car), SIZE[d.car.size])}</div>
      <div className={row}>{line('hold', moment(d.comeAt, d.timeZone), 'Booked for')}</div>
      {d.problem ? <div className={row}>{line('warning', AREA[d.problem.area] ?? 'Something else', d.problem.words || 'Look first')}</div> : null}
      {photos.length ? <div className="border-t border-line py-4"><OrderPhotos photos={photos} again={again} /></div> : null}
    </div>{d.customer ? null : <p className="flex items-center gap-3 bg-raised px-5 py-4 text-[14px] md:px-6"><Icon name="lock" className="text-muted" />{d.erased && d.complaintId ? 'Name, phone and photos were deleted 30 days after' : 'Name, phone and photos show only with a complaint'}</p>}</section>
  );
}
