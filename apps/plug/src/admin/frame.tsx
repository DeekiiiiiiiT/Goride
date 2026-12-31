import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';
import tower from './tower.svg?url';
import { useDelayed, useOnline, usePhone, useTitle } from './lib/device';
import { accessName, count } from './lib/format';
import { pages, useBusinesses, useNeeds, usePeople, type Needs } from './lib/queries';
import { useMe } from './lib/session';
import { Avatar, BizAvatar, cx, Icon, RoundButton, StatusTag, Tag, Thing, type ThingName } from './ui/kit';
import { Sheet } from './ui/overlay';

type Item = { to: string; label: string; line: string; thing: ThingName; badge?: keyof Needs; low?: boolean };
/** The menu, in order. `low`: the group at the foot of the menu. A page is listed once it exists. */
export const MENU: Item[] = [
  { to: '/', label: 'Overview', line: 'dashboard', thing: 'log' },
  { to: '/people', label: 'People', line: 'group', thing: 'people' },
  { to: '/businesses', label: 'Businesses', line: 'storefront', thing: 'business', badge: 'businesses' },
  { to: '/stock', label: 'Find stock', line: 'inventory_2', thing: 'part' },
  { to: '/not-linked', label: 'Not linked', line: 'link_off', thing: 'link', badge: 'unlinked' },
  { to: '/holds', label: 'Holds', line: 'hourglass_top', thing: 'hold' },
  { to: '/orders', label: 'Orders', line: 'receipt_long', thing: 'order' },
  { to: '/complaints', label: 'Complaints', line: 'warning', thing: 'warning', badge: 'complaints' },
  { to: '/wanted', label: 'Wanted', line: 'target', thing: 'wanted' },
  { to: '/messages', label: 'Messages', line: 'campaign', thing: 'message' },
  { to: '/health', label: 'Health', line: 'monitor_heart', thing: 'health', badge: 'health', low: true },
  { to: '/log', label: 'Log', line: 'receipt_long', thing: 'log', low: true },
  { to: '/staff', label: 'Staff', line: 'badge', thing: 'staff', low: true },
  { to: '/settings', label: 'Settings', line: 'settings', thing: 'settings', low: true },
];
/** The phone's bottom bar. Everything else is under More. */
const BAR = ['/', '/people', '/businesses', '/wanted'];
export const UNDER_MORE = MENU.filter((m) => !BAR.includes(m.to));
/** Businesses counts new ones and the ones asking to do more. */
const waitingAt = (needs?: Needs, badge?: keyof Needs) => (!needs || !badge ? 0 : (needs[badge] ?? 0) + (badge === 'businesses' ? needs.sections ?? 0 : 0));
export const more = (n: number) => (n > 999 ? '999+' : count(n));

