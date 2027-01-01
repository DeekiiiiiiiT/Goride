import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { NO_PERMISSION, readyPhone, useAllowed } from '../lib/alerts';
import { useNow, useOnline, usePhone } from '../lib/device';
import { niceNumber } from '../lib/holdAsks';
import { addDays, day, dayTime, isoDay, money, time, weekOf } from '../lib/format';
import { agreedJobs, areaOf, atTime, carName, chipOf, eventWords, inLane, jobIcon, LANES, midTime, minutesLeft, NO, CANCEL, NOT_DONE, orderNo, PAID, shareLeft, shortTime, sizeName, stillOpen, STOPS, stopsDone, wantsOf, type Job, type Lane } from '../lib/jobs';
import { pages, useDoneJobs, useJob, useJobs, useJobTotals } from '../lib/queries';
import { canAlert, openPhoneSettings } from '../lib/phone';
import { orderLink, phoneNumber } from '../lib/reorder';
import { fee, PARTS, serviceIcon } from '../lib/services';
import { useBusiness, useSave } from '../lib/session';
import { Thumb } from '../sheets/jobPrices';
import { useQuickStep } from '../sheets/jobs';
import { Page } from '../shell/frame';
import { Badge, Button, Chips, cx, Icon, IconTile, Notice, Ring, RoundButton, Segments } from '../ui/kit';
import { Menu, useToast } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore, NoMatch, StateCard } from '../ui/states';

const Plate = ({ children, big }: { children: ReactNode; big?: boolean }) => <span className={cx('num shrink-0 whitespace-nowrap rounded-lg border border-control bg-canvas font-semibold', big ? 'px-3 py-1.5 text-[18px]' : 'px-2 py-0.5 text-[13px]')}>{children}</span>;
export const Left = ({ o, now, size }: { o: Job; now: number; size: number }) => { const m = minutesLeft(o, now); return m > 90 ? <Badge look="low" icon="schedule">by {o.answerBy ? shortTime(o.answerBy) : ''}</Badge> : <span role="img" aria-label={`${m} minutes left to answer`}><Ring value={m} share={shareLeft(o, now)} colour="low" size={size} under="min" /></span>; };

/** One job on the board. */
function JobCard({ o, now, where }: { o: Job; now: number; where: string | null }) {
  const chip = o.state === 'asked' || o.state === 'ready' ? null : chipOf(o); const coming = o.state === 'accepted' || o.state === 'offered'; const wait = o.state === 'asked' || o.offer?.by === 'customer' || chip?.text === 'Send prices';
  return (
    <li><Link to={`/jobs/${o.id}`} data-job={o.state} className={cx('card flex flex-col gap-3 p-4 hover:border-primary', wait && '!border-warning/60')}>
      <span className="flex items-start gap-3"><IconTile name={jobIcon(o)} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-snug">{carName(o.car)}</span><span className="block break-words text-[14px] text-muted">{wantsOf(o)}</span>{where ? <span className="block text-[13px] text-muted">{where}</span> : null}</span>{o.plate ? <Plate>{o.plate}</Plate> : null}</span>
      <span className="flex min-h-7 flex-wrap items-center justify-between gap-2 border-t border-line pt-3">{o.state === 'asked' ? <><span className="text-[14px]">{atTime(o.comeAt)}</span><Left o={o} now={now} size={52} /></> : <><span className="flex flex-wrap items-center gap-2">{coming ? <span className="text-[14px]">{atTime(o.comeAt)}</span> : null}{chip ? <Badge look={chip.look}>{chip.text}</Badge> : null}</span>{coming ? null : <span className="num font-semibold">{money(o.bill ?? o.agreed)}</span>}</>}</span>
    </Link></li>
  );
}

