import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useDelayed, useOnline, usePhone, useTitle } from '../lib/device';
import { addDays, clock, conditionName, count, day, dayTime, initials, isoDay, money, PARISHES, partTypeName, plural, statusBadge, statusName, weekOf } from '../lib/format';
import { pages } from '../lib/queries';
import { rememberNext } from '../lib/auth';
import { useSave, useSession } from '../lib/session';
import type { BusinessStatus, CatalogPart, Condition, Hours, Me, PartType, ShopPlug } from '../lib/types';
import { BoltTile, RailLink } from '../shell/frame';
import { Badge, Button, Chips, cx, Icon, IconTile, Notice, PartTile, Ring, RoundButton, Row, Switch, TextField } from '../ui/kit';
import { ShopMap } from '../ui/map';
import { Menu, Sheet, useToast, type MenuItem } from '../ui/overlay';
import { CarPicker, emptyPicker, PartPicker, type PickedCar } from '../ui/partPicker';
import { DAYS } from '../ui/shopForm';
import { LoadFailed, Loading, LoadMore, NoMatch, StateCard } from '../ui/states';
import { AccountCards } from '../screens/business';
import { SecondStep } from './mfa';
import { BusinessPhotos, PhotosToCheck, usePhotosToCheck, waitingText } from './photoCheck';
import { useSheet } from './sheet';
import { ShopCheck, useToCheck } from './shopCheck';
import { PlugBadge } from '../ui/plug';

const TABS = [{ to: '/admin', end: true, icon: 'storefront', label: 'Businesses' }, { to: '/admin/stock', icon: 'travel_explore', label: 'Find stock' }, { to: '/admin/unlinked', icon: 'link_off', label: 'Not linked' }, { to: '/admin/log', icon: 'list', label: 'Log' }];
export function Admin({ me }: { me: Me }) {
  const nav = useNavigate(); const { signOut } = useSession();
  if (!me.roamRole) return <div className="glow grid min-h-dvh place-items-center"><StateCard icon="lock" title="Roam staff only" text={`Signed in as ${me.email}`}><Button look="primary" icon="logout" onClick={() => void signOut().then(() => rememberNext('/admin'))}>Use another account</Button><Button onClick={() => nav('/')}>Go to Home</Button></StateCard></div>;
  if (!me.secondStep) return <SecondStep />;
  const canAct = me.roamRole !== 'platform_analyst';
  return (
    <Routes>
      <Route index element={<Businesses me={me} canAct={canAct} />} /><Route path="businesses/:id" element={<BusinessView me={me} canAct={canAct} />} /><Route path="stock" element={<FindStock me={me} />} />
      <Route path="unlinked" element={<Unlinked me={me} canAct={canAct} />} /><Route path="log" element={<Log me={me} />} />
      <Route path="account" element={<AdminPage me={me} title="My account" back="/admin"><div className="flex max-w-[880px] flex-col gap-4"><AccountCards me={me} businesses={me.businesses.length ? <Button icon="storefront" className="md:w-fit" onClick={() => nav('/')}>Your businesses</Button> : null} /></div></AdminPage>} />
      <Route path="*" element={<AdminPage me={me} title="Not found"><StateCard icon="search" title="We couldn't find that page"><Button onClick={() => nav('/admin')}>Go to Businesses</Button></StateCard></AdminPage>} />
    </Routes>
  );
}
function AdminPage({ me, title, note, actions, back, children }: { me: Me; title: string; note?: ReactNode; actions?: ReactNode; back?: string; children: ReactNode }) {
  useTitle(`${title} · Admin`); const phone = usePhone(); const nav = useNavigate(); const online = useOnline(); const goBack = () => (window.history.state?.idx > 0 ? nav(-1) : nav(back!, { replace: true }));
  const avatar = <Link to="/admin/account" aria-label="My account" title="My account" className="num grid h-12 w-12 shrink-0 place-items-center rounded-full border border-control bg-raised text-[13px] font-bold text-primary md:h-11 md:w-11">{initials(me.name)}</Link>;
  const offline = online ? null : <Notice icon="wifi_off">You're offline. Changes need a connection.</Notice>;
  if (phone) return (
    <div className="glow min-h-dvh"><header className="sticky top-0 z-30 flex min-h-16 items-center gap-3 border-b border-line bg-canvas/95 px-4 pb-2 pt-[max(8px,var(--safe-t))] backdrop-blur-md">{back ? <RoundButton icon="arrow_back" label="Back" onClick={goBack} /> : <BoltTile size={36} />}<h1 className="min-w-0 flex-1 truncate !text-[18px]">{title}</h1><Badge look="link">Admin</Badge>{avatar}</header>
      <main className="flex flex-col gap-4 px-4 pb-28 pt-4">{offline}{note || actions ? <div className="flex flex-wrap items-center gap-2">{note}{actions}</div> : null}{children}</main>
      <nav aria-label="Admin" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-canvas/95 px-2 pb-[var(--safe-b)] backdrop-blur-md">{TABS.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cx('flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-2 text-[11px]', isActive ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted')}><Icon name={t.icon} size={24} />{t.label}</NavLink>)}</nav></div>
  );
  return (
    <div className="glow min-h-dvh pl-[84px]">
      <aside className="fixed inset-y-0 left-0 z-40 flex w-[84px] flex-col items-center gap-3 border-r border-line bg-canvas/95 px-2 pb-[max(16px,var(--safe-b))] pt-[max(16px,var(--safe-t))]"><Link to="/admin" aria-label="Roam Plug Admin" className="grid h-11 w-11 place-items-center"><BoltTile /></Link><Badge look="link">Admin</Badge><nav aria-label="Admin" className="flex w-full flex-col gap-2 pt-2">{TABS.map((t) => <RailLink key={t.to} {...t} />)}</nav></aside>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-canvas/95 px-6 pb-3 pt-[max(12px,var(--safe-t))] backdrop-blur-md"><FindBusiness />{avatar}</header>
      <main className="mx-auto flex w-full max-w-[1360px] flex-col gap-6 p-6">{offline}{back ? <div><Button icon="arrow_back" onClick={goBack}>Businesses</Button></div> : null}<div className="flex min-h-11 flex-wrap items-center gap-3"><h1>{title}</h1>{note}<span className="ml-auto flex gap-3">{actions}</span></div>{children}</main>
    </div>
  );
}
function useFilters() {
  const [p, setP] = useSearchParams();
  return [p, (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true }); }] as const;
}
function SearchBox({ label, value, onValue, focus }: { /** Typing on another page opened this one: the cursor goes back in. */ focus?: boolean; label: string; value: string; onValue: (v: string) => void }) {
  const [q, setQ] = useState(value); const typed = useDelayed(q, 300); const last = useRef(value); const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus && box.current) { box.current.focus(); box.current.setSelectionRange(value.length, value.length); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (typed !== last.current) { last.current = typed; onValue(typed.trim()); } }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (value !== last.current.trim()) { last.current = value; setQ(value); } }, [value]);
  return <div role="search" className="relative w-full max-w-[420px]"><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input ref={box} type="search" aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-11 md:!min-h-11" /></div>;
}
function FindBusiness() { const nav = useNavigate(); const loc = useLocation(); const [p, put] = useFilters(); const here = loc.pathname === '/admin'; return <SearchBox label="Search businesses" focus={!!(loc.state as { search?: boolean } | null)?.search} value={here ? p.get('q') ?? '' : ''} onValue={(q) => (here ? put({ q: q || null }) : q ? nav(`/admin${qs({ q })}`, { state: { search: true } }) : undefined)} />; }
const Pick = ({ label, items, on }: { label: string; items: MenuItem[]; on: boolean }) => <Menu label={label} items={items} trigger={<button type="button" className={cx('chip', on && 'on')}><span className="truncate">{label}</span><Icon name="expand_more" size={18} /></button>} />;
const choice = (label: string, on: boolean, onPick: () => void): MenuItem => ({ label, icon: on ? 'check_circle' : 'circle', onPick });
const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-3 first:pl-5 last:pr-5';