type Row = { key: string; thing: ThingName; text: string; to: string };
export function needRows(n?: Needs, /** The one thing that isn't working, by name. */ ill?: string): Row[] {
  if (!n) return [];
  const row = (k: keyof Needs, thing: ThingName, one: string, many: string, to: string) => (n[k] ? [{ key: k, thing, text: `${more(n[k])} ${n[k] === 1 ? one : many}`, to }] : []);
  return [...row('complaints', 'warning', 'complaint to look at', 'complaints to look at', '/complaints'), ...row('businesses', 'business', 'business to approve', 'businesses to approve', '/businesses'), ...row('sections', 'wrench', 'business asking to do more', 'businesses asking to do more', '/businesses?asking=1'), ...row('shops', 'shop', 'shop to check', 'shops to check', '/check/shops'), ...row('photos', 'photo', 'photo to check', 'photos to check', '/check/photos'), ...row('unlinked', 'link', 'part not linked', 'parts not linked', '/not-linked'), ...row('health', 'health', 'thing not working', 'things not working', '/health').map((r) => (ill && n.health === 1 ? { ...r, text: ill } : r))];
}
export function NeedList({ rows, failed, loading, go }: { rows: Row[]; failed?: boolean; loading?: boolean; go?: () => void }) {
  if (loading) return <span role="status" aria-label="Loading" className="skeleton my-3 block h-14" />;
  if (!rows.length) return <p className="flex items-center gap-3 py-3 font-semibold">{failed ? <><Icon name="cloud_off" size={24} className="text-muted" />Couldn't load</> : <><span className="h-4 w-4 rounded-full bg-[#1fa463] shadow-[0_0_0_5px_rgba(31,164,99,0.2)]" />All clear</>}</p>;
  return <ul>{rows.map((r) => <li key={r.key} className="border-t border-line first:border-0"><Link to={r.to} onClick={go} className="group flex min-h-[72px] items-center gap-3 py-2"><Thing name={r.thing} /><span className="min-w-0 flex-1 font-semibold">{r.text}</span><span className="btn btn-secondary !min-h-11">Open</span></Link></li>)}</ul>;
}
function Bell() {
  const phone = usePhone(); const q = useNeeds(); const rows = needRows(q.data); const [on, setOn] = useState(false); const label = rows.length ? `Needs you: ${rows.length}` : 'Needs you'; const failed = q.isError && !q.data;
  const inside = <span className="relative grid place-items-center"><Icon name="notifications" size={24} />{rows.length ? <span className={phone ? 'num absolute -right-3.5 -top-3 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-[12px] font-extrabold text-deep' : 'absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface bg-signal'}>{phone ? rows.length : ''}</span> : null}</span>;
  const look = 'btn btn-round btn-secondary !border-transparent';
  if (phone) return <><button type="button" aria-label={label} className={look} onClick={() => setOn(true)}>{inside}</button>{on ? <Sheet title="Needs you" icon="notifications" onClose={() => setOn(false)}><NeedList rows={rows} failed={failed} go={() => setOn(false)} /></Sheet> : null}</>;
  return <Popover.Root open={on} onOpenChange={setOn}><Popover.Trigger asChild><button type="button" aria-label={label} title={label} className={look}>{inside}</button></Popover.Trigger>
    <Popover.Portal><Popover.Content align="end" sideOffset={8} collisionPadding={16} className="fade-in z-[60] w-[400px] rounded-[20px] border border-line bg-surface px-5 py-3 shadow-[var(--app-shadow-raised)]"><h2 className="py-2">Needs you</h2><NeedList rows={rows} failed={failed} go={() => setOn(false)} /></Popover.Content></Popover.Portal></Popover.Root>;
}

/** The search at the top: people, businesses by name or area, and the words as a part. A search for a person is kept in the log, so it waits until they stop typing. */
function TopSearch() {
  const nav = useNavigate(); const loc = useLocation(); const [text, setText] = useState(''); const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null); const q = useDelayed(text.trim(), 250); const on = open && text.trim().length >= 2;
  const found = useBusinesses({ q, limit: 5 }, on && q.length >= 2); const rows = q === text.trim() ? pages(found.data, (p) => p.businesses).slice(0, 5) : [];
  const who = useDelayed(text.trim(), 700); const people = usePeople({ q: who, limit: 3 }, on && who.length >= 3); const met = who === text.trim() ? pages(people.data, (p) => p.people).slice(0, 3) : [];
  useEffect(() => { setText(''); setOpen(false); }, [loc.pathname]);
  const part = `/stock?q=${encodeURIComponent(text.trim())}&all=1`; const row = 'flex min-h-14 items-center gap-3 rounded-2xl px-3 py-2 hover:bg-raised focus-visible:bg-raised';
  const step = (by: number) => { const all = [...(box.current?.querySelectorAll<HTMLElement>('input, a') ?? [])]; const i = all.indexOf(document.activeElement as HTMLElement); all[Math.min(all.length - 1, Math.max(0, i + by))]?.focus(); };
  return (
    <div ref={box} role="search" className="relative w-full max-w-[460px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); } else if (on && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); } }}>
      <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
      <input type="search" autoComplete="off" aria-label="Search people, businesses and parts" placeholder="Search people, businesses and parts" value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && on) { e.preventDefault(); nav(rows.length ? `/businesses/${rows[0].id}` : met.length ? `/people/${met[0].id}` : part); } }} className="field !min-h-11 !rounded-full !pl-11" />
      {on ? <div className="fade-in absolute inset-x-0 top-[calc(100%+8px)] z-[60] rounded-[20px] border border-line bg-surface p-2 shadow-[var(--app-shadow-raised)]">
        {rows.map((b) => <Link key={b.id} to={`/businesses/${b.id}`} className={row}><BizAvatar name={b.name} size={36} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{b.name}</span><span className="block text-[14px] text-muted">{b.parish}</span></span><StatusTag status={b.status} /></Link>)}
        {met.map((x) => <Link key={x.id} to={`/people/${x.id}`} className={row}><Avatar name={x.name} size={36} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x.name}</span><span className="block truncate text-[14px] text-muted">{x.email}</span></span>{x.state === 'suspended' ? <Tag look="out" icon="block">Suspended</Tag> : null}</Link>)}
        {found.isError || people.isError ? <p className="px-3 py-3 text-[14px] text-danger">Couldn't look for {found.isError && people.isError ? 'people and businesses' : found.isError ? 'businesses' : 'people'}</p> : null}
        <Link to={part} className={row}><Thing name="part" size={36} /><span className="min-w-0 flex-1 truncate font-semibold">Find “{text.trim()}” in stock</span></Link>
      </div> : null}
    </div>
  );
}

