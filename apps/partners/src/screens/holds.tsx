import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { useNow, usePhone } from '../lib/device';
import { niceNumber, stillAsking } from '../lib/holdAsks';
import { count, money, plural } from '../lib/format';
import { endsToday, findHolds, groupHolds, isMissing, untilText, type HoldGroup } from '../lib/holds';
import { useHolds } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Hold } from '../lib/types';
import { Page } from '../shell/frame';
import { Badge, Button, Chips, cx, Icon, PartTile, RoundButton } from '../ui/kit';
import { Menu } from '../ui/overlay';
import { LoadFailed, Loading, NoMatch, StateCard } from '../ui/states';
import { AskCard } from '../sheets/holdAsks';
import { holdMenu } from '../sheets/holds';

/** Every part kept aside for a customer (plan §16.14, H2). */
export function Holds() {
  const phone = usePhone(); const { open } = useActions(); const { canSave, openShops, shop, shopName } = useBusiness(); const [p, setP] = useSearchParams(); const [words, setWords] = useState('');
  const many = openShops.length > 1; const all = many && p.get('shop') === 'all'; const q = useHolds(true, true); const here = (q.data?.holds ?? []).filter((h) => all || h.shopId === shop?.id);
  const search = here.length > 5; const shown = search ? findHolds(here, words) : here; const groups = groupHolds(shown); const where = (h: Hold) => (all ? shopName(h.shopId) : null);
  const now = useNow(); const asks = stillAsking(q.data?.asks, now).filter((a) => all || a.shopId === shop?.id);
  const add = () => open({ do: 'hold' });
  return (
    <Page title="Holds" note={q.data && (here.length || !asks.length) ? plural(here.length, 'hold') : null} back={{ to: '/stock', label: 'Stock' }} actions={phone ? null : <Button look="primary" icon="add" disabled={!canSave} onClick={add}>Hold a part</Button>} menu={phone ? <RoundButton look="primary" icon="add" label="Hold a part" disabled={!canSave} onClick={add} /> : null}>
      {q.data && (search || many) ? <div className="flex flex-col gap-3 md:flex-row md:items-center">
        {search ? <div role="search" className="relative min-w-0 md:w-[380px]"><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Search holds" placeholder="Customer or part" autoComplete="off" value={words} onChange={(e) => setWords(e.target.value)} className="field !pl-11 !pr-13 [&::-webkit-search-cancel-button]:hidden" />
          {words ? <button type="button" aria-label="Clear search" onClick={() => setWords('')} className="absolute right-0 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center text-muted"><Icon name="close" /></button> : null}</div> : null}
        {many ? <Chips label="Shop" value={all ? 'all' : 'this'} onChange={(v) => setP(v === 'all' ? { shop: 'all' } : {}, { replace: true })} options={[{ value: 'this', label: shop?.name ?? 'This shop' }, { value: 'all', label: 'All shops' }]} /> : null}</div> : null}
      {!q.data ? q.isError ? <LoadFailed what="the holds" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={5} />
        : <>{asks.length ? <section aria-label="Asking" className="flex flex-col gap-3"><h2 className="flex items-center gap-2 !text-[17px] text-warning"><Icon name="hourglass_top" size={22} />Asking<Badge look="low">{count(asks.length)}</Badge></h2><ul className="grid items-start gap-3 md:grid-cols-2 md:gap-4">{asks.map((a) => <AskCard key={a.id} a={a} now={now} where={all ? shopName(a.shopId) : null} />)}</ul></section> : null}
          {!here.length ? asks.length ? null : <StateCard icon="bookmark" title="Nothing is on hold"><Button look="primary" icon="add" disabled={!canSave} onClick={add}>Hold a part</Button></StateCard>
          : !shown.length ? <NoMatch onClear={() => setWords('')} text="Try another name or part." />
            : phone ? groups.map((g) => <section key={g.name} aria-label={g.name} className="flex flex-col gap-2.5"><GroupName g={g} /><ul className="flex flex-col gap-2.5">{g.holds.map((h) => <PhoneRow key={h.id} h={h} where={where(h)} />)}</ul></section>) : <Table groups={groups} where={where} />}</>}
    </Page>
  );
}
const GroupName = ({ g }: { g: HoldGroup }) => <h2 className={cx('flex items-center gap-2 !text-[13px] !font-medium', g.name === 'Missing' ? 'text-danger' : 'text-muted')}>{g.name === 'Missing' ? <Icon name="warning" size={18} /> : null}{g.name}</h2>;
const End = ({ h }: { h: Hold }) => (h.ranOut ? <Badge>Ran out</Badge> : <span className={cx('whitespace-nowrap', endsToday(h) && untilText(h) !== 'Today' && 'font-medium text-warning')}>{untilText(h)}</span>);
const Short = ({ h }: { h: Hold }) => (isMissing(h) ? <Badge look="out">Only {count(h.onHand)} in stock</Badge> : null);
function PhoneRow({ h, where }: { h: Hold; where: string | null }) {
  const { open } = useActions();
  return (
    <li><button type="button" onClick={() => open({ do: 'hold-open', id: h.id })} className={cx('card flex w-full items-center gap-3 p-3 text-left active:border-primary', isMissing(h) && '!border-danger-line')}>
      <PartTile name={h.name} photo={h.photo} /><span className={cx('min-w-0 flex-1', h.ranOut && 'text-muted')}><span className="block font-medium">{h.name}</span><span className="block break-words text-[13px] text-muted">{count(h.qty)} for {h.customer}</span>{where ? <span className="block text-[13px] text-muted">{where}</span> : null}{isMissing(h) ? <span className="mt-1 block"><Short h={h} /></span> : null}</span>
      <span className="flex max-w-[40%] shrink-0 items-center gap-1 text-[13px]"><End h={h} /><Icon name="chevron_right" className="text-muted" /></span>
    </button></li>
  );
}
function Table({ groups, where }: { groups: HoldGroup[]; where: (h: Hold) => string | null }) {
  const { open } = useActions(); const { canSave } = useBusiness();
  const th = 'whitespace-nowrap px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5'; const wide = 'hidden min-[1100px]:table-cell';
  return (
    <div className="card overflow-hidden"><table className="w-full text-[14px]">
      <thead><tr className="border-b border-line"><th className={th}>Part</th><th className={th}>Customer</th><th className={cx(th, wide)}>Phone</th><th className={cx(th, '!text-right')}>How many</th><th className={cx(th, wide, '!text-right')}>Price</th><th className={th}>Until</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
      {groups.map((g) => <tbody key={g.name} aria-label={g.name}>
        <tr className={cx('border-b border-line', g.name === 'Missing' ? 'bg-danger/15' : 'bg-raised/40')}><th colSpan={7} scope="colgroup" className="px-5 py-2 text-left"><GroupName g={g} /></th></tr>
        {g.holds.map((h) => (
          <tr key={h.id} onClick={() => open({ do: 'hold-open', id: h.id })} className={cx('cursor-pointer border-b border-line hover:bg-raised', h.ranOut && 'text-muted')}>
            <td className={td}><button type="button" onClick={(e) => { e.stopPropagation(); open({ do: 'hold-open', id: h.id }); }} className="flex min-h-11 items-center gap-3 text-left"><PartTile name={h.name} photo={h.photo} /><span className="min-w-0"><span className="block font-medium">{h.name}</span><span className="block text-[13px] text-muted">{[h.brand, where(h)].filter(Boolean).join(' · ')}</span></span></button></td>
            <td className={td}><span className="break-words">{h.customer}</span>{h.phone ? <span className="num block whitespace-nowrap text-[13px] text-muted min-[1100px]:hidden">{niceNumber(h.phone)}</span> : null}</td><td className={cx(td, wide, 'num whitespace-nowrap text-muted')}>{h.phone ? niceNumber(h.phone) : '—'}</td>
            <td className={cx(td, 'num text-right font-medium')}>{count(h.qty)}</td><td className={cx(td, wide, 'num whitespace-nowrap text-right font-medium')}>{money(h.price)}</td>
            <td className={td}><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><End h={h} /><Short h={h} /></span></td>
            <td className={td} onClick={(e) => e.stopPropagation()}><span className="flex items-center justify-end gap-2"><Button className="shrink-0 whitespace-nowrap !px-4" disabled={!canSave || h.onHand === 0} aria-label={`Sell ${h.name} to ${h.customer}`} onClick={() => open({ do: 'sell', item: h.itemId, hold: h.id })}>Sell</Button><Menu label={`More for ${h.customer}`} items={holdMenu(h, canSave, open)} /></span></td>
          </tr>))}</tbody>)}
    </table></div>
  );
}