/** The search box: an order number or a plate. What's typed stays on the page, never in its address. */
export function JobSearch({ value, onSearch, className, autoFocus }: { value: string; onSearch: (v: string) => void; className?: string; autoFocus?: boolean }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  return <form role="search" className={cx('relative', className)} onSubmit={(e) => { e.preventDefault(); onSearch(v.trim()); }}><Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Order number or plate" placeholder="Order number or plate" autoFocus={autoFocus} maxLength={20} enterKeyHint="search" className="field !pl-10" value={v} onChange={(e) => { setV(e.target.value); if (!e.target.value) onSearch(''); }} /></form>;
}
const plain = (v: string | null) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** How new orders are noticed. In the phone app, asked here: a garage never opens Reorder, the other place that asks. */
function OrderAlerts({ phones }: { phones?: boolean }) {
  const [allowed, look] = useAllowed('jobs'); const online = useOnline(); const toast = useToast(); const ask = useSave<void>(() => readyPhone('jobs'), () => toast('Order alerts are on'));
  const off = allowed === 'no' || ask.error?.code === NO_PERMISSION;
  if (canAlert && allowed && allowed !== 'yes') return off ? <Notice icon="notifications_off" action={<Button onClick={() => void openPhoneSettings('alerts')}>Open settings</Button>}>Order alerts are off in this phone's settings. New orders won't ring here.</Notice>
    : <Notice icon="notifications" action={<Button look="primary" busy={ask.busy} disabled={!online} onClick={() => void ask.run().finally(() => void look())}>Turn on</Button>}>{ask.error?.message ?? 'Get an alert for each new order'}</Notice>;
  return phones === false ? <Notice icon="notifications_off">New orders come by email and on this page. Keep it open while you work.</Notice> : null;
}

/** P5 */
export function Jobs() {
  const phone = usePhone(); const { openShops, shop, shopName, fixes } = useBusiness(); const [p, setP] = useSearchParams(); const loc = useLocation(); const nav = useNavigate(); const find = (loc.state as { find?: string } | null)?.find ?? ''; const [looking, setLooking] = useState(false);
  const many = openShops.length > 1; const all = many && p.get('shop') === 'all'; const where = all ? null : shop?.id ?? null; const done = p.get('show') === 'done'; const q = useJobs(where); const now = useNow();
  const set = (k: string, v: string | null) => setP((o) => { const n = new URLSearchParams(o); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true, state: window.history.state?.usr });
  const search = (v: string) => { if (v !== find) nav(window.location.pathname + window.location.search, { replace: true, state: v ? { find: v } : null }); if (!v) setLooking(false); };
  const open = stillOpen(q.data?.orders ?? [], now); const shown = find ? open.filter((o) => plain(o.code) === plain(find) || plain(o.plate) === plain(find)) : open; const lanes = LANES.map((l) => ({ ...l, jobs: inLane(shown, l.key) }));
  const pick = p.get('lane') as Lane | null; const lane = lanes.find((l) => l.key === pick) ?? lanes.find((l) => l.jobs.length) ?? lanes[0]; const card = (o: Job) => <JobCard key={o.id} o={o} now={now} where={all ? shopName(o.shopId) : null} />;
  if (!fixes) return null;
  const which = <Segments className="md:w-[260px]" label="Which jobs" value={done ? 'done' : 'open'} options={[{ value: 'open', label: q.data ? `Open ${open.length}` : 'Open' }, { value: 'done', label: 'Done' }]} onChange={(v) => set('show', v === 'done' ? 'done' : null)} />;
  const shops = many ? <Chips label="Shop" value={all ? 'all' : 'one'} options={[{ value: 'one', label: shop?.name ?? 'This shop' }, { value: 'all', label: 'All shops' }]} onChange={(v) => set('shop', v === 'all' ? 'all' : null)} /> : null;
  return (
    <Page title="Jobs" actions={phone ? <RoundButton icon={looking || find ? 'close' : 'search'} label={looking || find ? 'Close search' : 'Search'} onClick={() => { if (looking || find) search(''); else setLooking(true); }} /> : <><JobSearch value={find} onSearch={search} className="w-[260px]" />{which}</>}>
      {phone && (looking || find) ? <JobSearch value={find} onSearch={search} autoFocus={looking} /> : null}{phone ? which : null}{shops}
      {done ? <DoneJobs shop={where} all={all} find={find} onClear={() => search('')} />
        : q.isError && !q.data ? <LoadFailed what="your jobs" error={q.error} retry={() => void q.refetch()} />
          : !q.data ? <Loading rows={4} />
            : find && !shown.length ? <NoMatch text="It may be in Done." onClear={() => search('')} />
              : <>
                {q.data.taking ? <OrderAlerts phones={q.data.phones} /> : null}
                {!open.length ? <StateCard icon="build" title="No jobs yet" text={q.data.taking ? 'New orders show here.' : undefined}>{q.data.taking ? null : <Button look="primary" onClick={() => nav('/services')}>Open Services</Button>}</StateCard>
                  : phone ? <>
                    <div role="tablist" aria-label="Jobs" className="grid grid-cols-4 gap-1 rounded-card border border-line p-1">{lanes.map((l) => <button key={l.key} type="button" role="tab" aria-selected={l.key === lane.key} onClick={() => set('lane', l.key)} className={cx('flex min-h-14 min-w-0 flex-col items-center justify-center rounded-xl border', l.key === lane.key ? 'border-primary bg-primary/15 text-ink' : 'border-transparent text-muted')}><span className={cx('num text-[18px] font-bold leading-tight', l.key === 'new' && l.jobs.length > 0 && 'text-warning')}>{l.jobs.length}</span><span className="text-[12px] leading-tight">{l.name}</span></button>)}</div>
                    <div role="tabpanel" aria-label={lane.name}>{lane.jobs.length ? <ul className="flex flex-col gap-3">{lane.jobs.map(card)}</ul> : <p className="py-10 text-center text-muted">{lane.empty}</p>}</div></>
                    : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{lanes.map((l) => (
                      <section key={l.key} aria-label={l.name} data-lane={l.key} className={cx('card flex flex-col gap-3 border-t-2 p-3 xl:min-h-[420px]', l.key === 'new' && l.jobs.length ? '!border-t-warning' : '!border-t-primary')}><h2 className="flex items-center gap-2 px-1 !text-[16px]"><Icon name={l.icon} className={l.key === 'new' ? 'text-warning' : 'text-primary'} size={20} />{l.name}<span className="ml-auto"><Badge look={l.key === 'new' && l.jobs.length ? 'low' : 'plain'}>{l.jobs.length}</Badge></span></h2>
                        {l.jobs.length ? <ul className="flex flex-col gap-3">{l.jobs.map(card)}</ul> : <p className="px-1 py-4 text-[14px] text-muted">{l.empty}</p>}</section>))}</div>}
              </>}
    </Page>
  );
}

