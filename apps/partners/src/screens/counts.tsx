import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { numberOf, shelfKey, useCount, useCountCheck, useCounting, useCountParts, useCounts, type Waiting } from '../lib/counting';
import { usePhone } from '../lib/device';
import { count as n, date, day, isoDay, money, plural, when } from '../lib/format';
import { pages } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { CheckRow, CheckShow, CountCheck, CountPart, EarlierCount, MoveKind, RunningCount, Shelf } from '../lib/types';
import { Page } from '../shell/frame';
import { ScanPart } from '../sheets/count';
import { Button, cx, Icon, IconTile, Notice, PartTile, Ring, RoundButton, Tip } from '../ui/kit';
import { Menu, useToast } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';

const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-0 last:pr-0'; const td = 'px-3 py-2.5 first:pl-0 last:pr-0';
const useParent = () => (usePhone() ? { to: '/more', label: 'More' } : { to: '/stock', label: 'Stock' });

/** Numbers that are still on this device. One that was refused is named, with a button to sort it out. */
function Unsaved({ count, shop }: { count: string; shop: string }) {
  const list = useCounting().inCount(count); const stuck = list.filter((w) => w.problem); const { open } = useActions(); if (!list.length) return null;
  return <Notice action={stuck.length ? <div className="flex flex-wrap gap-2">{stuck.slice(0, 3).map((w) => <Button key={w.item} icon="edit" className="max-w-full" aria-label={`Sort out ${w.name}`} onClick={() => open({ do: 'count-part', count, shop, item: w.item })}><span className="truncate">{w.name}</span></Button>)}</div> : undefined}>{plural(list.length, 'number')} not saved yet</Notice>;
}