const Logo = ({ size = 40 }: { size?: number }) => <img src={tower} alt="" width={size} height={size} draggable={false} />;
function SideMenu() {
  const { me } = useMe(); const needs = useNeeds().data;
  const group = (items: Item[]) => (
    <div className="relative flex flex-col gap-1 before:absolute before:bottom-6 before:left-[19px] before:top-6 before:w-[3px] before:rounded-full before:bg-signal before:content-[''] max-lg:before:hidden">{items.map((m) => { const n = waitingAt(needs, m.badge); return (
      <NavLink key={m.to} to={m.to} end={m.to === '/'} className={({ isActive }) => cx('relative flex min-h-12 items-center gap-3 rounded-full pl-3 pr-3 text-[15px] font-semibold focus-visible:outline-signal max-lg:min-h-16 max-lg:flex-col max-lg:justify-center max-lg:gap-1 max-lg:rounded-2xl max-lg:px-1 max-lg:text-[12px]', isActive ? 'bg-signal text-deep' : 'text-white hover:bg-white/10')}>
        {({ isActive }) => <><span className={cx('grid h-[17px] w-[17px] shrink-0 place-items-center rounded-full border-[3px] max-lg:hidden', isActive ? 'border-deep bg-deep' : 'border-white bg-wall')} /><Icon name={m.line} size={22} fill={isActive} /><span className="min-w-0 flex-1 max-lg:flex-none max-lg:text-center max-lg:leading-tight">{m.label}</span>{n ? <span className={cx('num grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[13px] font-extrabold max-lg:absolute max-lg:right-1 max-lg:top-1 max-lg:h-5 max-lg:min-w-5 max-lg:text-[11px]', isActive ? 'bg-deep text-signal' : 'bg-signal text-deep')}><span className="sr-only">, waiting: </span>{more(n)}</span> : null}</>}
      </NavLink>); })}</div>
  );
  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-24 flex-col gap-6 overflow-y-auto bg-[linear-gradient(180deg,#1f1b63,#2a248c)] px-2 pb-4 pt-5 lg:w-[248px] lg:px-4">
      <Link to="/" className="flex min-h-12 items-center gap-3 rounded-xl px-1 text-white focus-visible:outline-signal max-lg:justify-center"><Logo /><span className="font-heading text-[19px] font-extrabold leading-tight max-lg:sr-only">Roam Plug Admin</span></Link>
      <nav aria-label="Menu" className="flex flex-1 flex-col gap-6">{group(MENU.filter((m) => !m.low))}<div className="mt-auto">{group(MENU.filter((m) => m.low))}</div></nav>
      <NavLink to="/account" className={({ isActive }) => cx('flex min-h-14 items-center gap-3 rounded-2xl px-2 font-semibold text-white focus-visible:outline-signal max-lg:justify-center', isActive ? 'bg-white/15' : 'hover:bg-white/10')}><Avatar name={me.name} size={40} look="signal" /><span className="min-w-0 truncate max-lg:sr-only">{me.name}</span></NavLink>
    </aside>
  );
}
const Offline = () => (useOnline() ? null : <span role="status"><Tag look="low" icon="wifi_off">Offline</Tag></span>);

/** One page. `main`: it has a place in the phone's bottom bar. `back`: opened from another page. `foot`: the phone's fixed button at the bottom; on a bigger screen it sits beside the title. */
export function Page({ title, back, main, lead, tag, actions, phoneActions, foot, children }: { title: string; back?: string; main?: boolean; /** Before the title. */ lead?: ReactNode; /** After the title. */ tag?: ReactNode; actions?: ReactNode; phoneActions?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  useTitle(title); const phone = usePhone(); const nav = useNavigate(); const goBack = () => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(back!, { replace: true }));
  if (phone) return (
    <div className={cx('min-h-dvh', main ? 'pb-[calc(88px+var(--safe-b))]' : foot ? 'pb-[calc(96px+var(--safe-b))]' : 'pb-[calc(24px+var(--safe-b))]')}>
      <header className="sticky top-0 z-30 flex min-h-16 items-center gap-2 bg-canvas px-4 pb-2 pt-[max(8px,var(--safe-t))]">{back ? <RoundButton icon="arrow_back" label="Back" onClick={goBack} className="!border-transparent" /> : null}<h1 className="min-w-0 flex-1 truncate !text-[22px]">{title}</h1><Offline />{phoneActions}{main ? <Bell /> : null}</header>
      <main className="flex flex-col gap-4 px-4 pt-2">{tag ? <div className="flex flex-wrap gap-2">{tag}</div> : null}{children}</main>
      {main ? <TabBar /> : foot ? <div className="pb-safe fixed inset-x-0 bottom-0 z-30 flex gap-3 border-t border-line bg-surface px-4 pt-3 *:flex-1">{foot}</div> : null}
    </div>
  );
  return (
    <div className="min-h-dvh pl-24 lg:pl-[248px]"><SideMenu />
      <header className="sticky top-0 z-30 flex min-h-[72px] items-center justify-between gap-4 bg-canvas/95 px-6 backdrop-blur-md lg:px-8"><TopSearch /><span className="flex items-center gap-3"><Offline /><Bell /></span></header>
      <main className="mx-auto flex w-full max-w-[1184px] flex-col gap-6 px-6 pb-12 pt-2 lg:px-8">
        <div className="flex min-h-12 flex-wrap items-center gap-3">{back ? <RoundButton icon="arrow_back" label="Back" onClick={goBack} /> : null}{lead}<h1 className="min-w-0">{title}</h1>{tag}<span className="ml-auto flex flex-wrap items-center gap-3">{actions}{foot}</span></div>
        {children}
      </main>
    </div>
  );
}
function TabBar() {
  const needs = useNeeds().data; const items = [...BAR.map((to) => MENU.find((m) => m.to === to)!), { to: '/more', label: 'More', line: 'grid_view', badge: undefined }];
  return <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface px-2 pb-[max(8px,var(--safe-b))] pt-2">{items.map((t) => { const n = waitingAt(needs, t.badge); return <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => cx('relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[12px] font-semibold', isActive ? 'bg-signal text-deep' : 'text-muted')}>{({ isActive }) => <><Icon name={t.line} size={24} fill={isActive} />{t.label}{n && !isActive ? <span className="num absolute right-[calc(50%-26px)] top-1 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-[11px] font-extrabold text-deep">{more(n)}</span> : null}</>}</NavLink>; })}</nav>;
}

/** Signed-out pages and the second step: the indigo wall with its transit lines, and one ticket. */
export function Wall({ title, picture, wide, children, big }: { title: string; picture: ReactNode; wide?: boolean; big?: boolean; children: ReactNode }) {
  useTitle(title);
  const line = (d: string, colour: string) => <path d={d} fill="none" stroke={colour} strokeWidth="7" strokeLinecap="round" opacity="0.75" />; const stop = (x: number, y: number, c: string) => <circle key={`${x}${y}`} cx={x} cy={y} r="9" fill="#fff" stroke={c} strokeWidth="4" />;
  return (
    <div className="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-wall px-4 py-[max(24px,var(--safe-t))]">
      <svg aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 -z-10 h-full w-full">{line('M-20 260 C 260 420 420 480 700 470 S 1180 170 1470 210', '#ffd21f')}{line('M-20 640 C 240 560 380 300 640 260 S 1080 560 1470 610', '#6fc3f5')}{line('M80 -20 C 160 260 420 420 520 620 S 980 860 1470 700', '#f08bc0')}{[[180, 358], [1110, 268]].map(([x, y]) => stop(x, y, '#ffd21f'))}{[[330, 446], [1180, 548]].map(([x, y]) => stop(x, y, '#6fc3f5'))}{[[228, 226], [1000, 792]].map(([x, y]) => stop(x, y, '#f08bc0'))}</svg>
      <main className={cx('ticket notched rise w-full', wide ? 'max-w-[540px]' : 'max-w-[460px]')}>
        <header className={cx('ticket-strip flex items-center gap-3 px-5 py-5 md:px-7', big && 'flex-col text-center')}>{picture}<h1 className="min-w-0 !text-[24px] text-white">{title}</h1></header>
        <div className="flex flex-col gap-4 px-5 py-6 md:px-7">{children}</div>
      </main>
    </div>
  );
}
export const Tower = () => <Logo size={44} />;
export function MoreTiles() {
  const { me } = useMe(); const needs = useNeeds().data;
  return <Page title="More" main><ul className="grid grid-cols-2 gap-3">{UNDER_MORE.map((m) => { const n = waitingAt(needs, m.badge); return <li key={m.to}><Link to={m.to} className="card relative flex min-h-[124px] flex-col items-center justify-center gap-2.5 p-3 font-semibold"><Thing name={m.thing} size={56} />{m.label}{n ? <span className="absolute right-3 top-3"><Tag look="signal">{more(n)}</Tag></span> : null}</Link></li>; })}</ul>
    <Link to="/account" className="card flex min-h-[72px] items-center gap-3 px-4 py-3"><Avatar name={me.name} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{me.name}</span><span className="block text-[14px] text-muted">{accessName[me.access!]}</span></span><Icon name="chevron_right" className="text-muted" /></Link></Page>;
}
/** The words while the first answer is on its way. */
export const Opening = () => <div className="grid min-h-dvh place-items-center bg-wall"><div role="status" aria-label="Loading" className="flex flex-col items-center gap-5"><Logo size={64} /><span className="h-1.5 w-32 overflow-hidden rounded-full bg-white/15"><span className="block h-full w-full rounded-full [animation:shine_1.4s_linear_infinite] bg-[linear-gradient(90deg,transparent_25%,#ffd21f_50%,transparent_75%)] bg-[length:200%_100%]" /></span></div></div>;