function DoneJobs({ shop, all, find, onClear }: { shop: string | null; all: boolean; find: string; onClear: () => void }) {
  const { isManager, shopName } = useBusiness(); const q = useDoneJobs(shop, find); const rows = pages(q.data, (x) => x.orders);
  if (q.isError && !q.data) return <LoadFailed what="your jobs" error={q.error} retry={() => void q.refetch()} />;
  const byDay: { day: string; jobs: Job[] }[] = []; for (const o of rows) { const d = isoDay(o.endedAt ?? o.movedAt); const last = byDay[byDay.length - 1]; if (last?.day === d) last.jobs.push(o); else byDay.push({ day: d, jobs: [o] }); }
  return (
    <>
      {isManager && !find ? <Totals shop={shop} /> : null}
      {!q.data ? <Loading rows={4} /> : !rows.length ? (find ? <NoMatch onClear={onClear} /> : <StateCard icon="check_circle" title="No finished jobs yet" />)
        : byDay.map((g) => <section key={g.day} aria-label={g.day} className="flex flex-col gap-2"><h2 className="!text-[15px] text-muted">{g.day === isoDay() ? 'Today' : g.day === addDays(isoDay(), -1) ? 'Yesterday' : day(g.jobs[0].endedAt ?? g.jobs[0].movedAt, g.day.slice(0, 4) !== isoDay().slice(0, 4))}</h2>
          <ul className="card">{g.jobs.map((o) => { const chip = chipOf(o)!; return <li key={o.id} className="border-b border-line last:border-0"><Link to={`/jobs/${o.id}`} data-job={o.state} className="flex min-h-16 items-center gap-3 px-3 py-2.5 hover:bg-raised"><IconTile name={jobIcon(o)} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{carName(o.car)}</span><span className="block break-words text-[13px] text-muted">{[wantsOf(o), all ? shopName(o.shopId) : null].filter(Boolean).join(', ')}</span></span><span className="flex shrink-0 flex-col items-end gap-1">{o.bill === null ? null : <span className="num font-semibold">{money(o.bill)}</span>}<Badge look={chip.look}>{chip.text}</Badge></span></Link></li>; })}</ul></section>)}
      <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
    </>
  );
}
type Range = 'week' | 'month' | 'dates';
function Totals({ shop }: { shop: string | null }) {
  const today = isoDay(); const [r, setR] = useState<Range>('week'); const [from, setFrom] = useState(addDays(today, -29)); const [to, setTo] = useState(today);
  const span = r === 'week' ? { from: weekOf(today).from, to: today } : r === 'month' ? { from: `${today.slice(0, 7)}-01`, to: today } : { from, to }; const bad = !span.from || !span.to || span.from > span.to ? 'Pick the first day, then the last.' : span.to > addDays(span.from, 366) ? 'A year at most.' : null;
  const q = useJobTotals(shop, bad ? null : span); const d = q.data; const tile = (label: string, v: ReactNode, look = '') => <div className="card flex flex-col gap-1 p-4"><span className={cx('num text-[22px] font-bold leading-tight', look)}>{v}</span><span className="text-[13px] text-muted">{label}</span></div>;
  return (
    <section aria-label="Totals" className="flex flex-col gap-3">
      <Chips label="When" value={r} options={[{ value: 'week', label: 'This week' }, { value: 'month', label: 'This month' }, { value: 'dates', label: 'Pick dates' }]} onChange={(v) => { if (v) setR(v); }} />
      {r === 'dates' ? <div className="grid grid-cols-2 gap-3 md:w-[420px]"><label className="text-[13px] text-muted">From<input type="date" className="field mt-1" max={today} value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-[13px] text-muted">To<input type="date" className="field mt-1" max={today} value={to} onChange={(e) => setTo(e.target.value)} /></label></div> : null}
      {bad ? <p role="alert" className="text-[13px] text-danger">{bad}</p> : q.isError && !d ? <LoadFailed what="the totals" error={q.error} retry={() => void q.refetch()} /> : <div className="grid grid-cols-2 gap-3 md:grid-cols-3">{tile('Jobs done', d ? d.jobs : '…')}{tile('Bills', d ? money(d.bills) : '…')}{d?.notPaid ? tile('Not paid', money(d.notPaid), 'text-danger') : null}</div>}
    </section>
  );
}

function Line({ done }: { done: number }) {
  return <ol aria-label={STOPS[done - 1] ? `${STOPS[done - 1]}, step ${done} of 4` : 'Finished'} className="flex pt-1">{STOPS.map((s, n) => { const past = n + 1 < done; const now = n + 1 === done; return (
    <li key={s} className={cx('relative flex flex-1 flex-col items-center gap-1.5 text-center text-[12px] md:text-[13px]', now ? 'font-semibold text-primary' : past ? 'text-ink' : 'text-muted', n > 0 && 'before:absolute before:right-1/2 before:top-[13px] before:h-0.5 before:w-full before:content-[""]', n > 0 && (n < done ? 'before:bg-primary' : 'before:bg-line'))}>
      <span className={cx('relative z-[1] grid h-7 w-7 place-items-center rounded-full border-2', past ? 'border-primary bg-primary text-on-primary' : now ? 'border-primary bg-canvas shadow-[var(--app-shadow-glow)]' : 'border-line bg-canvas')}>{past ? <Icon name="check" size={18} /> : <span className={cx('h-2 w-2 rounded-full', now ? 'bg-primary' : 'bg-control')} />}</span>{s}</li>); })}</ol>;
}

/** P6 */
export function JobPage() { const { id = '' } = useParams(); return <OneJob key={id} id={id} />; }
function OneJob({ id }: { id: string }) {
  const q = useJob(id); const o = q.data?.order; const back = { to: '/jobs', label: 'Jobs' };
  if (!o) return <Page title="Job" back={back}>{q.isError ? <LoadFailed what="this job" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />}</Page>;
  return <TheJob o={o} back={back} />;
}
function TheJob({ o, back }: { o: Job; back: { to: string; label: string } }) {
  const phone = usePhone(); const now = useNow(); const { open } = useActions(); const nav = useNavigate(); const { business, canSave, isManager, openShops, shopName } = useBusiness(); const online = useOnline();
  const yes = useQuickStep(o.id, 'yes', 'Booked. The customer was told'); const start = useQuickStep(o.id, 'start', 'Work started'); const time_ = useQuickStep(o.id, 'time', 'The customer was told'); const notReady = useQuickStep(o.id, 'not-ready', 'Back to working'); const gone = useQuickStep(o.id, 'didnt-come', "Marked: didn't come");
  const isNew = o.state === 'asked' && minutesLeft(o, now) > 0; const up = o.state === 'asked' && !isNew; const stops = stopsDone(o); const chip = up ? { look: 'out' as const, text: 'Not answered in time' } : chipOf(o); const asksTime = o.state === 'accepted' && o.offer?.by === 'customer' ? o.offer.at : null; const agreed = o.jobs.length > 0;
  const to = o.phone ? phoneNumber(o.phone) : null; const prices = () => nav(`/jobs/${o.id}/prices`); const jobs = agreedJobs(o); const swapped = o.jobs.filter((j) => j.replaced); const no = (o.lists ?? []).filter((l) => l.state === 'answered').flatMap((l) => l.jobs.filter((j) => j.answer === 'no').map((j) => j.words)); const ended = stops === null && !isNew && o.state !== 'offered';
  const ready = <Button key="r" look="primary" icon="check" disabled={!online} onClick={() => open({ do: 'job-ready', id: o.id })}>Car is ready</Button>;
  const buttons: ReactNode[] = isNew ? [<Button key="y" look="primary" icon="check" busy={yes.busy} disabled={!canSave} onClick={() => void yes.run({})}>Yes, {shortTime(o.comeAt)}</Button>, <Button key="t" icon="schedule" disabled={!canSave || yes.busy} onClick={() => open({ do: 'job-time', id: o.id })}>Another time</Button>, <Button key="n" icon="close" disabled={!canSave || yes.busy} onClick={() => open({ do: 'job-no', id: o.id })}>No</Button>]
    : asksTime ? [<Button key="y" look="primary" icon="check" busy={time_.busy} disabled={!canSave} onClick={() => void time_.run({ yes: true, offer: asksTime })}>Yes, {shortTime(asksTime)}</Button>, <Button key="k" busy={time_.busy} disabled={!canSave} onClick={() => void time_.run({ yes: false, offer: asksTime })}>Keep {shortTime(o.comeAt)}</Button>]
      : o.state === 'accepted' ? [<Button key="h" look="primary" icon="directions_car" disabled={!canSave} onClick={() => open({ do: 'job-in', id: o.id })}>Car is here</Button>]
        // Paused by Roam: the car that's here can still go home.
        : o.state === 'at_shop' && business.status === 'suspended' ? [ready]
        : o.state === 'at_shop' ? (o.pricesOpen ? [<Button key="p" look="primary" icon="sell" onClick={prices}>See the prices</Button>, agreed ? <Button key="s" icon="build" busy={start.busy} disabled={!canSave} onClick={() => void start.run({})}>Start work</Button> : null]
          : agreed && !o.problem && !o.wants.length ? [<Button key="s" look="primary" icon="build" busy={start.busy} disabled={!canSave} onClick={() => void start.run({})}>Start work</Button>, <Button key="p" icon="sell" disabled={!canSave} onClick={prices}>Add prices</Button>]
            : [<Button key="p" look="primary" icon="sell" disabled={!canSave} onClick={prices}>Send prices</Button>, agreed ? <Button key="s" icon="build" busy={start.busy} disabled={!canSave} onClick={() => void start.run({})}>Start work</Button> : <Button key="r" icon="check" disabled={!online} onClick={() => open({ do: 'job-ready', id: o.id })}>Car is ready</Button>])
          : o.state === 'working' ? [ready, <Button key="p" icon="sell" disabled={!canSave && !o.pricesOpen} onClick={prices}>{o.pricesOpen ? 'See the prices' : 'Add prices'}</Button>]
            : o.state === 'ready' ? [<Button key="p" look="primary" icon="payments" disabled={!online} onClick={() => open({ do: 'job-paid', id: o.id })}>Paid and collected</Button>] : [];
  const some = buttons.filter(Boolean); const bottom = !some.length ? undefined : phone ? <div className="flex flex-wrap gap-3 *:min-w-[calc(50%-6px)] *:flex-1">{isNew || asksTime ? <><div className="flex !min-w-full *:flex-1">{some[0]}</div>{some.slice(1)}</> : some}</div> : <><span className="flex gap-3">{some.slice(1).reverse()}</span>{some[0]}</>;
  const menu = <Menu items={[
    o.state === 'accepted' && !o.offer && { label: 'Another time', icon: 'schedule', disabled: !canSave, onPick: () => open({ do: 'job-time', id: o.id }) },
    o.state === 'accepted' && o.late && { label: "Didn't come", icon: 'person_off', disabled: !canSave || gone.busy, onPick: () => void gone.run({}) },
    o.state === 'ready' && { label: 'Not ready yet', icon: 'undo', disabled: !canSave || notReady.busy, onPick: () => void notReady.run({}) },
    o.state === 'accepted' && isManager && { label: 'Cancel job', icon: 'event_busy', danger: true, disabled: !canSave, onPick: () => open({ do: 'job-cancel', id: o.id }) },
  ]} />;
  const contact = to ? <div className="flex gap-3 *:flex-1 md:*:flex-none"><a href={`tel:+${to}`} className="btn btn-secondary"><Icon name="call" /><span>Call</span></a><a href={orderLink(`Hi, this is ${business.name} about your ${carName(o.car)}.`, o.phone!)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary"><Icon name="chat" /><span>WhatsApp</span></a></div> : null;
  const why = [...NO, ...CANCEL].find((x) => x.reason === o.reason)?.name;
  return (
    <Page title={isNew ? 'New job' : `Order ${orderNo(o.code)}`} note={isNew ? `Order ${orderNo(o.code)}` : null} back={back} menu={menu} bottom={bottom} bar>
      <section aria-label="The car" data-job={o.state} className={cx('card card-hero flex flex-col gap-4 p-4 md:p-6', isNew && '!border-warning/70')}>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3"><div className="min-w-0 flex-1 basis-[180px]"><h2 className="break-words !text-[22px] leading-tight md:!text-[26px]">{carName(o.car)}</h2><p className="mt-1 text-[15px] text-muted">{[sizeName(o.car.size), o.customer ? `for ${o.customer}` : null].filter(Boolean).join(', ')}</p>{openShops.length > 1 ? <p className="text-[13px] text-muted">{shopName(o.shopId)}</p> : null}</div>
          {o.plate ? <Plate big>{o.plate}</Plate> : null}{isNew ? <Left o={o} now={now} size={phone ? 76 : 88} /> : null}{phone ? null : contact}</div>
        {isNew || o.state === 'offered' || o.state === 'accepted' ? <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-raised px-4 py-2"><Icon name="calendar_today" className="text-primary" /><span className="num text-[18px] font-semibold">{atTime(o.comeAt)}</span>{chip && !isNew ? <Badge look={chip.look}>{chip.text}</Badge> : null}</div> : null}
        {o.offer ? <p className="flex items-center gap-2 text-[15px]"><Icon name="schedule" className="text-warning" size={20} />{o.offer.by === 'shop' ? 'You offered' : 'They asked for'} {midTime(o.offer.at)}</p> : null}
        {stops === null ? null : <Line done={stops} />}{(o.state === 'at_shop' || o.state === 'working') && o.pricesOpen ? <Badge look="low">Waiting for their OK</Badge> : null}
        {ended || up ? <div className="flex flex-wrap items-center gap-2">{chip ? <Badge look={chip.look}>{chip.text}</Badge> : null}{why ? <span className="text-[14px] text-muted">{why}</span> : null}</div> : null}
      </section>
      {phone ? contact : null}
      <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3 xl:gap-6">
        {jobs.length || o.wants.length || o.fee !== null ? <section aria-label={o.bill !== null ? 'The bill' : isNew ? 'What they want' : 'Agreed'} className="card flex flex-col gap-1 p-4 md:p-6"><h2 className="mb-1 !text-[17px]">{o.bill !== null ? 'The bill' : isNew || o.state === 'offered' ? 'What they want' : 'Agreed'}</h2>
          <ul>{jobs.map((j) => <li key={j.id} data-line={j.kind} className="flex min-h-14 items-center gap-3 border-b border-line py-2 last:border-0"><IconTile name={serviceIcon(j.kind)} /><span className="min-w-0 flex-1"><span className={cx('block break-words font-medium', j.done === 'no' && 'text-muted line-through')}>{j.words}</span>{j.done === 'no' ? <Badge>{NOT_DONE.find((x) => x.value === j.why)?.label ?? 'Not done'}</Badge> : <span className="block break-words text-[13px] text-muted">{[PARTS.find((x) => x.value === j.parts && x.value !== 'none')?.label, j.note].filter(Boolean).join('. ')}</span>}</span>{j.done === 'no' ? null : <span className="num font-semibold">{fee(j.billed ?? j.price)}</span>}</li>)}
            {o.wants.map((w) => <li key={w.kind} data-line={w.kind} className="flex min-h-14 items-center gap-3 border-b border-line py-2 last:border-0"><IconTile name={serviceIcon(w.kind)} /><span className="min-w-0 flex-1 break-words font-medium">{w.name}</span><Badge look="cyan">Look first</Badge></li>)}
            {o.fee === null ? null : <li className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2"><span className="flex flex-wrap items-center gap-2">Checking fee{o.feeTaken === false ? <Badge look="ok">Off, you fixed it</Badge> : o.feeOff && o.bill === null ? <Badge>Off if you fix it</Badge> : null}</span><span className="num font-semibold">{fee(o.feeTaken === false ? 0 : o.fee)}</span></li>}</ul>
          <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-3"><span className="font-semibold">{o.bill !== null ? 'Bill' : 'Total'}</span><span className="num text-[24px] font-bold leading-tight">{money(o.bill ?? o.agreed)}</span></div>
          {o.paid ? <p className="text-right text-[14px] text-muted">{PAID.find((x) => x.how === o.paid)?.name}</p> : null}
          {no.length ? <p className="text-[13px] text-muted">They said no to: {no.join(', ')}</p> : null}
          {swapped.length ? <p className="text-[13px] text-muted">Swapped: {swapped.map((j) => j.words).join(', ')}</p> : null}</section> : null}
        {o.problem ? <section aria-label="The problem" className="card flex flex-col gap-3 p-4 md:p-6"><h2 className="!text-[17px]">The problem</h2><span className="flex items-center gap-3"><IconTile name={areaOf(o.problem.area).icon} /><span className="font-medium">{areaOf(o.problem.area).name}</span></span>{o.problem.words ? <p className="whitespace-pre-line [overflow-wrap:anywhere]">{o.problem.words}</p> : null}{o.photos?.length ? <ul aria-label="Their photos" className="flex flex-wrap gap-3">{o.photos.map((p, n) => <li key={p.id}><button type="button" aria-label={`See photo ${n + 1}`} onClick={() => open({ do: 'job-photos', id: o.id, at: n })}><Thumb src={p.small} /></button></li>)}</ul> : null}{o.problem.canDrive === null ? null : <Badge look={o.problem.canDrive ? 'ok' : 'out'} icon="directions_car">{o.problem.canDrive ? 'Can drive' : "Can't drive"}</Badge>}</section> : null}
        {o.events?.length ? <section aria-label="So far" className="card flex flex-col gap-3 p-4 md:p-6"><h2 className="!text-[17px]">So far</h2><ol className="flex flex-col">{o.events.map((e, n) => <li key={n} className={cx('relative flex gap-3 pb-3 last:pb-0', n < o.events!.length - 1 && 'after:absolute after:bottom-0 after:left-[5px] after:top-5 after:w-px after:bg-line after:content-[""]')}><span className={cx('mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full', n === o.events!.length - 1 ? 'bg-primary' : 'bg-control')} /><span className="min-w-0"><span className="block break-words text-[15px]">{eventWords(e)}</span><span className="block text-[13px] text-muted">{isoDay(e.at) === isoDay() ? time(e.at) : dayTime(e.at)}</span></span></li>)}</ol>
          {o.odometer !== null || o.phone ? <p className="border-t border-line pt-3 text-[14px] text-muted">{[o.phone ? niceNumber(o.phone) : null, o.odometer !== null ? `${o.odometer.toLocaleString('en-US')} km` : null].filter(Boolean).join(', ')}</p> : null}</section> : null}
      </div>
      {phone && some.length > 2 ? <div aria-hidden="true" className="h-12" /> : null}
    </Page>
  );
}

/** P4: what a garage has to do now, on top of Home. */
export function GarageToday() {
  const phone = usePhone(); const { shop } = useBusiness(); const q = useJobs(shop?.id ?? null); const now = useNow(); const nav = useNavigate();
  if (!q.data) return q.isError ? <LoadFailed what="your jobs" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />;
  const all = stillOpen(q.data.orders, now); const fresh = inLane(all, 'new'); const today = inLane(all, 'coming').filter((o) => o.state === 'accepted' && isoDay(o.comeAt) <= isoDay()); const here = inLane(all, 'here'); const next = inLane(all, 'coming').filter((o) => o.state === 'accepted').slice(0, phone ? 3 : 6); const asking = all.filter((o) => o.offer?.by === 'customer');
  const tile = (label: string, n: number, icon: string, to: string, look = 'text-primary') => <Link to={to} data-tile={label} className="card flex min-h-[116px] flex-col justify-between gap-2 p-4 hover:border-primary"><Icon name={icon} className={look} size={24} /><span><span className="num block text-[28px] font-bold leading-none">{n}</span><span className="mt-1.5 block text-[13px] text-muted">{label}</span></span></Link>;
  return (
    <>
      {q.data.taking ? <OrderAlerts phones={q.data.phones} /> : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-6">
        <section aria-label="New" className={cx('card flex flex-col gap-2 p-4 md:p-6', fresh.length > 0 && 'card-hero !border-warning/70')}>
          <h2 className="flex items-center gap-2 !text-[18px]"><Icon name="hourglass_top" className={fresh.length ? 'text-warning' : 'text-muted'} />New{fresh.length ? <Badge look="low">{fresh.length}</Badge> : null}</h2>
          {fresh.length ? <ul>{fresh.slice(0, 5).map((o) => <NewRow key={o.id} o={o} now={now} phone={phone} />)}</ul> : <p className="py-2 text-muted">No new orders</p>}
          {fresh.length > 5 ? <Button onClick={() => nav('/jobs?lane=new')}>See all {fresh.length}</Button> : null}
        </section>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-2 lg:gap-4">{tile('Coming today', today.length, 'calendar_today', '/jobs?lane=coming')}{tile('At the shop', here.length, 'build', '/jobs?lane=here')}{tile('Waiting for their OK', all.filter((o) => o.pricesOpen || o.state === 'offered' || o.offer?.by === 'shop').length, 'hourglass_top', '/jobs', 'text-warning')}{tile('Ready', inLane(all, 'ready').length, 'check_circle', '/jobs?lane=ready')}</div>
      </div>
      {asking.length ? <section aria-label="Wants a new time" className="card !border-warning/60 p-4"><ul>{asking.map((o) => <li key={o.id}><Link to={`/jobs/${o.id}`} className="flex min-h-12 items-center gap-3 hover:text-primary"><Icon name="schedule" className="text-warning" /><span className="min-w-0 flex-1 break-words"><b className="font-semibold">{carName(o.car)}</b> wants {shortTime(o.offer!.at)}</span><Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul></section> : null}
      {next.length ? <section aria-label="Next" className="card flex flex-col gap-3 p-4 md:p-6"><h2 className="!text-[18px]">Next</h2>
        {phone ? <ul>{next.map((o) => <li key={o.id} className="border-b border-line last:border-0"><Link to={`/jobs/${o.id}`} className="flex min-h-14 items-center gap-3 py-2 hover:text-primary"><IconTile name={jobIcon(o)} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{carName(o.car)}</span><span className="block break-words text-[13px] text-muted">{wantsOf(o)}</span></span><span className="num shrink-0 text-right font-semibold">{isoDay(o.comeAt) === isoDay() ? time(o.comeAt) : shortTime(o.comeAt)}</span></Link></li>)}</ul>
          : <ol className="flex gap-4">{next.map((o, n) => <li key={o.id} className={cx('relative min-w-0 max-w-[260px] flex-1', n < next.length - 1 && 'after:absolute after:left-3 after:right-[-16px] after:top-[5px] after:h-0.5 after:bg-line after:content-[""]')}><Link to={`/jobs/${o.id}`} className="relative flex min-h-11 flex-col gap-1 hover:text-primary"><span className="relative z-[1] h-3 w-3 rounded-full bg-primary shadow-[var(--app-shadow-glow)]" /><span className="num mt-1 font-semibold">{shortTime(o.comeAt).replace(/^./, (c) => c.toUpperCase())}</span><span className="break-words text-[14px]">{carName(o.car)}</span><span className="break-words text-[13px] text-muted">{wantsOf(o)}</span></Link></li>)}</ol>}</section> : null}
    </>
  );
}
/** On its own out here, so it knows it is sending while the page around it is drawn again. */
function NewRow({ o, now: t, phone }: { o: Job; now: number; phone: boolean }) {
  const { canSave } = useBusiness(); const { open } = useActions();
  const yes = useQuickStep(o.id, 'yes', 'Booked. The customer was told'); const name = carName(o.car);
  return (
    <li data-new={o.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3 last:border-0 last:pb-0">
      <Link to={`/jobs/${o.id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 hover:text-primary"><IconTile name={jobIcon(o)} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold md:text-[17px]">{name}</span><span className="block break-words text-[13px] text-muted">{wantsOf(o)}</span><span className="block text-[13px]">{atTime(o.comeAt)}</span></span><Left o={o} now={t} size={56} />{phone ? <Icon name="chevron_right" className="text-muted" /> : null}</Link>
      {phone ? null : <span className="flex gap-2"><Button aria-label={`No to ${name}`} disabled={!canSave || yes.busy} onClick={() => open({ do: 'job-no', id: o.id })}>No</Button><Button aria-label={`Another time for ${name}`} disabled={!canSave || yes.busy} onClick={() => open({ do: 'job-time', id: o.id })}>Another time</Button><Button look="primary" aria-label={`Yes to ${name}`} busy={yes.busy} disabled={!canSave} onClick={() => void yes.run({})}>Yes</Button></span>}
    </li>
  );
}