// ─── C1. Shelf count ─────────────────────────────────────────────────────────
export function ShelfCount() {
  const back = useParent(); const { shop, openShops, isManager, canSave, path } = useBusiness(); const { open } = useActions(); const toast = useToast(); const phone = usePhone(); const q = useCounts(shop?.id ?? null); const run = q.data?.pages[0]?.running;
  const start = useSave<void, { countId: string }>((_a, key) => api(path('/counts'), { method: 'POST', key, body: { shopId: shop!.id } })); const refetch = q.refetch;
  useEffect(() => { if (!start.error) return; if (start.error.code === 'already_counting') { void refetch(); toast(start.error.message); } }, [start.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const nav = useNavigate(); const drop = run && isManager ? <Menu items={[{ label: 'Throw away this count', icon: 'delete', danger: true, disabled: !canSave, onPick: () => open({ do: 'count-drop', count: run.id, counted: run.counted }) }]} /> : null;
  const check = run && isManager ? <Button icon={phone ? undefined : 'checklist'} onClick={() => nav(`/counts/${run.id}/check`)}>Check and finish</Button> : null; const scan = run && shop ? <ScanPart look="primary" count={run.id} shop={shop.id} /> : null;
  const earlier = pages(q.data, (p) => p.counts);
  return (
    <Page title="Shelf count" back={back} sub={phone && openShops.length > 1 ? shop?.name : undefined} menu={drop} actions={phone ? null : <>{check}{scan}</>} bottom={phone && run ? <>{check}{scan}</> : null}>
      {!shop ? <StateCard icon="storefront" title="No open shop" /> : !q.data ? q.isError ? <LoadFailed what="the shelf count" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />
        : <div className={cx('flex flex-col gap-4 md:gap-6', q.isPlaceholderData && 'opacity-50')}>
          {run ? <>{shop ? <Unsaved count={run.id} shop={shop.id} /> : null}<Running run={run} /></> : <>
            <StateCard icon="fact_check" title="No count running" text="Count one shelf or the whole shop. Keep selling while you count.">
              {isManager ? <span className="flex items-center justify-center gap-2 max-md:w-full"><Button look="primary" className="max-md:flex-1" busy={start.busy} disabled={!canSave} onClick={() => void start.run()}>Start a count</Button><Tip label="Before you start">Put away deliveries and record every sale before you start.</Tip></span> : null}
            </StateCard>
            {start.error && start.error.code !== 'already_counting' ? <Notice look="out">{start.error.code === 'no_stock' ? 'No stock to count' : start.error.message}</Notice> : null}
            {earlier.length ? <section className="card p-4 md:p-6"><h2 className="mb-1">Earlier counts</h2><ul>{earlier.map((c) => <Earlier key={c.id} c={c} />)}</ul></section> : null}
            <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
          </>}
        </div>}
    </Page>
  );
}
function Earlier({ c }: { c: EarlierCount }) {
  const { isManager } = useBusiness(); const nav = useNavigate(); const gone = c.status === 'thrown_away'; const opens = isManager && !gone;
  const text = <><IconTile name={gone ? 'delete' : 'fact_check'} className={gone ? '!text-muted' : ''} /><span className="min-w-0 flex-1"><span className="block font-medium">{date(isoDay(c.endedAt))}</span><span className="block text-[13px] text-muted">{gone ? `Thrown away by ${c.endedBy}` : [c.endedBy, `${n(c.counted)} counted`, c.different === undefined ? null : `${n(c.different)} different`].filter(Boolean).join(' · ')}</span></span></>;
  return <li className="border-b border-line last:border-0">{opens ? <button type="button" onClick={() => nav(`/counts/${c.id}/check`)} className="flex min-h-16 w-full items-center gap-3 text-left hover:text-primary">{text}<Icon name="chevron_right" className="text-muted" /></button> : <div className="flex min-h-16 items-center gap-3">{text}</div>}</li>;
}
const shelfLink = (id: string, s: string | null) => `/counts/${id}/shelf${s ? `?name=${encodeURIComponent(s)}` : ''}`;
const shelfName = (s: string | null, all: Shelf[]) => s ?? (all.length === 1 ? 'All parts' : 'No shelf spot');
const Bar = ({ s }: { s: Shelf }) => <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-line"><span className={cx('block h-full rounded-full', s.counted === s.parts ? 'bg-success' : 'bg-primary')} style={{ width: `${(s.counted / Math.max(1, s.parts)) * 100}%` }} /></span>;
function Running({ run }: { run: RunningCount }) {
  const q = useCount(run.id); const phone = usePhone(); const nav = useNavigate(); const shelves = q.data?.shelves ?? []; const parts = q.data?.parts ?? run.parts; const counted = q.data?.counted ?? run.counted;
  const ring = <section className="card card-hero flex items-center gap-4 p-4 md:gap-6 md:p-6"><Ring value={counted} share={counted / Math.max(1, parts)} colour={counted === parts ? 'ok' : 'cyan'} size={phone ? 104 : 124} under={`of ${plural(parts, 'part')}`} />
    <div><h2>{counted === parts ? 'Every part is counted' : `${n(parts - counted)} left to count`}</h2><p className="text-[14px] text-muted">Started {day(run.startedAt, false)} by {run.startedBy}</p></div></section>;
  const list = !q.data ? q.isError ? <LoadFailed what="the shelves" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />
    : phone ? <section aria-label="Shelves" className="flex flex-col gap-3"><h2>Shelves</h2><ul className="flex flex-col gap-2.5">{shelves.map((s) => <li key={shelfKey(s.shelf)} ><button type="button" onClick={() => nav(shelfLink(run.id, s.shelf))} className="card flex min-h-16 w-full items-center gap-3 p-3 text-left active:border-primary"><IconTile name="shelves" /><span className="flex min-w-0 flex-1 flex-col gap-1.5"><span className="flex items-baseline justify-between gap-3"><span className="font-medium">{shelfName(s.shelf, shelves)}</span><span className="num shrink-0 text-[13px] text-muted">{n(s.counted)} of {n(s.parts)}</span></span><Bar s={s} /></span><Icon name={s.counted === s.parts ? 'check_circle' : 'chevron_right'} fill={s.counted === s.parts} className={s.counted === s.parts ? 'text-success' : 'text-muted'} /></button></li>)}</ul></section>
      : <section className="card px-6 py-2"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Shelf</th><th className={cx(th, '!text-right')}>Parts</th><th className={cx(th, '!text-right')}>Counted</th><th className={cx(th, 'w-[34%] !pl-8')}>Progress</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{shelves.map((s) => <tr key={shelfKey(s.shelf)} onClick={() => nav(shelfLink(run.id, s.shelf))} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised"><td className={td}><button type="button" onClick={(e) => { e.stopPropagation(); nav(shelfLink(run.id, s.shelf)); }} className="flex min-h-11 items-center gap-3 text-left font-medium"><IconTile name="shelves" />{shelfName(s.shelf, shelves)}</button></td><td className={cx(td, 'num text-right')}>{n(s.parts)}</td><td className={cx(td, 'num text-right')}>{n(s.counted)}</td><td className={cx(td, '!pl-8')}><Bar s={s} /></td><td className={cx(td, 'w-10 text-right')}><Icon name={s.counted === s.parts ? 'check_circle' : 'chevron_right'} fill={s.counted === s.parts} className={s.counted === s.parts ? 'text-success' : 'text-muted'} />{s.counted === s.parts ? <span className="sr-only">Done</span> : null}</td></tr>)}</tbody></table></section>;
  return <>{ring}{list}</>;
}
/** The count ended while this page was open, or the link is old. */
function Ended({ status }: { status: 'finished' | 'thrown_away' }) { const nav = useNavigate(); return <StateCard icon="fact_check" title={status === 'finished' ? 'This count is finished' : 'This count was thrown away'}><Button look="primary" onClick={() => nav('/counts', { replace: true })}>Go to Shelf count</Button></StateCard>; }

// ─── C2. Count a shelf ───────────────────────────────────────────────────────
type Shown = CountPart & { w?: Waiting };
export function CountShelf() {
  const { id = '' } = useParams(); const [p] = useSearchParams(); const nav = useNavigate(); const phone = usePhone(); const { open } = useActions(); const { canSave } = useBusiness(); const c = useCounting();
  const count = useCount(id); const shelves = count.data?.shelves ?? []; const only = shelves.length === 1 && shelves[0].shelf === null; const name = p.get('name'); const q = useCountParts(id, only ? null : name ?? '');
  const title = name ?? shelves.find((s) => s.shelf === null && shelfName(null, shelves)) ? name ?? shelfName(null, shelves) : 'No shelf spot';
  const rows: Shown[] = pages(q.data, (x) => x.items).map((i) => ({ ...i, w: c.of(id, i.itemId) })); const isIn = (i: Shown) => i.qty !== null || (!!i.w && !i.w.problem);
  const todo = rows.filter((i) => !isIn(i)); const done = rows.filter(isIn); const head = q.data?.pages[0]; const pending = rows.filter((i) => i.qty === null && isIn(i)).length; const parts = head?.parts ?? 0; const left = Math.max(0, (head?.left ?? 0) - pending);
  const none = todo.slice(0, 200); // the most the server takes at once
  const at = shelves.findIndex((s) => shelfKey(s.shelf) === shelfKey(name)); const next = [...shelves.slice(at + 1), ...shelves.slice(0, Math.max(0, at))].find((s) => s.counted < s.parts);
  const status = head?.status ?? count.data?.status; const back = { to: '/counts', label: 'Shelf count' }; const shop = count.data?.shopId;
  if (count.isError && !count.data) return <Page title="Shelf count" back={back}><LoadFailed what="this shelf" error={count.error} retry={() => void count.refetch()} /></Page>;
  if (status && status !== 'counting') return <Page title={title} back={back}><Ended status={status} /></Page>;
  const tap = (i: Shown) => shop && open({ do: 'count-part', count: id, shop, item: i.itemId, shelf: name ?? '' }); const scan = shop ? <ScanPart look={left ? 'primary' : undefined} count={id} shop={shop} shelf={name ?? ''} /> : null;
  const finished = !!head && parts > 0 && left === 0;
  const go = finished ? next ? <Button look="primary" icon="arrow_forward" onClick={() => nav(shelfLink(id, next.shelf), { replace: true })}>Next shelf</Button> : <Button look="primary" onClick={() => nav('/counts')}>All shelves</Button> : null;
  return (
    <Page title={title} back={back} sub={head ? `${n(parts - left)} of ${n(parts)} counted` : undefined} actions={phone ? null : <>{scan}{go}</>} bottom={phone ? <>{scan}{go}</> : null}>
      {!head ? q.isError ? <LoadFailed what="this shelf" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={5} /> : !parts ? <StateCard icon="shelves" title="No parts on this shelf" /> : <>
        {finished ? <Notice look="ok" icon="check_circle">Shelf done</Notice> : null}
        {todo.length ? <Group title={`To count ${n(left)}`} rows={todo} tap={tap} count={id} action={<Button icon="exposure_zero" disabled={!canSave} onClick={() => open({ do: 'count-none', count: id, shelf: title, items: none.map((i) => ({ id: i.itemId, name: i.name })) })}>None left: {plural(none.length, 'part')}</Button>} /> : null}
        {done.length ? <Group title={`Counted ${n(parts - left)}`} rows={done} tap={tap} count={id} /> : null}
        <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} /></>}
    </Page>
  );
}
function under(i: Shown) {
  if (i.w?.problem) return <span className="block text-[13px] text-warning">{i.w.problem.message}</span>;
  if (i.w) return <span className="block text-[13px] text-warning">Not saved yet</span>;
  if (i.qty !== null && i.by && i.at) return <span className="block text-[13px] text-muted">{i.by} · {when(i.at)}</span>;
  return null;
}
const warn = (i: Shown) => (i.faulty > 0 && i.qty === null ? <span className="block text-[13px] text-warning">{n(i.faulty)} faulty. Don't count {i.faulty === 1 ? 'it' : 'them'}.</span> : null);
const value = (i: Shown) => (i.w && !i.w.problem ? numberOf(i.w) : i.qty);
function Group({ title, rows, tap, count, action }: { title: string; rows: Shown[]; tap: (i: Shown) => void; count: string; action?: React.ReactNode }) {
  const phone = usePhone(); const isTodo = !!action;
  if (phone) return (
    <section aria-label={title} className="flex flex-col gap-3"><h2>{title}</h2><ul className="flex flex-col gap-2.5">{rows.map((i) => { const v = value(i); return (
      <li key={i.itemId}><button type="button" onClick={() => tap(i)} className="card flex w-full items-center gap-3 p-3 text-left active:border-primary"><PartTile name={i.name} photo={i.photo} /><span className="min-w-0 flex-1"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{i.brand}</span>{warn(i)}{under(i)}</span>
        {isTodo ? <span className="num grid h-12 w-14 shrink-0 place-items-center rounded-xl border border-control bg-raised text-[18px] text-muted">{i.w?.problem ? <Icon name="warning" className="text-warning" /> : '—'}</span> : <span className="flex shrink-0 items-center gap-2"><span className="num text-[20px] font-bold">{n(v ?? 0)}</span><Icon name={i.w ? 'sync' : 'check_circle'} fill={!i.w} className={i.w ? 'text-warning' : 'text-success'} /></span>}</button></li>); })}</ul>{action}</section>
  );
  return (
    <section aria-label={title} className="card flex flex-col gap-1 p-4 lg:p-6"><div className="flex min-h-11 items-center justify-between gap-3"><h2>{title}</h2>{action}</div>
      <table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Part</th><th className={cx(th, 'max-lg:hidden')}>Part number</th>{isTodo ? null : <th className={th}>Who</th>}<th className={cx(th, isTodo ? 'w-[132px] !text-center' : 'w-[90px] !text-right')}>{isTodo ? 'On the shelf' : 'Counted'}</th><th className={cx(th, 'w-14')}><span className="sr-only">{isTodo ? 'State' : 'Change'}</span></th></tr></thead>
        <tbody>{rows.map((i) => <tr key={i.itemId} className="border-b border-line last:border-0"><td className={td}><span className="flex min-h-11 items-center gap-3"><PartTile name={i.name} photo={i.photo} /><span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="block text-[13px] text-muted">{i.brand}</span>{warn(i)}{isTodo ? under(i) : null}</span></span></td><td className={cx(td, 'num text-muted max-lg:hidden')}>{i.partNumber ?? '—'}</td>
          {isTodo ? null : <td className={td}>{under(i)}</td>}<td className={cx(td, isTodo ? '' : 'num text-right text-[16px] font-bold')}>{isTodo && !i.w?.problem ? <TypeIt i={i} count={count} /> : i.w?.problem ? null : n(value(i) ?? 0)}</td>
          <td className={cx(td, 'text-right')}>{isTodo && !i.w?.problem ? null : <RoundButton icon="edit" label={i.w?.problem ? `Sort out ${i.name}` : `Change ${i.name}`} onClick={() => tap(i)} />}</td></tr>)}</tbody></table></section>
  );
}
/** A computer types straight into the list: Enter or leaving the box saves, Tab goes to the next. */
function TypeIt({ i, count }: { i: Shown; count: string }) {
  const [v, setV] = useState(''); const { save } = useCounting(); const { readOnly } = useBusiness(); const box = useRef<HTMLInputElement>(null); const { open } = useActions(); const toast = useToast(); const shop = useCount(count).data?.shopId; const tooMany = Number(v) > 10_000_000;
  const keep = async () => {
    if (v === '' || tooMany || readOnly) return; const r = await save({ count, item: i.itemId, name: i.name, set: Number(v), was: i.qty });
    if (typeof r !== 'string' && r.code !== 'count_ended' && shop) open({ do: 'count-part', count, shop, item: i.itemId }); else if (typeof r !== 'string') toast(r.message, true);
  };
  const next = () => { const all = [...document.querySelectorAll<HTMLInputElement>('[data-count-box]')]; const to = all[all.indexOf(box.current!) + 1]; if (to) to.focus(); else box.current?.blur(); };
  return <input ref={box} data-count-box aria-label={`How many ${i.name}`} aria-invalid={tooMany || undefined} title={tooMany ? "That's too many. Check the number." : undefined} inputMode="numeric" autoComplete="off" placeholder="—" disabled={readOnly} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 9))} onBlur={() => void keep()} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } }} className="field num mx-auto block !min-h-11 !w-24 text-center !text-[16px] font-bold" />;
}

