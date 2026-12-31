import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePhone } from '../lib/device';
import { cleanupLine, count, date, kindsOf, PARISHES, plural, statusName } from '../lib/format';
import { pages, useBusinesses, useNeeds } from '../lib/queries';
import type { Biz, BusinessStatus } from '../lib/types';
import { useFilters } from '../lib/url';
import { more, Page } from '../frame';
import { BizAvatar, cx, Icon, RoundButton, StatusTag, Thing, type ThingName } from '../ui/kit';
import { Pick } from '../ui/overlay';
import { SearchBox } from '../ui/searchBox';
import { ListState, NoMatch, ShowMore, State } from '../ui/states';

const STATUSES: BusinessStatus[] = ['waiting', 'approved', 'suspended', 'closed'];
const EMPTY: Record<BusinessStatus, string> = { waiting: 'No businesses waiting', approved: 'No approved businesses', suspended: 'No suspended businesses', closed: 'No closed businesses' };
export function Businesses() {
  const [p, put] = useFilters(); const phone = usePhone(); const nav = useNavigate(); const needs = useNeeds().data; const mech = p.get('section') === 'mechanics'; const asking = p.get('asking') === '1'; const status = STATUSES.find((s) => s === p.get('status')) ?? 'waiting'; const q = p.get('q') ?? ''; const parish = PARISHES.find((x) => x === p.get('area')) ?? null;
  const [searching, setSearching] = useState(!!q); const list = useBusinesses({ status: asking || mech ? undefined : status, asking: asking ? '1' : undefined, section: mech ? 'mechanics' : undefined, q: q || undefined, parish }); const rows = pages(list.data, (x) => x.businesses); const counts = list.data?.pages[0].counts;
  const area = <Pick label="Area" any="Any area" value={parish} options={PARISHES.map((x) => ({ value: x, label: x }))} onPick={(v) => put({ area: v })} />; const clear = () => { put({ q: null, area: null }); setSearching(false); };
  const check = (n: number | undefined, thing: ThingName, one: string, many: string, to: string) => (n ? <Link to={to} className="card flex min-h-[72px] items-center gap-3 p-3 pr-4 font-semibold hover:border-primary max-md:flex-col max-md:items-start"><Thing name={thing} /><span className="min-w-0 flex-1">{more(n)} {n === 1 ? one : many}</span><Icon name="chevron_right" className="text-muted max-md:hidden" /></Link> : null);
  const line = (b: Biz) => (b.cleanup ? <span className={cx('block text-[14px]', b.cleanup.stuck ? 'font-semibold text-danger' : 'text-muted')}>{cleanupLine(b.cleanup)}</span> : null);
  const fact = (icon: string, text: string) => <span className="flex items-center gap-1.5"><Icon name={icon} size={18} className="text-muted" />{text}</span>;
  return (
    <Page title="Businesses" main phoneActions={<RoundButton icon={searching ? 'search_off' : 'search'} label={searching ? 'Close search' : 'Search'} aria-expanded={searching} className="!border-transparent" onClick={() => { if (searching) clear(); else setSearching(true); }} />}>
      <div role="group" aria-label="Status" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:px-0">{mech || needs?.mechanics ? <button type="button" className="pill pill-signal" aria-pressed={mech} onClick={() => put({ section: 'mechanics', asking: null, status: null })}>Mechanics to check<span className="num font-extrabold">{count(needs?.mechanics ?? 0)}</span></button> : null}{asking || needs?.sections ? <button type="button" className="pill pill-signal" aria-pressed={asking} onClick={() => put({ asking: '1', section: null, status: null })}>Asking to do more<span className="num font-extrabold">{count(needs?.sections ?? 0)}</span></button> : null}{STATUSES.map((s) => <button key={s} type="button" className="pill pill-signal" aria-pressed={!asking && !mech && status === s} onClick={() => put({ status: s === 'waiting' ? null : s, asking: null, section: null })}>{statusName[s]}{counts ? <span className="num font-extrabold">{count(counts[s] ?? 0)}</span> : null}</button>)}</div>
      {phone ? searching ? <div className="flex flex-col gap-3"><SearchBox focus={!q} label="Name or area" value={q} onValue={(v) => put({ q: v || null })} />{area}</div> : null
        : <div className="flex flex-wrap items-center gap-3"><SearchBox className="w-[300px]" label="Name or area" value={q} onValue={(v) => put({ q: v || null })} />{area}</div>}
      {needs?.shops || needs?.photos ? <div className="grid grid-cols-2 gap-3 md:max-w-[640px]">{check(needs.shops, 'shop', 'shop to check', 'shops to check', '/check/shops')}{check(needs.photos, 'photo', 'photo to check', 'photos to check', '/check/photos')}</div> : null}
      <ListState q={list} what="businesses" rows={rows.length} empty={q || parish ? <NoMatch onClear={clear} /> : <State thing="business" title={asking || mech ? 'Nobody is asking' : EMPTY[status]} />}>
        {phone ? <ul className="flex flex-col gap-3">{rows.map((b) => <li key={b.id}><Link to={`/businesses/${b.id}`} className="card block p-4"><span className="flex items-center gap-3"><BizAvatar name={b.name} /><span className="min-w-0 flex-1"><span className="block font-heading text-[18px] font-bold leading-tight">{b.name}</span><span className="block text-[14px] text-muted">{b.parish}</span></span><Icon name="chevron_right" className="text-muted" /></span>
          <span className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-3 text-[14px]">{fact('storefront', plural(b.shops, 'shop'))}{fact('inventory_2', plural(b.items, 'part'))}{fact('calendar_month', date(b.signedUpAt))}</span>{line(b)}</Link></li>)}</ul>
          : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Business</th><th className="max-lg:hidden">Kind</th><th>Area</th><th className="!text-right">Shops</th><th className="!text-right">Parts</th><th>Signed up</th><th><span className="sr-only">Status</span></th></tr></thead><tbody>{rows.map((b) => <tr key={b.id} data-go onClick={() => nav(`/businesses/${b.id}`)} className="cursor-pointer"><td><Link to={`/businesses/${b.id}`} onClick={(e) => e.stopPropagation()} className="flex min-h-11 items-center gap-3 font-semibold"><BizAvatar name={b.name} /><span className="min-w-0">{b.name}{line(b)}</span></Link></td><td className="whitespace-nowrap max-lg:hidden">{kindsOf(b.sections)}</td><td>{b.parish}</td><td className="num text-right font-bold">{count(b.shops)}</td><td className="num text-right font-bold">{count(b.items)}</td><td className="whitespace-nowrap">{date(b.signedUpAt)}</td><td><StatusTag status={b.status} /></td></tr>)}</tbody></table></div>}
        <ShowMore q={list} />
      </ListState>
    </Page>
  );
}
