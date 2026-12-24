import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { conditionName, count, money } from '../lib/format';
import { freeOf } from '../lib/holds';
import { useCanSell } from '../lib/offline';
import { useItem, useSwaps } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Item } from '../lib/types';
import { Badge, Button, cx, Icon, IconTile, PartTile } from '../ui/kit';
import { Sheet } from '../ui/overlay';
import { subline } from '../ui/search';
import { Loading, StateCard } from '../ui/states';

// Stitch: "Part page: this one fits too" (phone 76, desktop 68). docs/plans/plug-partners-auto-parts.md §16.26.
/** What this shop has that goes in this part's place. `end`: the arrow on the part's page, Add while selling. */
function SwapRow({ i, from, end }: { i: Item; /** The shop being looked at: another one is named. */ from: string; end: ReactNode }) {
  const { shopName } = useBusiness(); const free = freeOf(i); const name = subline(i) || i.name;
  const shop = i.shopId !== from ? <Badge icon="storefront">{shopName(i.shopId)}</Badge> : null;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
      <PartTile name={i.name} photo={i.photo} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="break-words text-[15px] font-semibold">{name}</span>
        {name !== i.name ? <span className="break-words text-[13px] text-muted">{i.name}</span> : null}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted"><span className="min-w-0 break-words">{[conditionName[i.condition], !shop && i.shelfSpot].filter(Boolean).join(' · ')}</span>{shop}</span>
        <span className="num font-bold">{money(i.price)}</span>
      </span>
      {free ? <span className="shrink-0 text-right"><span className={cx('num text-[22px] font-bold', i.lowStockAt !== null && free <= i.lowStockAt ? 'text-warning' : 'text-success')}>{count(free)}</span><span className="block text-[12px] text-muted">free</span></span> : <Badge look="out">{i.onHand ? 'All held' : 'Out'}</Badge>}
      {end}
    </span>
  );
}
/** On a part's page. Nothing to show means no box at all. */
export function Swaps({ i }: { i: Item }) {
  const q = useSwaps(i.linked && !i.archived ? i.id : undefined); const list = q.data?.swaps ?? [];
  if (q.isError && !q.data) return <div className="card flex items-center gap-3 px-4 py-2 text-[14px] text-muted"><span className="flex-1">Couldn't load what fits too</span><Button icon="refresh" onClick={() => void q.refetch()}>Try again</Button></div>;
  if (!list.length) return null;
  return (
    <section className="card p-4 md:p-6" data-testid="swaps">
      <div className="mb-2 flex items-center gap-3"><IconTile name="swap_horiz" /><h2>This one fits too</h2></div>
      <ul>{list.map((s) => <li key={s.id} className="border-t border-line first:border-0"><Link to={`/stock/${s.id}`} className="-mx-2 flex items-center rounded-xl px-2 py-3 hover:bg-raised"><SwapRow i={s} from={i.shopId} end={<Icon name="chevron_right" className="text-muted" />} /></Link></li>)}</ul>
    </section>
  );
}
/** While selling a part that's out: the ones to sell in its place. Only the shop being sold from can sell. */
export function SwapsSheet({ item, shop, back, onClose }: { item: string; shop: string | null; /** Opened from Sell: that sale comes back, found by a part already in it (its shop may not be the one in the top bar). */ back?: { item?: string }; onClose: () => void }) {
  const { open } = useActions(); const canSell = useCanSell(); const about = useItem(item); const q = useSwaps(item); const from = shop ?? about.data?.shopId ?? '';
  const leave = back ? () => open({ do: 'sell', ...back }) : onClose; const list = q.data?.swaps ?? [];
  return (
    <Sheet title="This one fits too" icon="swap_horiz" onClose={leave} footer={<Button onClick={leave}>{back ? 'Back to the sale' : 'Close'}</Button>}>
      {about.data ? <p className="text-[14px] text-muted">In place of {[about.data.name, subline(about.data)].filter(Boolean).join(' · ')}</p> : null}
      {q.isPending || !from ? q.isError || about.isError ? <Failed retry={() => { void q.refetch(); void about.refetch(); }} /> : <Loading rows={3} /> : q.isError && !q.data ? <Failed retry={() => void q.refetch()} />
        : list.length ? <ul className="flex flex-col">{list.map((s) => <li key={s.id} className="border-t border-line py-3 first:border-0"><SwapRow i={s} from={from} end={s.shopId === from && freeOf(s) > 0 ? <Button look="primary" className="!px-4" disabled={!canSell} aria-label={`Add ${subline(s) || s.name}`} onClick={() => open({ do: 'sell', item: s.id })}>Add</Button> : null} /></li>)}</ul>
          : <p className="py-4 text-center text-[14px] text-muted">Nothing else fits right now</p>}
    </Sheet>
  );
}
const Failed = ({ retry }: { retry: () => void }) => <StateCard icon="cloud_off" tone="danger" title="Couldn't load"><Button icon="refresh" onClick={retry}>Try again</Button></StateCard>;
