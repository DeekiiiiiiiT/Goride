import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { useDelayed, usePhone } from '../lib/device';
import { addDays, count, dayOf, dayTime, isoDay, kindColour, kindIcon, money, moveTitle, time, weekOf } from '../lib/format';
import { pages, useBusinessDetails, useMoves } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Move, MoveKind } from '../lib/types';
import { Page } from '../shell/frame';
import { DownloadMenu } from '../sheets/download';
import { Button, cx, Field, Icon, RoundButton, SelectField } from '../ui/kit';
import { Menu, Sheet, type MenuItem } from '../ui/overlay';
import { MoveMenu, moveMeta, moveState } from '../ui/moves';
import { LoadFailed, Loading, LoadMore, NoMatch, StateCard } from '../ui/states';

const KINDS: { key: string; label: string; icon: string; kinds: MoveKind[] }[] = [
  { key: 'sold', label: 'Sold', icon: 'shopping_cart', kinds: ['sold'] }, { key: 'received', label: 'Received', icon: 'move_to_inbox', kinds: ['received'] },
  { key: 'returned', label: 'Returned', icon: 'undo', kinds: ['returned'] }, { key: 'moved', label: 'Moved', icon: 'swap_horiz', kinds: ['transfer_out', 'transfer_in'] },
  { key: 'corrected', label: 'Corrected', icon: 'edit', kinds: ['correction'] }, { key: 'faulty', label: 'Faulty', icon: 'error', kinds: ['faulty_out', 'faulty_fixed'] }, { key: 'undone', label: 'Undone', icon: 'history', kinds: ['undo'] },
];
const isDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
export function useMoveFilters() {
  const [p, setP] = useSearchParams(); const { business } = useBusiness(); const week = weekOf();
  const all = p.get('range') === 'all'; const from = isDay(p.get('from')) ? p.get('from')! : all || isDay(p.get('to')) ? '' : week.from; const to = isDay(p.get('to')) ? p.get('to')! : all ? '' : p.get('from') ? '' : week.to;
  const f = { kind: KINDS.find((k) => k.key === p.get('kind')) ?? null, from, to, who: p.get('who') ?? '', shop: business.shops.some((s) => s.id === p.get('shop')) ? p.get('shop')! : '', q: p.get('q') ?? '' };
  const put = (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true }); };
  const last = weekOf(addDays(week.from, -1)); const today = isoDay();
  const ranges = [
    { label: 'This week', on: from === week.from && to === week.to, set: { range: null, from: null, to: null } }, { label: 'Last week', on: from === last.from && to === last.to, set: { range: null, ...last } },
    { label: 'Last 30 days', on: from === addDays(today, -29) && to === today, set: { range: null, from: addDays(today, -29), to: today } }, { label: 'All dates', on: all && !from && !to, set: { range: 'all', from: null, to: null } },
  ];
  const range = ranges.find((r) => r.on); const span = from && to ? `${dayOf(from)} – ${dayOf(to, true)}` : from ? `From ${dayOf(from, true)}` : to ? `Up to ${dayOf(to, true)}` : '';
  return { f, put, ranges, dates: [range?.label, range?.label === 'All dates' ? null : span].filter(Boolean).join(' · ') };
}
export function Moves() {
  const phone = usePhone(); const { f, put, ranges, dates } = useMoveFilters(); const { business, shopName, isManager } = useBusiness(); const { open } = useActions(); const people = useBusinessDetails().data?.people ?? [];
  const list = useMoves({ kinds: f.kind?.kinds.join(','), from: f.from || undefined, to: f.to || undefined, who: f.who || undefined, shop: f.shop || undefined, q: f.q.trim() || undefined, limit: 50 });
  const moves = pages(list.data, (p) => p.moves);
  const [q, setQ] = useState(f.q); const typed = useDelayed(q, 300); const last = useRef(f.q);
  useEffect(() => { if (typed !== last.current) { last.current = typed; put({ q: typed.trim() || null }); } }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (f.q !== last.current.trim()) { last.current = f.q; setQ(f.q); } }, [f.q]);
  const filtered = !!(f.kind || f.who || f.shop || f.q); const clear = () => { setQ(''); last.current = ''; put({ kind: null, who: null, shop: null, q: null }); };
  const choice = (label: string, on: boolean, onPick: () => void): MenuItem => ({ label, icon: on ? 'check_circle' : 'circle', onPick });
  const pick = (label: string, items: MenuItem[], on: boolean) => <Menu label={label} items={items} trigger={<button type="button" className={cx('chip', on && 'on')}><span className="truncate">{label}</span><Icon name="expand_more" size={18} /></button>} />;
  const dateChip = <Menu label="Dates" items={[...ranges.map((r) => choice(r.label, r.on, () => put(r.set))), { label: 'Pick dates', icon: 'calendar_month', onPick: () => open({ do: 'moves-filter' }) }]} trigger={<button type="button" aria-label={`Dates: ${dates}`} className="chip on min-w-0"><Icon name="calendar_month" size={18} /><span className="truncate">{dates}</span><Icon name="expand_more" size={18} /></button>} />;
  const kinds = KINDS.map((k) => <button key={k.key} type="button" className="chip" aria-pressed={f.kind?.key === k.key} onClick={() => put({ kind: f.kind?.key === k.key ? null : k.key })}><Icon name={k.icon} size={18} />{k.label}</button>);
  const search = <div role="search" className="relative min-w-0 flex-1 md:min-w-[190px] md:max-w-[260px]"><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Search a part" placeholder="Search a part" value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-11 md:!min-h-11" /></div>;
  const extra = (f.who ? 1 : 0) + (f.shop ? 1 : 0);
  return (
    <Page title="Moves" actions={isManager ? <DownloadMenu what="moves" /> : null}>
      {phone ? <><div className="flex gap-2">{search}<span className="relative"><RoundButton icon="tune" label={`Filters${extra ? `, ${extra} on` : ''}`} onClick={() => open({ do: 'moves-filter' })} />{extra ? <span className="absolute right-0 top-0 h-3 w-3 rounded-full bg-primary" /> : null}</span></div>
        <div className="flex">{dateChip}</div><div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 py-1.5">{kinds}</div></>
        : <section aria-label="Filters" className="card flex flex-wrap items-center gap-x-2 gap-y-3 p-4">{dateChip}{kinds}
          {people.length > 1 ? pick(people.find((p) => p.userId === f.who)?.name ?? 'Person', [choice('Anyone', !f.who, () => put({ who: null })), ...people.map((p) => choice(p.name, f.who === p.userId, () => put({ who: p.userId })))], !!f.who) : null}
          {business.shops.length > 1 ? pick(f.shop ? shopName(f.shop) : 'All shops', [choice('All shops', !f.shop, () => put({ shop: null })), ...business.shops.map((s) => choice(s.name, f.shop === s.id, () => put({ shop: s.id })))], !!f.shop) : null}{search}</section>}
      {list.isPending ? <Loading rows={6} /> : list.isError && !moves.length ? <LoadFailed what="your moves" error={list.error} retry={() => void list.refetch()} />
        : !moves.length ? (filtered ? <NoMatch onClear={clear} /> : <StateCard icon="swap_horiz" title="No moves in these dates"><Button onClick={() => put({ range: 'all', from: null, to: null })}>See all dates</Button></StateCard>)
          : phone ? <Days moves={moves} /> : <Table moves={moves} />}
      <LoadMore more={!!list.hasNextPage && moves.length > 0} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
    </Page>
  );
}
const useOpenMove = () => { const { open } = useActions(); const nav = useNavigate(); return (m: Move) => (m.kind === 'sold' && m.saleId ? open({ do: 'sale', sale: m.saleId }) : nav(`/stock/${m.item.id}`)); };
function Days({ moves }: { moves: Move[] }) {
  const { shopName, business } = useBusiness(); const go = useOpenMove();
  const days = moves.reduce<{ day: string; list: Move[] }[]>((g, m) => { const d = isoDay(m.at); if (g[g.length - 1]?.day !== d) g.push({ day: d, list: [] }); g[g.length - 1].list.push(m); return g; }, []);
  return <>{days.map((d) => (
    <section key={d.day} className="flex flex-col gap-2.5"><h2 className="!text-[14px] !font-semibold text-muted">{d.day === isoDay() ? 'Today' : dayOf(d.day, d.day.slice(0, 4) !== isoDay().slice(0, 4))}</h2>
      <ul className="flex flex-col gap-2.5">{d.list.map((m) => { const state = moveState(m); return (
        <li key={m.id} className="card flex items-center gap-1 pr-1"><button type="button" onClick={() => go(m)} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left"><span className="tile grid h-11 w-11 shrink-0 place-items-center"><Icon name={kindIcon[m.kind]} size={22} className={kindColour[m.kind]} /></span>
          <span className="min-w-0"><span className={cx('block font-medium', m.undoneAt && 'line-through opacity-60')}>{moveTitle(m, shopName)}</span><span className="block text-[13px] text-muted">{moveMeta(m, shopName, { shop: business.shops.length > 1 && !m.kind.startsWith('transfer'), time })}</span>{state ? <span className="block text-[13px] text-warning">{state}</span> : null}</span></button><MoveMenu m={m} /></li>); })}</ul>
    </section>))}</>;
}
export const kindWord = (m: Move) => ({ sold: 'Sold', received: 'Received', returned: 'Returned', transfer_out: 'Moved', transfer_in: 'Moved', correction: 'Corrected', faulty_out: 'Faulty', faulty_fixed: 'Fixed', undo: 'Undone' })[m.kind];
const kindBadge: Record<MoveKind, string> = { sold: 'low', received: 'ok', returned: 'cyan', transfer_out: 'link', transfer_in: 'link', correction: 'plain', faulty_out: 'out', faulty_fixed: 'ok', undo: 'plain' };
function Table({ moves }: { moves: Move[] }) {
  const { shopName } = useBusiness(); const go = useOpenMove(); const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted'; const td = 'px-3 py-2.5';
  return (
    <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={cx(th, 'pl-5')}>When</th><th className={th}>Part</th><th className={th}>Move</th><th className={cx(th, '!text-right')}>Qty</th><th className={cx(th, '!text-right')}>Total</th><th className={th}>Who</th><th className={th}>Shop</th><th className={th}><span className="sr-only">Options</span></th></tr></thead>
      <tbody>{moves.map((m) => { const state = moveState(m); const extra = [(m.saleParts ?? 0) > 1 ? `1 of ${count(m.saleParts!)} parts` : null, m.supplier ? `From ${m.supplier.name}` : null, m.reason, m.note].filter(Boolean).join(' · '); return (
        <tr key={m.id} onClick={() => go(m)} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised">
          <td className={cx(td, 'pl-5 text-muted')}>{dayTime(m.at)}</td>
          <td className={td}><Link to={`/stock/${m.item.id}`} onClick={(e) => e.stopPropagation()} className={cx('flex min-h-11 items-center font-medium hover:text-primary', m.undoneAt && 'line-through opacity-60')}>{m.item.name}</Link>{extra ? <span className="block text-[12px] text-muted">{extra}</span> : null}{state ? <span className="block text-[12px] text-warning">{state}</span> : null}</td>
          <td className={td}><span className={`badge badge-${kindBadge[m.kind]}`}><Icon name={kindIcon[m.kind]} size={14} />{kindWord(m)}</span></td>
          <td className={cx(td, 'num whitespace-nowrap text-right font-bold')}>{m.qty > 0 ? '+' : '−'}{count(Math.abs(m.qty))}{m.bucket === 'faulty' ? <span className="block text-[11px] font-normal text-muted">faulty</span> : null}</td>
          <td className={cx(td, 'num whitespace-nowrap text-right')}>{m.price !== null && (m.kind === 'sold' || m.kind === 'returned') ? money(Math.abs(m.qty) * m.price) : '—'}</td>
          <td className={td}>{m.who}</td><td className={cx(td, 'text-muted')}>{m.kind === 'transfer_out' ? `${shopName(m.shopId)} → ${shopName(m.otherShopId)}` : m.kind === 'transfer_in' ? `${shopName(m.otherShopId)} → ${shopName(m.shopId)}` : shopName(m.shopId)}</td>
          <td className={cx(td, 'pr-3 text-right')} onClick={(e) => e.stopPropagation()}><MoveMenu m={m} /></td>
        </tr>); })}</tbody></table></div>
  );
}
export function MovesFilterSheet({ onClose }: { onClose: () => void }) {
  const { f, put } = useMoveFilters(); const { business } = useBusiness(); const people = useBusinessDetails().data?.people ?? []; const [v, setV] = useState({ from: f.from, to: f.to, who: f.who, shop: f.shop }); const wrong = !!v.from && !!v.to && v.from > v.to;
  const date = (k: 'from' | 'to', label: string) => <Field label={label} error={k === 'to' && wrong ? 'This is before the first day.' : null}>{(p) => <input {...p} type="date" className="field" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}</Field>;
  return (
    <Sheet title="Filter moves" icon="tune" onClose={onClose} onSubmit={() => { if (!wrong) put({ range: v.from || v.to ? null : 'all', from: v.from || null, to: v.to || null, who: v.who || null, shop: v.shop || null }); }} footer={<><Button onClick={() => put({ range: null, from: null, to: null, who: null, shop: null })}>Clear</Button><Button look="primary" type="submit" disabled={wrong}>Show moves</Button></>}>
      <div className="grid grid-cols-2 gap-3">{date('from', 'From')}{date('to', 'To')}</div>
      <SelectField label="Person" value={v.who} onChange={(e) => setV({ ...v, who: e.target.value })}><option value="">Anyone</option>{people.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}</SelectField>
      {business.shops.length > 1 ? <SelectField label="Shop" value={v.shop} onChange={(e) => setV({ ...v, shop: e.target.value })}><option value="">All shops</option>{business.shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField> : null}
    </Sheet>
  );
}
