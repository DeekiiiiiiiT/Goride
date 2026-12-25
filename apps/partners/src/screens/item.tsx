import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { carYears, conditionName, count, date, isoDay, money, partTypeName } from '../lib/format';
import { freeOf } from '../lib/holds';
import { useCanSell } from '../lib/offline';
import { pages, useFits, useItem, useMoves } from '../lib/queries';
import { letGoPhotos } from '../lib/photos';
import { useBusiness, useSave } from '../lib/session';
import type { Car, Item } from '../lib/types';
import { Page } from '../shell/frame';
import { PartAsk } from '../sheets/asks';
import { PartHolds } from '../sheets/holds';
import { Swaps } from '../sheets/swaps';
import { Badge, Button, Icon, IconTile, Notice, Ring, Row, Tip } from '../ui/kit';
import { Menu, useToast } from '../ui/overlay';
import { PartPhotos } from '../ui/photos';
import { isLow, subline } from '../ui/search';
import { LoadFailed, Loading, LoadMore } from '../ui/states';
import { Timeline } from '../ui/moves';

export function ItemPage() {
  const { id } = useParams(); const phone = usePhone(); const nav = useNavigate(); const toast = useToast(); const { open } = useActions();
  const { isManager, canSave, openShops, shopName, path, pickShop } = useBusiness(); const canSell = useCanSell();
  const item = useItem(id); const i = item.data; const moves = useMoves({ item: id, limit: 20 }, !!i);
  const restore = useSave<void>((_a, key) => api(path(`/stock/${id}/restore`), { method: 'POST', body: {}, key }), () => toast('Back in your stock list'));
  // Here and not in the photo box: turning the phone swaps the box, and what's waiting must still go.
  useEffect(() => () => { if (id) letGoPhotos(id); }, [id]);
  const back = { to: '/stock', label: 'Stock' };
  if (!i) return <Page title="Part" back={back} hideTitle>{item.isError ? <LoadFailed what="this part" error={item.error} retry={() => void item.refetch()} /> : <Loading rows={4} />}</Page>;
  const hold = { disabled: !canSave || freeOf(i) === 0, open: () => open({ do: 'hold', item: i.id }) };
  const menu = <Menu items={[
    phone && !i.archived && { label: 'Hold for a customer', icon: 'bookmark', disabled: hold.disabled, onPick: hold.open },
    !i.archived && { label: 'Print label', icon: 'label', onPick: () => { pickShop(i.shopId); nav(`/labels?item=${i.id}`); } },
    { label: 'Customer return', icon: 'undo', disabled: !canSave, onPick: () => open({ do: 'return', item: i.id }) },
    isManager && openShops.length > 1 && !i.archived && { label: 'Move to another shop', icon: 'swap_horiz', disabled: !canSave || freeOf(i) === 0, onPick: () => open({ do: 'transfer', item: i.id }) },
    isManager && !i.archived && { label: 'Correct the count', icon: 'edit', disabled: !canSave, onPick: () => open({ do: 'correct', item: i.id }) },
    isManager && !i.archived && { label: 'Edit item', icon: 'settings', disabled: !canSave, onPick: () => nav(`/stock/${i.id}/edit`) },
    isManager && { label: 'Price history', icon: 'history', onPick: () => open({ do: 'price-history', item: i.id }) },
    isManager && !i.archived && { label: 'Archive item', icon: 'delete', danger: true, disabled: !canSave, onPick: () => open({ do: 'archive', item: i.id }) },
  ]} />;
  const main = i.archived ? (isManager ? <Button look="primary" icon="refresh" busy={restore.busy} disabled={!canSave} onClick={() => void restore.run()}>Restore</Button> : null)
    : <><Button look="primary" icon="shopping_cart" disabled={!canSell || i.onHand === 0} onClick={() => open({ do: 'sell', item: i.id })}>Sell</Button><Button icon="move_to_inbox" disabled={!canSave} onClick={() => open({ do: 'receive', item: i.id })}>Receive</Button>{phone ? null : <Button icon="bookmark" disabled={hold.disabled} onClick={hold.open}>Hold</Button>}</>;
  const colour = i.onHand === 0 ? 'out' : isLow(i) ? 'low' : 'ok';
  const list = pages(moves.data, (p) => p.moves);
  return (
    <Page title={i.name} back={back} menu={phone && !i.archived ? menu : null} hideTitle bottom={phone && main ? main : null}>
      {restore.error ? <Notice look="out">{restore.error.message}</Notice> : null}
      <section className="card card-hero flex flex-col items-center gap-4 p-4 text-center md:flex-row md:flex-wrap md:gap-6 md:p-6 md:text-left min-[75rem]:flex-nowrap">
        <div className="flex shrink-0 items-start justify-center gap-7 md:items-center md:gap-6">{phone ? null : <PartPhotos key={i.id} i={i} />}<div className="flex shrink-0 flex-col items-center gap-2"><Ring value={i.onHand} under="in stock" size={phone ? 116 : 124} colour={colour} share={i.onHand === 0 ? 0 : i.lowStockAt ? Math.min(1, i.onHand / (i.lowStockAt * 4)) : 1} />{i.held ? <span className="text-[13px] font-medium text-primary">{count(i.held)} held</span> : null}{i.lowStockAt !== null ? <span className="text-[12px] text-muted">Low at {count(i.lowStockAt)}</span> : null}</div>{phone ? <div className="pt-3.5"><PartPhotos key={i.id} i={i} /></div> : null}</div>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-2.5 md:min-w-[220px] md:items-start">
          <div><h1 className="!text-[22px]">{i.name}</h1>{subline(i) ? <p className="text-[14px] text-muted">{subline(i)}</p> : null}</div>
          <div className="flex flex-wrap justify-center gap-2 md:justify-start">{i.archived ? <Badge>Archived</Badge> : null}<Badge look="cyan">{conditionName[i.condition]}</Badge>{i.partType ? <Badge>{partTypeName[i.partType]}</Badge> : null}<Badge icon="storefront">{shopName(i.shopId)}</Badge>{i.shelfSpot ? <Badge icon="location_on">{i.shelfSpot}</Badge> : null}</div>
          <p className="num text-[24px] font-bold">{money(i.price)}</p>
        </div>
        {phone ? null : <div className="flex flex-wrap items-center gap-3 md:basis-full min-[75rem]:shrink-0 min-[75rem]:basis-auto">{main}{i.archived ? null : menu}</div>}
      </section>
      {freeOf(i) === 0 ? <Swaps i={i} /> : null}
      {i.faulty > 0 ? <div className="badge-out flex items-center gap-3 rounded-card border px-4 py-3"><Icon name="error" /><span className="flex-1 font-semibold text-ink">{count(i.faulty)} faulty</span>{isManager ? <Button disabled={!canSave} onClick={() => open({ do: 'faulty', item: i.id })}>Sort out</Button> : null}</div> : null}
      <PartHolds i={i} />
      {freeOf(i) === 0 ? null : <Swaps i={i} />}
      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[3fr_2fr]">
        <Fits i={i} />
        <section className="card p-4 md:p-6"><h2 className="mb-2">Details</h2><dl>
          <Row label="SKU"><span className="num">{i.sku}</span></Row><Row label="Barcode"><span className="num">{i.barcode ?? '—'}</span></Row>
          <Row label="Low-stock level">{i.lowStockAt === null ? 'Not set' : count(i.lowStockAt)}</Row><Row label="Shelf spot">{i.shelfSpot ?? '—'}</Row>
          <Row label="Supplier">{i.supplier?.name ?? '—'}</Row>{i.ordered ? <Row label="On the way">{count(i.ordered.qty)} ordered {date(isoDay(i.ordered.at))}</Row> : null}
          {isManager ? <div className="flex min-h-11 items-center justify-between gap-4 py-2"><dt className="flex items-center gap-1 text-[14px] text-muted">Cost<Tip label="About cost">Only owners and managers see this.</Tip></dt><dd className="num text-[14px] font-medium">{money(i.cost)}</dd></div> : null}
        </dl></section>
      </div>
      <section className="card flex flex-col gap-3 p-4 md:p-6"><h2>Moves</h2>
        {moves.isPending ? <Loading rows={2} /> : moves.isError && !list.length ? <LoadFailed what="the moves" error={moves.error} retry={() => void moves.refetch()} /> : list.length ? <Timeline moves={list} menu /> : <p className="text-[14px] text-muted">No moves yet</p>}
        <LoadMore more={!!moves.hasNextPage} busy={moves.isFetchingNextPage} onMore={() => void moves.fetchNextPage()} />
      </section>
    </Page>
  );
}
const carNote = (c: Car) => [c.trim, c.drive, c.engine, c.fuel, c.frame].filter(Boolean).slice(0, 4).join(' · ');
function Fits({ i }: { i: Item }) {
  const fits = useFits(i); const { isManager, canSave } = useBusiness(); const { open } = useActions();
  const cars = fits.data?.cars ?? [];
  const groups = Object.entries(cars.reduce<Record<string, Car[]>>((g, c) => { (g[`${c.make} ${c.model}`] ??= []).push(c); return g; }, {}));
  return (
    <section className="card flex flex-col gap-3 p-4 md:p-6">
      <div className="flex items-center gap-3"><IconTile name="directions_car" /><h2 className="flex-1">Fits these cars</h2>{i.linked && isManager && !i.archived ? <Button disabled={!canSave} onClick={() => open({ do: 'link', item: i.id })} className="!px-4">Change</Button> : null}</div>
      {!i.linked ? <div className="flex flex-col items-start gap-3"><Badge look="link">Not linked to cars yet</Badge>{isManager && !i.archived ? <><Button icon="link" disabled={!canSave} onClick={() => open({ do: 'link', item: i.id })}>Link to a part</Button><PartAsk i={i} /></> : null}</div>
        : fits.isPending ? <Loading rows={2} /> : fits.isError ? <LoadFailed what="the cars" error={fits.error} retry={() => void fits.refetch()} />
          : <>{i.part ? <p className="text-[13px] text-muted">Linked to {i.part.manufacturer} {i.part.name} · <span className="num">{i.part.partNumber}</span></p> : null}
            {groups.length ? groups.map(([name, list]) => <div key={name} className="border-t border-line pt-3"><h3 className="mb-1">{name}</h3><ul>{list.map((c) => <li key={c.id} className="flex items-start justify-between gap-4 py-1.5 text-[14px]"><span className="text-muted">{carNote(c)}</span><span className="num shrink-0">{carYears(c)}</span></li>)}</ul></div>) : <p className="text-[14px] text-muted">No cars listed for this part yet.</p>}
            {fits.data?.more ? <p className="text-[13px] text-muted">And more cars.</p> : null}</>}

    </section>
  );
}