// ─── C3. Check and finish ────────────────────────────────────────────────────
const SINCE: Partial<Record<MoveKind, string>> = { sold: 'sold', received: 'received', returned: 'taken back', transfer_out: 'moved out', transfer_in: 'moved in', faulty_fixed: 'fixed' };
/** What happened after it was counted, and where that leaves it. */
export function sinceText(r: CheckRow): string | null {
  const s = r.since ?? {}; const words = (Object.entries(s) as [MoveKind, number][]).filter(([k]) => SINCE[k]).map(([k, v]) => `${n(v)} ${SINCE[k]}`).join(', ');
  if (s.correction) return 'Its count was corrected since.'; if (s.undo) return 'A move was undone since.';
  if (r.willBe === null || !words) return null; return `${words} since. ${r.willBe < 0 ? 'It would go below 0.' : `Will be ${n(r.willBe)}.`}`;
}
const diffText = (d: number) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${n(Math.abs(d))}`; const diffTone = (d: number) => (d < 0 ? 'text-danger' : d > 0 ? 'text-primary' : 'text-muted');
function Figure({ label, s, tone }: { label: string; s: CountCheck['missing']; tone: string }) {
  const known = s.cost > 0 || (s.noCost === 0 && s.parts > 0);
  return <section aria-label={label} className="card flex flex-col gap-1 p-4 md:p-6"><h2 className="!text-[14px] !font-medium text-muted">{label}</h2><p className={cx('num text-[32px] font-bold leading-tight md:text-[36px]', s.parts ? tone : 'text-ink')}>{n(s.parts)}</p>{known ? <p className="num text-[14px]">about {money(s.cost)}</p> : null}{s.noCost ? <p className="text-[13px] text-warning">{n(s.noCost)} with no cost</p> : null}</section>;
}
export function CheckCount() {
  const { id } = useParams(); const [p, setP] = useSearchParams(); const phone = usePhone(); const nav = useNavigate(); const { open } = useActions(); const { canSave, shop, pickShop, openShops } = useBusiness(); const tab = (['again', 'notCounted'].includes(p.get('tab') ?? '') ? p.get('tab') : 'different') as CheckShow;
  const q = useCountCheck(id, tab); const c = q.data?.pages[0]; const rows = pages(q.data, (x) => x.items); const live = c?.status === 'counting';
  // A finished count has no Not counted list.
  const over = !!c && !live; useEffect(() => { if (over && tab === 'notCounted') setP({}, { replace: true }); }, [over, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (c && c.shopId !== shop?.id && openShops.some((s) => s.id === c.shopId)) pickShop(c.shopId); }, [c?.shopId]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = { to: '/counts', label: 'Shelf count' }; const title = c && !live ? 'Shelf count' : 'Check and finish';
  if (!c || (over && tab === 'notCounted')) return <Page title={title} back={back}>{q.isError ? <LoadFailed what="this count" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={5} />}</Page>;
  const finish = live ? <Button look="primary" icon="check" disabled={!canSave || c.counted === 0} onClick={() => open({ do: 'count-finish', count: id! })}>Finish count</Button> : null;
  const tabs = ([['different', 'Different', c.different], ['again', live ? 'Count again' : 'Left as it was', c.again], ['notCounted', 'Not counted', c.notCounted]] as const).filter(([k]) => live || k !== 'notCounted');
  const tap = live && canSave ? (i: CheckRow) => open({ do: 'count-part', count: id!, shop: c.shopId, item: i.itemId }) : undefined;
  return (
    <Page title={title} back={back} sub={live ? undefined : `Finished ${date(isoDay(c.endedAt!))} by ${c.endedBy}`} actions={phone ? null : finish} bottom={phone ? finish : null}>
      {live ? <Unsaved count={id!} shop={c.shopId} /> : null}
      <div className="grid grid-cols-2 gap-3 md:gap-6"><Figure label="Missing" s={c.missing} tone="text-danger" /><Figure label="Extra" s={c.extra} tone="text-primary" /></div>
      <p className="text-[14px] text-muted"><b className="num text-ink">{n(c.same)}</b> the same · <b className="num text-ink">{n(c.notCounted)}</b> not counted</p>
      <div role="group" aria-label="Show" className="card flex gap-1 p-1 md:w-fit">{tabs.map(([k, name, x]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setP(k === 'different' ? {} : { tab: k }, { replace: true })} className={cx('min-h-12 flex-1 rounded-xl border px-2 text-[14px] font-medium md:min-h-11 md:flex-none md:px-5 md:text-[15px]', tab === k ? 'border-primary bg-primary/15 text-ink' : 'border-transparent text-muted hover:text-ink')}>{name} {n(x)}</button>)}</div>
      <div className={cx('flex flex-col gap-4 transition-opacity', q.isPlaceholderData && 'opacity-50')} aria-busy={q.isPlaceholderData || undefined}>
        {!rows.length ? c.counted === 0 ? <StateCard icon="fact_check" title="Nothing counted yet"><Button look="primary" onClick={() => nav('/counts')}>Go to the shelves</Button></StateCard> : <StateCard icon="check_circle" title={tab === 'different' ? 'Everything matches' : tab === 'again' ? 'Nothing to count again' : 'Every part is counted'} />
          : phone ? <ul className="flex flex-col gap-2.5">{rows.map((r) => <PhoneRow key={r.itemId} r={r} tab={tab} tap={tap} />)}</ul> : <CheckTable rows={rows} tab={tab} tap={tap} live={!!live} />}
        <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </div>
    </Page>
  );
}
const Note = ({ r }: { r: CheckRow }) => { const s = sinceText(r); return <>{s ? <span className="block text-[13px] text-warning">{s}</span> : null}{r.undoneAt ? <span className="block text-[13px] text-warning">Undone</span> : null}</>; };
const Big = () => <span className="inline-flex items-center gap-1 text-[13px] text-warning"><Icon name="warning" size={16} />Big difference</span>;
function PhoneRow({ r, tab, tap }: { r: CheckRow; tab: CheckShow; tap?: (r: CheckRow) => void }) {
  const inside = <><PartTile name={r.name} /><span className="min-w-0 flex-1"><span className="block font-medium">{r.name}</span><span className="block text-[13px] text-muted">{r.brand}</span>
    {tab === 'notCounted' ? <span className="block text-[13px] text-muted">{r.shelf ?? 'No shelf spot'}</span> : <><span className="num block text-[14px]">{n(r.had)} → {n(r.qty)}</span><Note r={r} />{r.big ? <Big /> : null}</>}</span>
    {tab === 'different' ? <span className="flex shrink-0 flex-col items-end"><span className={cx('num text-[20px] font-bold', diffTone(r.diff))}>{diffText(r.diff)}</span><span className="num text-[13px] text-muted">{r.cost === null ? 'No cost' : money(r.cost)}</span></span> : tap ? <Icon name="chevron_right" className="text-muted" /> : null}</>;
  return <li>{tap ? <button type="button" onClick={() => tap(r)} className="card flex w-full items-center gap-3 p-3 text-left active:border-primary">{inside}</button> : <div className="card flex items-center gap-3 p-3">{inside}</div>}</li>;
}
function CheckTable({ rows, tab, tap, live }: { rows: CheckRow[]; tab: CheckShow; tap?: (r: CheckRow) => void; live: boolean }) {
  const right = '!text-right'; const none = tab === 'notCounted';
  return (
    <section className="card px-4 py-2 lg:px-6"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Part</th>{none ? <th className={th}>Shelf</th> : <><th className={cx(th, right)}>App had</th><th className={cx(th, right)}>Counted</th><th className={cx(th, right)}>Difference</th><th className={cx(th, 'lg:!pl-8')}>{live ? 'Since then' : 'Note'}</th><th className={cx(th, right)}>Cost</th></>}{tap ? <th className={cx(th, 'w-14')}><span className="sr-only">Count</span></th> : null}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.itemId} className="border-b border-line last:border-0"><td className={td}><span className="flex min-h-11 items-center gap-3"><PartTile name={r.name} className="max-lg:!hidden" /><span className="min-w-0"><span className="block font-medium">{r.name}</span><span className="block text-[13px] text-muted">{r.brand}</span></span></span></td>
        {none ? <td className={cx(td, 'text-muted')}>{r.shelf ?? '—'}</td> : <><td className={cx(td, 'num text-right')}>{n(r.had)}</td><td className={cx(td, 'num text-right')}>{n(r.qty)}</td><td className={cx(td, 'num text-right text-[16px] font-bold', diffTone(r.diff))}>{diffText(r.diff)}</td><td className={cx(td, 'lg:!pl-8')}><Note r={r} />{r.big ? <Big /> : null}</td><td className={cx(td, 'num whitespace-nowrap text-right')}>{r.cost === null ? <span className="text-muted">No cost</span> : money(r.cost)}</td></>}
        {tap ? <td className={cx(td, 'text-right')}><RoundButton icon="edit" label={`Count ${r.name} again`} onClick={() => tap(r)} /></td> : null}</tr>)}</tbody></table></section>
  );
}