// ─── Businesses ──────────────────────────────────────────────────────────────
type Biz = { id: string; name: string; parish: string; status: BusinessStatus; signedUpAt: string; shops: number; items: number; cleanup?: Cleanup | null };
/** Closed businesses: when everything of theirs goes, or went. */
type Cleanup = { deletesOn: string | null; deleting: boolean; stuck: boolean; deletedAt: string | null };
const cleanupLine = (c?: Cleanup | null) => (!c ? null : c.deletedAt ? `Deleted ${day(c.deletedAt)}` : c.stuck ? "Deleting didn't finish" : c.deleting ? 'Being deleted' : c.deletesOn ? `Will be deleted ${day(c.deletesOn)}` : null);
type BizPage = { businesses: Biz[]; next: { afterName: string; afterId: string } | null; counts: Record<BusinessStatus, number> };
const useBusinesses = (f: { status?: string; q?: string; limit?: number }) => useInfiniteQuery({ queryKey: ['admin', 'businesses', f], initialPageParam: null as BizPage['next'], queryFn: ({ signal, pageParam }) => api<BizPage>(`/admin/businesses${qs({ ...f, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next });
const STATUSES: BusinessStatus[] = ['waiting', 'approved', 'suspended', 'closed'];
function Businesses({ me, canAct }: { me: Me; canAct: boolean }) {
  const [p, put] = useFilters(); const phone = usePhone(); const nav = useNavigate(); const status = STATUSES.find((s) => s === p.get('status')) ?? 'waiting'; const checking = p.get('status') === 'check'; const photos = p.get('status') === 'photos'; const check = useToCheck(); const toSee = usePhotosToCheck();
  const chip = useRef<HTMLButtonElement>(null); const q = p.get('q') ?? '';
  const list = useBusinesses({ status, q: q || undefined }); const rows = pages(list.data, (x) => x.businesses); const counts = list.data?.pages[0].counts;
  // The numbers make the tabs before it wider when they come.
  useEffect(() => { if (photos) chip.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [photos, !!counts, !!check.data, !!toSee.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <AdminPage me={me} title="Businesses">
      {phone && !checking && !photos ? <SearchBox label="Search businesses" value={q} onValue={(v) => put({ q: v || null })} /> : null}
      <div role="group" aria-label="Status" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 py-1.5 md:mx-0 md:px-0">{STATUSES.map((s) => <button key={s} type="button" className="chip" aria-pressed={!checking && !photos && status === s} onClick={() => put({ status: s === 'waiting' ? null : s })}>{statusName[s]}{counts ? <span className="num font-bold">{count(counts[s] ?? 0)}</span> : null}</button>)}<button type="button" className="chip" aria-pressed={checking} onClick={() => put({ status: 'check', q: null })}>Shops to check{check.data ? <span className="num font-bold">{check.data.shops.length > 99 ? '100+' : check.data.shops.length}</span> : null}</button><button type="button" className="chip" ref={chip} aria-pressed={photos} onClick={() => put({ status: 'photos', q: null })}>Photos to check{toSee.data ? <span className="num font-bold">{waitingText(toSee.data.waiting)}</span> : null}</button></div>
      {photos ? <PhotosToCheck canAct={canAct} /> : checking ? check.isPending ? <Loading rows={3} /> : !check.data ? <LoadFailed what="the shops" error={check.error} retry={() => void check.refetch()} /> : !check.data.shops.length ? <StateCard icon="verified_user" title="No shops to check" /> : <div className="grid items-start gap-4 lg:grid-cols-2">{check.data.shops.map((s) => <ShopCheck key={s.shopId + s.seen} s={s} canAct={canAct} />)}</div>
        : list.isPending ? <Loading rows={4} /> : list.isError && !rows.length ? <LoadFailed what="the businesses" error={list.error} retry={() => void list.refetch()} /> : !rows.length ? q ? <NoMatch onClear={() => put({ q: null })} text="Try another name or parish, or another tab." /> : <StateCard icon="storefront" title={status === 'waiting' ? 'Nobody is waiting' : 'None here'} />
        : phone ? <ul className="flex flex-col gap-2.5">{rows.map((b) => <li key={b.id}><Link to={`/admin/businesses/${b.id}`} className="card flex min-h-[72px] items-center gap-3 p-3"><IconTile name="storefront" /><span className="min-w-0 flex-1"><span className="block font-semibold">{b.name}</span><span className="block text-[13px] text-muted">{[b.parish, plural(b.shops, 'shop'), plural(b.items, 'item')].join(' · ')}</span><span className={cx('block text-[13px]', b.cleanup?.stuck ? 'text-danger' : 'text-muted')}>{cleanupLine(b.cleanup) ?? `Signed up ${day(b.signedUpAt)}`}</span></span><Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul>
          : <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Business</th><th className={th}>Parish</th><th className={th}>Shops</th><th className={th}>Items</th><th className={th}>Signed up</th><th className={th} /></tr></thead><tbody>{rows.map((b) => <tr key={b.id} onClick={() => nav(`/admin/businesses/${b.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-raised"><td className={td}><Link to={`/admin/businesses/${b.id}`} onClick={(e) => e.stopPropagation()} className="flex min-h-11 items-center font-semibold hover:text-primary">{b.name}</Link>{cleanupLine(b.cleanup) ? <span className={cx('block pb-2 text-[12px]', b.cleanup!.stuck ? 'text-danger' : 'text-muted')}>{cleanupLine(b.cleanup)}</span> : null}</td><td className={td}>{b.parish}</td><td className={cx(td, 'num')}>{count(b.shops)}</td><td className={cx(td, 'num')}>{count(b.items)}</td><td className={td}>{day(b.signedUpAt)}</td><td className={cx(td, 'text-right')}><Icon name="chevron_right" className="text-muted" /></td></tr>)}</tbody></table></div>}
      <LoadMore more={!checking && !photos && !!list.hasNextPage && rows.length > 0} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
    </AdminPage>
  );
}
type BizFull = { cleanup?: Cleanup | null; id: string; name: string; phone: string | null; parish: string; status: BusinessStatus; statusReason: string | null; signedUpAt: string; approvedAt: string | null; closedAt: string | null; staff: number; sections: Record<string, boolean>; shops: { id: string; name: string; address: string | null; parish: string; phone: string | null; hours: Hours; lat: number | null; lng: number | null; status: string; plug?: ShopPlug }[]; stock: { items: number; low: number; out: number; notLinked: number; faulty: number } };
function BusinessView({ me, canAct }: { me: Me; canAct: boolean }) {
  const { id } = useParams(); const nav = useNavigate(); const toast = useToast(); const online = useOnline(); const { sheet, open, close } = useSheet();
  const q = useQuery({ queryKey: ['admin', 'business', id], queryFn: ({ signal }) => api<BizFull>(`/admin/businesses/${encodeURIComponent(id!)}`, { signal }) }); const b = q.data; const check = useToCheck(id);
  const approve = useSave<void>((_a, key) => api(`/admin/businesses/${id}/approve`, { method: 'POST', key, body: {} }), () => toast('Approved'));
  if (!b) return <AdminPage me={me} title="Business" back="/admin">{q.isError ? <LoadFailed what="this business" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />}</AdminPage>;
  const gone = !!b.cleanup?.deletedAt || !!b.cleanup?.deleting; const said = cleanupLine(b.cleanup);
  const ring = (label: string, n: number, colour: 'ok' | 'low' | 'out' | 'link') => <span className="flex flex-col items-center gap-2 text-[12px] text-muted"><Ring value={n} share={b.stock.items ? n / b.stock.items : 0} colour={colour} size={60} />{label}</span>;
  return (
    <AdminPage me={me} title={b.name} back="/admin" note={<span className={`badge ${statusBadge[b.status]}`}>{statusName[b.status]}</span>}>
      {b.statusReason ? <Notice look={b.status === 'suspended' ? 'out' : 'cyan'} icon={b.status === 'suspended' ? 'pause_circle' : undefined}>{b.statusReason}</Notice> : null}
      {said ? <Notice look={b.cleanup!.stuck ? 'out' : 'cyan'} icon="delete">{said}</Notice> : null}
      <div className="grid items-start gap-4 lg:grid-cols-[2fr_3fr]">
        <section className="card p-4 md:p-6"><h2 className="mb-1">Details</h2><dl><Row label="Phone">{b.phone ?? '—'}</Row><Row label="Parish">{b.parish}</Row><Row label="Signed up">{day(b.signedUpAt)}</Row>{b.approvedAt ? <Row label="Approved">{day(b.approvedAt)}</Row> : null}{b.closedAt ? <Row label="Closed">{day(b.closedAt)}</Row> : null}{gone ? null : <><Row label="Staff">{plural(b.staff, 'person', 'people')}</Row><Row label="Auto parts"><Badge look="cyan">{b.sections.auto_parts === false ? 'Off' : 'On'}</Badge></Row></>}</dl></section>
        {gone ? null : <section className="card flex flex-col gap-4 p-4 md:p-6"><h2>Shops</h2>{b.shops.map((s) => { const wait = check.data?.shops.find((x) => x.shopId === s.id); return <div key={s.id} className="flex flex-col gap-3 border-t border-line pt-4 first-of-type:border-0 first-of-type:pt-0"><div><p className="font-semibold">{s.name}{s.status === 'closed' ? ' · Closed' : ''}</p>{s.status === 'open' && s.plug ? <p className="my-1"><PlugBadge plug={s.plug} short /></p> : null}<p className="text-[13px] text-muted">{[s.address, s.parish, s.phone].filter(Boolean).join(' · ')}</p><p className="text-[13px] text-muted">{hoursLine(s.hours)}</p></div>{wait && b.status === 'approved' ? <ShopCheck key={wait.seen} s={wait} canAct={canAct} inside /> : s.lat && s.lng ? <ShopMap lat={s.lat} lng={s.lng} height={170} zoom={wait?.near.length ? 18 : 15} others={wait?.near.map((n) => ({ lat: n.lat, lng: n.lng, name: n.name }))} label={`Map of ${s.name}`} /> : null}</div>; })}</section>}
      </div>
      {gone ? null : <section className="card p-4 md:p-6"><h2 className="mb-4">Stock</h2><div className="grid grid-cols-4 gap-2 md:max-w-[560px]">{ring('Items', b.stock.items, 'ok')}{ring('Low', b.stock.low, 'low')}{ring('Out', b.stock.out, 'out')}{ring('Not linked', b.stock.notLinked, 'link')}</div></section>}
      {gone || b.status === 'waiting' ? null : <BusinessPhotos business={b.id} canAct={canAct} />}
      {approve.error ? <Notice look="out">{approve.error.message}</Notice> : null}
      <div className="flex flex-col gap-3 md:flex-row">
        {canAct && b.status === 'waiting' ? <Button look="primary" icon="verified_user" busy={approve.busy} disabled={!online} onClick={() => void approve.run()}>Approve</Button> : null}
        {canAct && !gone && (b.status === 'suspended' || b.status === 'closed') ? <Button look="primary" icon="refresh" disabled={!online} onClick={() => open('reopen')}>Reopen</Button> : null}
        {canAct && (b.status === 'waiting' || b.status === 'approved') ? <Button look="danger" icon="pause_circle" disabled={!online} onClick={() => open('suspend')}>Suspend</Button> : null}
        {gone ? null : <Button icon="inventory_2" onClick={() => nav(`/admin/stock${qs({ business: b.id, all: '1' })}`)}>View stock</Button>}
      </div>
      {canAct && !gone && (sheet === 'suspend' || sheet === 'reopen') ? <Reason b={b} act={sheet} onClose={close} /> : null}
    </AdminPage>
  );
}
function hoursLine(h: Hours | null): string {
  const groups: { from: string; to: string; v: string }[] = [];
  for (const [d, label] of DAYS) { const x = h?.[d]; const v = x ? `${clock(x[0])} – ${clock(x[1])}` : 'Closed'; const last = groups[groups.length - 1]; if (last?.v === v) last.to = label; else groups.push({ from: label, to: label, v }); }
  return h && Object.keys(h).length ? groups.map((g) => `${g.from === g.to ? g.from : `${g.from}–${g.to}`} ${g.v}`).join(', ') : '';
}
function Reason({ b, act, onClose }: { b: BizFull; act: 'suspend' | 'reopen'; onClose: () => void }) {
  const [reason, setReason] = useState(''); const [tried, setTried] = useState(false); const toast = useToast(); const stop = act === 'suspend';
  const save = useSave<void>((_a, key) => api(`/admin/businesses/${b.id}/${act}`, { method: 'POST', key, body: { reason: reason.trim() } }), () => { onClose(); toast(stop ? 'Suspended' : 'Open again'); });
  return <Sheet title={stop ? `Suspend ${b.name}?` : `Reopen ${b.name}?`} icon={stop ? 'pause_circle' : 'refresh'} danger={stop} onClose={onClose} onSubmit={() => { setTried(true); if (reason.trim()) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look={stop ? 'danger' : 'primary'} type="submit" busy={save.busy}>{stop ? 'Suspend business' : 'Reopen business'}</Button></>}>
    <TextField data-autofocus label={stop ? 'Reason (the business sees this)' : 'Reason'} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />{save.error ? <Notice look="out">{save.error.message}</Notice> : null}</Sheet>;
}

// ─── Find stock ──────────────────────────────────────────────────────────────
type Found = { id: string; businessId: string; store: string; shop: string; parish: string; name: string; brand: string | null; partNumber: string | null; condition: Condition; partType: PartType | null; price: number | null; onHand: number; linked: boolean; updatedAt: string };
type FoundPage = { items: Found[]; next: { afterName: string; afterId: string } | null };
const businessName = (list: Biz[], id: string | null) => list.find((b) => b.id === id)?.name;
function FindStock({ me }: { me: Me }) {
  const [p, put] = useFilters(); const phone = usePhone(); const { sheet, open, close } = useSheet(); const byCar = p.get('by') === 'car'; const [car, setCar] = useState<PickedCar | null>(() => { try { return JSON.parse(sessionStorage.getItem('partners-admin-car') ?? 'null'); } catch { return null; } });
  const f = { q: p.get('q') ?? '', parish: PARISHES.find((x) => x === p.get('parish')) ?? null, condition: (['new', 'used', 'rebuilt'] as Condition[]).find((x) => x === p.get('condition')) ?? null, type: (['genuine', 'aftermarket'] as PartType[]).find((x) => x === p.get('type')) ?? null, all: p.get('all') === '1', business: p.get('business') };
  const names = pages(useBusinesses({ limit: 100 }).data, (x) => x.businesses);
  const enabled = !byCar || !!car;
  const query = { q: f.q || undefined, car: byCar ? car?.car.id : undefined, year: byCar ? car?.year ?? undefined : undefined, parish: f.parish, condition: f.condition, partType: f.type, inStock: !f.all, business: f.business };
  const list = useInfiniteQuery({ queryKey: ['admin', 'stock', query], enabled, initialPageParam: null as FoundPage['next'], queryFn: ({ signal, pageParam }) => api<FoundPage>(`/admin/stock${qs({ ...query, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (x) => x.next });
  const rows = pages(list.data, (x) => x.items); const pickCar = (c: PickedCar | null) => { setCar(c); sessionStorage.setItem('partners-admin-car', JSON.stringify(c)); };
  const clear = () => put({ q: null, parish: null, condition: null, type: null, business: null }); const extra = [f.parish, f.condition, f.type].filter(Boolean).length;
  const store = f.business ? <button type="button" className="chip on" aria-label={`Only ${businessName(names, f.business) ?? 'one business'}. Remove`} onClick={() => put({ business: null })}>{businessName(names, f.business) ?? 'One business'}<Icon name="close" size={18} /></button> : null;
  const stockSwitch = <span className="flex items-center gap-1 text-[14px]">In stock only<Switch label="In stock only" on={!f.all} onChange={(on) => put({ all: on ? null : '1' })} /></span>;
  return (
    <AdminPage me={me} title="Find stock">
      <div role="group" aria-label="How to search" className="flex gap-2"><button type="button" className="chip" aria-pressed={!byCar} onClick={() => put({ by: null })}><Icon name="search" size={18} />Search</button><button type="button" className="chip" aria-pressed={byCar} onClick={() => put({ by: 'car' })}><Icon name="directions_car" size={18} />Pick a car</button></div>
      {byCar ? <CarPicker value={car} onPick={pickCar} /> : null}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3"><SearchBox label="Part name or number" value={f.q} onValue={(v) => put({ q: v || null })} />
        {phone ? <Button icon="tune" onClick={() => open('filter')}>{extra ? `Filters · ${extra}` : 'Filters'}</Button> : <><Pick label={f.parish ?? 'Parish'} on={!!f.parish} items={[choice('Any parish', !f.parish, () => put({ parish: null })), ...PARISHES.map((x) => choice(x, f.parish === x, () => put({ parish: x })))]} />
          <Pick label={f.condition ? conditionName[f.condition] : 'Condition'} on={!!f.condition} items={[choice('Any', !f.condition, () => put({ condition: null })), ...(['new', 'used', 'rebuilt'] as Condition[]).map((x) => choice(conditionName[x], f.condition === x, () => put({ condition: x })))]} />
          <Pick label={f.type ? partTypeName[f.type] : 'Genuine / Aftermarket'} on={!!f.type} items={[choice('Any', !f.type, () => put({ type: null })), ...(['genuine', 'aftermarket'] as PartType[]).map((x) => choice(partTypeName[x], f.type === x, () => put({ type: x })))]} /></>}
        {store}<span className="ml-auto">{stockSwitch}</span></div>
      {!enabled ? null : list.isPending ? <Loading rows={5} /> : list.isError && !rows.length ? <LoadFailed what="the stock" error={list.error} retry={() => void list.refetch()} /> : !rows.length ? f.q || extra || f.business ? <NoMatch onClear={clear} text={f.all ? 'Try another name, number or filter.' : 'Try another filter, or turn off In stock only.'} /> : <StateCard icon="inventory_2" title={byCar ? 'No store has parts for this car' : 'No stock yet'} />
        : phone ? <ul className="flex flex-col gap-2.5">{rows.map((i) => <li key={i.id} className="card flex items-start gap-3 p-3"><PartTile name={i.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{i.name}</span><span className="num block text-[13px] text-muted">{[i.brand, i.partNumber].filter(Boolean).join(' · ')}</span><span className="mt-1 block text-[13px]">{i.store}</span><span className="block text-[13px] text-muted">{i.shop}, {i.parish}</span><span className="mt-1.5 flex flex-wrap gap-1.5"><Badge>{conditionName[i.condition]}</Badge>{i.partType ? <Badge>{partTypeName[i.partType]}</Badge> : null}</span><span className="mt-1 block text-[12px] text-muted">Changed {day(i.updatedAt)}</span></span><span className="flex flex-col items-end gap-1"><Badge look={i.onHand ? 'ok' : 'out'}>{count(i.onHand)}</Badge><span className="num font-semibold">{money(i.price)}</span></span></li>)}</ul>
          : <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Part</th><th className={th}>Store</th><th className={th}>Shop</th><th className={cx(th, '!text-right')}>Count</th><th className={cx(th, '!text-right')}>Price</th><th className={th}>Last changed</th></tr></thead><tbody>{rows.map((i) => <tr key={i.id} className="border-b border-line last:border-0"><td className={td}><span className="block font-medium">{i.name}</span><span className="num block text-[13px] text-muted">{[i.brand, i.partNumber].filter(Boolean).join(' · ')}</span><span className="mt-1 flex gap-1"><Badge>{conditionName[i.condition]}</Badge>{i.partType ? <Badge>{partTypeName[i.partType]}</Badge> : null}</span></td><td className={td}>{i.store}</td><td className={td}>{i.shop}<span className="block text-[13px] text-muted">{i.parish}</span></td><td className={cx(td, 'text-right')}><Badge look={i.onHand ? 'ok' : 'out'}>{count(i.onHand)}</Badge></td><td className={cx(td, 'num whitespace-nowrap text-right font-semibold')}>{money(i.price)}</td><td className={cx(td, 'text-muted')}>{day(i.updatedAt)}</td></tr>)}</tbody></table></div>}
      <LoadMore more={enabled && !!list.hasNextPage && rows.length > 0} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
      {sheet === 'filter' ? <FindFilter f={f} put={put} onClose={close} /> : null}
    </AdminPage>
  );
}
function FindFilter({ f, put, onClose }: { f: { parish: string | null; condition: Condition | null; type: PartType | null }; put: (n: Record<string, string | null>) => void; onClose: () => void }) {
  const [v, set] = useState({ parish: f.parish, condition: f.condition, type: f.type });
  return <Sheet title="Filters" icon="tune" onClose={onClose} onSubmit={() => put(v)} footer={<><Button onClick={() => put({ parish: null, condition: null, type: null })}>Clear</Button><Button look="primary" type="submit">Show stock</Button></>}>
    <h3>Condition</h3><Chips label="Condition" clearable value={v.condition} onChange={(condition) => set({ ...v, condition })} options={(['new', 'used', 'rebuilt'] as Condition[]).map((c) => ({ value: c, label: conditionName[c] }))} /><h3>Type</h3><Chips label="Type" clearable value={v.type} onChange={(type) => set({ ...v, type })} options={(['genuine', 'aftermarket'] as PartType[]).map((c) => ({ value: c, label: partTypeName[c] }))} />
    <h3>Parish</h3><Chips label="Parish" clearable value={v.parish} onChange={(parish) => set({ ...v, parish })} options={PARISHES.map((x) => ({ value: x, label: x }))} /></Sheet>;
}

// ─── Not linked to cars ──────────────────────────────────────────────────────
type Loose = { id: string; name: string; brand: string | null; partNumber: string | null; condition: Condition; businessId: string; store: string };
type LoosePage = { items: Loose[]; next: { afterName: string; afterId: string } | null };
function Unlinked({ me, canAct }: { me: Me; canAct: boolean }) {
  const [p, put] = useFilters(); const phone = usePhone(); const { sheet, open, close } = useSheet(); const business = p.get('business'); const q = p.get('q') ?? ''; const names = pages(useBusinesses({ limit: 100 }).data, (x) => x.businesses);
  const list = useInfiniteQuery({ queryKey: ['admin', 'unlinked', business, q], initialPageParam: null as LoosePage['next'], queryFn: ({ signal, pageParam }) => api<LoosePage>(`/admin/unlinked${qs({ q, business, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (x) => x.next }); const rows = pages(list.data, (x) => x.items);
  const [on, setOn] = useState<Loose | null>(null); const pick = (i: Loose) => { if (!canAct) return; setOn(i); if (phone) open('link'); };
  const panel = on ? <LinkPanel key={on.id} item={on} onDone={() => { setOn(null); if (phone) close(); }} onClose={phone ? close : undefined} /> : null;
  const line = (i: Loose) => [i.brand, i.partNumber].filter(Boolean).join(' · ');
  return (
    <AdminPage me={me} title="Not linked to cars">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3"><SearchBox label="Part name or number" value={q} onValue={(v) => put({ q: v || null })} /><Pick label={business ? businessName(names, business) ?? 'One business' : 'All businesses'} on={!!business} items={[choice('All businesses', !business, () => put({ business: null })), ...names.map((b) => choice(b.name, business === b.id, () => put({ business: b.id })))]} /></div>
      <div className={cx('grid items-start gap-6', canAct && !phone && 'lg:grid-cols-[3fr_2fr]')}>
        <div className="flex min-w-0 flex-col gap-4">{list.isPending ? <Loading rows={5} /> : list.isError && !rows.length ? <LoadFailed what="the parts" error={list.error} retry={() => void list.refetch()} /> : !rows.length ? q ? <NoMatch onClear={() => put({ q: null })} /> : <StateCard icon="check_circle" title="Everything is linked" />
          : <ul className="card overflow-hidden">{rows.map((i) => { const body = <><PartTile name={i.name} /><span className="min-w-0 flex-1"><span className="block break-words font-medium">{i.name}</span><span className="num block break-words text-[13px] text-muted">{line(i)}</span><span className="block text-[13px] text-muted">{i.store}</span></span></>; return <li key={i.id} className="border-b border-line last:border-0">{canAct ? <button type="button" aria-pressed={on?.id === i.id} onClick={() => pick(i)} className={cx('flex min-h-[72px] w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-raised md:px-5', on?.id === i.id && 'bg-raised')}>{body}<Badge look="link">Link</Badge></button> : <div className="flex items-center gap-3 px-3 py-2.5 md:px-5">{body}</div>}</li>; })}</ul>}
          <LoadMore more={!!list.hasNextPage && rows.length > 0} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} /></div>
        {canAct && !phone ? <aside className="card sticky top-24 p-6">{panel ?? <p className="py-6 text-center text-muted">Pick a part on the left to link it.</p>}</aside> : null}
      </div>
      {phone && sheet === 'link' ? panel : null}
    </AdminPage>
  );
}
function LinkPanel({ item, onDone, onClose }: { item: Loose; onDone: () => void; onClose?: () => void }) {
  const [state, set] = useState(() => emptyPicker(item.partNumber ?? item.name)); const [part, setPart] = useState<CatalogPart | null>(null); const [off, setOff] = useState<string[]>([]); const toast = useToast(); const online = useOnline();
  const match = useQuery({ queryKey: ['admin', 'match', item.businessId, part?.id], enabled: !!part, queryFn: ({ signal }) => api<{ items: { id: string; name: string; brand: string | null; partNumber: string | null; shop: string }[] }>(`/admin/link${qs({ business: item.businessId, part: part!.id })}`, { signal }) });
  const items = part ? match.data?.items ?? [] : []; const ids = items.filter((i) => !off.includes(i.id)).map((i) => i.id);
  const save = useSave<void, { linked: number }>((_a, key) => api('/admin/link', { method: 'POST', key, body: { businessId: item.businessId, partId: part!.id, itemIds: ids } }), (r) => { toast(`Linked ${plural(r.linked, 'item')}`); onDone(); });
  const go = <Button look="primary" icon="link" type={onClose ? 'submit' : 'button'} className="w-full" busy={save.busy} disabled={!ids.length || !online} onClick={onClose ? undefined : () => void save.run()}>{ids.length ? `Link ${plural(ids.length, 'item')}` : 'Link'}</Button>;
  const body = <>
    <p className="text-[14px] text-muted">{[item.name, item.brand, item.partNumber].filter(Boolean).join(' · ')}</p>
    <PartPicker compact state={state} set={set} chosen={part} onChoose={(x) => { setPart(x); setOff([]); }} />
    {part ? match.isPending ? <Loading rows={2} /> : match.isError ? <LoadFailed what="the matches" error={match.error} retry={() => void match.refetch()} /> : <section className="flex flex-col gap-2"><h3>Matching items in {item.store}</h3>{items.length ? <ul className="card">{items.map((i) => <li key={i.id} className="border-b border-line last:border-0"><label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 text-[14px]"><span className="min-w-0 flex-1 break-words">{i.shop} · {i.name} · <span className="num">{[i.brand, i.partNumber].filter(Boolean).join(' ')}</span></span><input type="checkbox" checked={!off.includes(i.id)} onChange={() => setOff(off.includes(i.id) ? off.filter((x) => x !== i.id) : [...off, i.id])} className="h-6 w-6 shrink-0 accent-[var(--app-primary)]" /></label></li>)}</ul> : <Notice>No items here have this maker and part number.</Notice>}</section> : null}
    {save.error ? <Notice look="out">{save.error.message}</Notice> : null}</>;
  return onClose ? <Sheet title="Link to a part" icon="link" onClose={onClose} onSubmit={() => ids.length && void save.run()} footer={go}>{body}</Sheet> : <div className="flex flex-col gap-4"><h2 className="flex items-center gap-2"><Icon name="link" className="text-primary" />Link to a part</h2>{body}{go}</div>;
}

// ─── Action log ──────────────────────────────────────────────────────────────
type Act = { id: string; at: string; who: string; action: string; reason: string | null; businessId: string | null; business: string | null; item: string | null; part: string | null };
type ActPage = { actions: Act[]; next: { afterAt: string; afterId: string } | null; people: { userId: string; name: string }[] };
const actIcon: Record<string, [string, string]> = { approve: ['verified_user', 'text-success'], suspend: ['pause_circle', 'text-danger'], reopen: ['refresh', 'text-primary'], link: ['link', 'text-accent'], shop_ok: ['location_on', 'text-success'], shop_no: ['close', 'text-danger'], photo_ok: ['photo_camera', 'text-success'], photo_no: ['hide_image', 'text-danger'] };
const actText = (a: Act) => (a.action === 'approve' ? `Approved ${a.business}` : a.action === 'suspend' ? `Suspended ${a.business}` : a.action === 'reopen' ? `Reopened ${a.business}` : a.action === 'shop_ok' ? `Checked a shop of ${a.business}` : a.action === 'shop_no' ? `Said no to a shop of ${a.business}` : a.action === 'photo_ok' || a.action === 'photo_no' ? `Said ${a.action === 'photo_ok' ? 'yes' : 'no'} to a photo of ${a.item ?? 'the shop front'} at ${a.business}` : `Linked ${a.item ?? 'an item'} to ${a.part ?? 'a part'} at ${a.business}`);
function Log({ me }: { me: Me }) {
  const [p, put] = useFilters(); const who = p.get('who'); const week = weekOf(); const last = weekOf(addDays(week.from, -1)); const today = isoDay();
  const ranges = { week: { label: 'This week', ...week }, last: { label: 'Last week', ...last }, month: { label: 'Last 30 days', from: addDays(today, -29), to: today }, all: { label: 'All dates', from: '', to: '' } }; const key = (['week', 'last', 'month', 'all'] as const).find((k) => k === p.get('range')) ?? 'week'; const r = ranges[key];
  const list = useInfiniteQuery({ queryKey: ['admin', 'log', who, r.from, r.to], initialPageParam: null as ActPage['next'], queryFn: ({ signal, pageParam }) => api<ActPage>(`/admin/log${qs({ who, from: r.from, to: r.to, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (x) => x.next }); const rows = pages(list.data, (x) => x.actions); const people = list.data?.pages[0].people ?? [];
  return (
    <AdminPage me={me} title="Action log">
      <div className="flex flex-wrap gap-x-2 gap-y-3"><Pick label={people.find((x) => x.userId === who)?.name ?? 'Person'} on={!!who} items={[choice('Anyone', !who, () => put({ who: null })), ...people.map((x) => choice(x.name, who === x.userId, () => put({ who: x.userId })))]} /><Pick label={r.label} on items={Object.entries(ranges).map(([k, v]) => choice(v.label, key === k, () => put({ range: k === 'week' ? null : k })))} /></div>
      {list.isPending ? <Loading rows={4} /> : list.isError && !rows.length ? <LoadFailed what="the log" error={list.error} retry={() => void list.refetch()} /> : !rows.length ? <StateCard icon="list" title="Nothing in these dates">{key !== 'all' ? <Button onClick={() => put({ range: 'all' })}>See all dates</Button> : null}</StateCard>
        : <ul className="card">{rows.map((a) => { const [icon, colour] = actIcon[a.action] ?? ['info', 'text-muted']; return <li key={a.id} className="flex items-start gap-3 border-b border-line px-4 py-4 last:border-0 md:px-6"><span className="tile grid h-11 w-11 shrink-0 place-items-center"><Icon name={icon} size={22} className={colour} /></span><span className="min-w-0"><span className="block font-medium">{actText(a)}{a.reason ? ` · ${a.reason}` : ''}</span><span className="block text-[13px] text-muted">{a.who} · {dayTime(a.at)}</span></span></li>; })}</ul>}
      <LoadMore more={!!list.hasNextPage && rows.length > 0} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
    </AdminPage>
  );
}
