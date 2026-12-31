import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { api } from '../lib/api';
import { usePhone } from '../lib/device';
import { count, plural, span } from '../lib/format';
import { usePlugResults } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { PlugResults, Wanted } from '../lib/types';
import { Page } from '../shell/frame';
import { Badge, Button, cx, Icon, IconTile, Notice, PartTile, Switch, Tip } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading, StateCard } from '../ui/states';

const TIP = "Each phone counts once a week. We can't see if the call went through.";
const CARDS = [['look', 'visibility', 'Looked at your shop'], ['call', 'call', 'Tapped Call'], ['whatsapp', 'chat', 'Tapped WhatsApp'], ['directions', 'directions', 'Tapped Directions']] as const;

/** The shop is the one picked for the whole app. A closed shop isn't there to pick, so it's in the address: its old weeks can still be seen. */
function useWhich() {
  const [p, setP] = useSearchParams(); const { business, shop, pickShop } = useBusiness(); const closed = business.shops.filter((s) => s.status === 'closed');
  const put = (next: Record<string, string | null>) => { const n = new URLSearchParams(window.location.search); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); setP(n, { replace: true }); };
  const old = closed.find((s) => s.id === p.get('shop')); const now = old ?? shop ?? closed[0] ?? null;
  // Another shop picked in the top bar: that one shows.
  const was = useRef(shop?.id); useEffect(() => { if (was.current !== shop?.id) { was.current = shop?.id; if (p.get('shop')) put({ shop: null }); } }); // eslint-disable-line react-hooks/exhaustive-deps
  return { now, closed, last: p.get('week') === 'last', setLast: (on: boolean) => put({ week: on ? 'last' : null }), pick: (id: string) => { if (closed.some((s) => s.id === id)) put({ shop: id }); else { was.current = id; put({ shop: null }); pickShop(id); } } };
}

export function RoamPlug() {
  const phone = usePhone(); const { business, sells } = useBusiness(); const { now, closed, last, setLast, pick } = useWhich(); const q = usePlugResults(now?.id ?? null, last); const r = q.data;
  const weeks = <div role="group" aria-label="Week" className="flex shrink-0 rounded-full border border-line bg-raised p-0.5">{[false, true].map((x) => <button key={String(x)} type="button" aria-pressed={last === x} onClick={() => setLast(x)} className={cx('chip whitespace-nowrap', last !== x && '!border-transparent')}>{x ? 'Last week' : 'This week'}</button>)}</div>;
  // A computer has its shop picker in the top bar, which holds only open shops.
  const shops = now && business.shops.length > 1 && (phone || closed.length) ? <Menu label="Shop" items={business.shops.map((s) => ({ label: s.status === 'closed' ? `${s.name} (closed)` : s.name, icon: s.id === now.id ? 'check_circle' : 'circle', onPick: () => pick(s.id) }))}
    trigger={<button type="button" aria-label={`Shop: ${now.name}`} className="chip min-w-0 max-w-[240px]"><Icon name="location_on" size={18} className="text-primary" /><span className="truncate">{now.name}</span><Icon name="expand_more" size={18} /></button>} /> : null;
  const dates = r ? <span className="flex items-center gap-1.5 text-[14px] text-muted">{span(r.from, r.to)}<Tip label="About these numbers">{TIP}</Tip></span> : null;
  return (
    <Page title="Roam Plug" back={phone ? { to: '/more', label: 'More' } : undefined} note={phone ? null : dates} actions={phone ? null : <>{weeks}{shops}</>}>
      {phone ? <div className="flex min-w-0 items-center gap-2">{weeks}{shops}</div> : null}
      {!now ? <StateCard icon="storefront" title="No shops yet" />
        : !r ? q.isError ? <LoadFailed what="your numbers" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={5} />
          : <div className={cx('flex flex-col gap-4 transition-opacity md:gap-6', q.isPlaceholderData && 'opacity-50')} aria-busy={q.isPlaceholderData || undefined}>
            <NotShowing r={r} />
            {phone ? <div className="-mb-1 flex min-h-6">{dates}</div> : null}
            <Numbers r={r} />
            {sells ? <HoldAsks r={r} last={last} /> : null}
            {!last && r.place && !Object.values(r.counts).some(Boolean) ? <ShareShop place={r.place} name={now.name} /> : null}
            {r.refused.length ? <Refused r={r} last={last} /> : null}
            {r.waiting ? <p className="flex items-center gap-2 text-[14px] text-muted"><Icon name="schedule" size={18} />{plural(r.waiting, 'photo')} waiting for Roam's check</p> : null}
            {sells ? <WantedList list={r.wanted} /> : null}
          </div>}
    </Page>
  );
}
function NotShowing({ r }: { r: PlugResults }) {
  const nav = useNavigate(); const { plug } = r;
  if (!r.open) return <Notice icon="lock">This shop is closed. Its old weeks are still here.</Notice>;
  if (plug.state === 'showing') return null;
  const say: Record<string, string> = { off: "This shop isn't on Roam Plug", waiting: 'Roam is checking this shop', no: `Roam said no${plug.why ? `: ${plug.why}` : ''}`, no_pin: 'This shop needs its pin on the map', paused: "This shop isn't showing on Roam Plug" };
  return <Notice look={plug.state === 'no' ? 'out' : 'low'} icon={plug.state === 'waiting' ? 'hourglass_top' : 'visibility_off'} action={<Button onClick={() => nav(`/shops/${r.shopId}`)}>Open shop</Button>}>{say[plug.state]}{plug.shownAs ? <span className="block text-[13px] text-muted">Customers still see “{plug.shownAs}”</span> : null}</Notice>;
}
function Numbers({ r }: { r: PlugResults }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">{CARDS.map(([k, icon, label]) => { const n = r.counts[k]; return (
    <section key={k} aria-label={label} className="card flex min-w-0 flex-col gap-1 p-4 md:gap-3 md:p-6"><Icon name={icon} size={24} className={n ? 'text-primary' : 'text-muted'} /><span><span className={cx('num block text-[26px] font-bold leading-9', !n && 'text-muted')}>{count(n)}</span><span className="block text-[13px] text-muted md:text-[14px]">{label}</span></span></section>); })}</div>;
}
/** Customers asking the shop to hold a part: on or off, and how it went. Plan §16.6. */
function HoldAsks({ r, last }: { r: PlugResults; last: boolean }) {
  const { isOwner, canSave, path } = useBusiness(); const nav = useNavigate(); const toast = useToast(); const set = r.plug.asks; const n = r.asks ?? { asked: 0, yes: 0, missed: 0 };
  // As they set it, until the server's own answer is here.
  const [want, setWant] = useState<boolean | null>(null); useEffect(() => setWant(null), [set?.on]);
  const save = useSave<boolean>((asksOn, key) => api(path(`/shops/${r.shopId}/plug`), { method: 'PUT', key, body: { asksOn } }), (_r, on) => toast(on ? 'Customers can ask again' : "Customers can't ask now"));
  useEffect(() => { if (save.error) { setWant(null); toast(save.error.message, true); } }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!set) return null;
  const on = want ?? set.on; const live = r.open && !last;
  if (!live && !n.asked) return null;
  const stops = [['Asked', n.asked, ''], ['Said yes', n.yes, n.yes ? 'text-success' : ''], ['Not answered', n.missed, n.missed ? 'text-warning' : '']] as const;
  return (
    <section aria-label="Asks to hold" className="card card-hero flex flex-col gap-4 p-4 md:p-6 lg:flex-row lg:items-center lg:gap-8">
      <div className="flex min-h-12 items-center gap-3 lg:w-[380px] lg:shrink-0"><IconTile name="bookmark" /><h2 className="min-w-0 flex-1 !text-[17px]">{live ? 'Customers can ask to hold' : 'Asks to hold'}</h2>{live ? isOwner ? <Switch label="Customers can ask to hold" on={on} disabled={!canSave || save.busy} onChange={(v) => { setWant(v); void save.run(v); }} /> : <Badge look={set.on ? 'ok' : 'plain'}>{set.on ? 'On' : 'Off'}</Badge> : null}</div>
      {live && !set.on && set.offAt ? <Notice icon="hourglass_top">It turned off by itself: 3 in a row got no answer.</Notice> : live && set.on && !set.hours ? <Notice icon="schedule" action={<Button onClick={() => nav(`/shops/${r.shopId}`)}>Open shop</Button>}>Add your opening hours, so customers can ask.</Notice> : null}
      <dl className="relative grid flex-1 grid-cols-3 text-center"><span aria-hidden="true" className="absolute left-[16.6%] right-[16.6%] top-[7px] h-px bg-primary/60" />{stops.map(([label, value, tone]) => <div key={label} className="relative flex flex-col items-center"><span aria-hidden="true" className="mb-2 h-3.5 w-3.5 rounded-full border-2 border-primary bg-canvas" /><dd className={cx('num order-2 text-[24px] font-bold leading-8', tone || (!value && 'text-muted'))}>{count(value)}</dd><dt className="order-3 text-[13px] text-muted">{label}</dt></div>)}</dl>
    </section>
  );
}
function ShareShop({ place, name }: { place: string; name: string }) {
  const toast = useToast(); const url = `https://roamplug.app/open/places/${encodeURIComponent(place)}`;
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: name, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (e) { if ((e as Error)?.name !== 'AbortError') toast(`Copy this link: ${url}`, true); }
  };
  return <section className="card flex flex-col items-center gap-4 p-5 text-center md:flex-row md:p-6 md:text-left"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-primary text-primary"><Icon name="share" size={24} /></span><h2 className="flex-1">Share your shop to get the first visits</h2><Button look="primary" icon="share" className="w-full md:w-auto" onClick={() => void share()}>Share</Button></section>;
}
function Refused({ r, last }: { r: PlugResults; last: boolean }) {
  const { open } = useActions(); const n = r.refused.length;
  return <button type="button" onClick={() => open({ do: 'plug-refused', shop: r.shopId, last })} className="card flex min-h-16 items-center gap-3 !border-warning/60 p-3 text-left hover:!border-warning md:px-6 md:py-4"><span className="badge-low grid h-11 w-11 shrink-0 place-items-center rounded-xl border"><Icon name="photo_camera" size={22} /></span><span className="flex-1 font-medium">{n >= 100 ? '100 or more photos need' : `${plural(n, 'photo')} ${n === 1 ? 'needs' : 'need'}`} another picture</span><Icon name="chevron_right" className="text-warning" /></button>;
}
export function RefusedSheet({ shop, last, onClose }: { shop: string; last: boolean; onClose: () => void }) {
  const q = usePlugResults(shop, last); const { open } = useActions(); const list = q.data?.refused ?? []; const row = 'card flex min-h-[72px] w-full items-center gap-3 p-3 text-left hover:border-primary';
  const body = (name: string, small: string, why: string | null): ReactNode => <><PartTile name={name} photo={{ key: small, example: false }} className="!h-14 !w-14" /><span className="min-w-0 flex-1"><span className="block break-words font-medium">{name}</span><span className="block break-words text-[13px] text-danger">{why}</span></span><Icon name="chevron_right" className="text-muted" /></>;
  return (
    <Sheet title="Photos Roam said no to" icon="photo_camera" onClose={onClose}>
      <p className="text-[14px] text-muted">Delete each one and add another.</p>
      {q.data ? list.length ? <ul className="flex flex-col gap-2.5 pb-2">{list.map((x) => <li key={x.photoId + x.itemId}>{x.itemId ? <button type="button" className={row} onClick={() => open({ do: 'photos', item: x.itemId!, photo: x.photoId })}>{body(x.name ?? 'Part', x.small, x.why)}</button> : <Link to={`/shops/${shop}`} className={row}>{body('Shop front', x.small, x.why)}</Link>}</li>)}</ul> : <p className="py-4 text-center">None left</p>
        : q.isError ? <LoadFailed what="these photos" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}
    </Sheet>
  );
}

const have = <Badge look="cyan">You have this</Badge>; const carOf = (w: Wanted) => [w.make, w.model].filter(Boolean).join(' '); const partOf = (w: Wanted) => [w.maker, w.number].filter(Boolean).join(' · ');
function WantedList({ list }: { list: Wanted[] }) {
  const phone = usePhone(); const th = 'whitespace-nowrap px-2 py-3 text-left text-[12px] font-medium text-muted first:pl-0 last:pr-0'; const td = 'px-2 py-3 first:pl-0 last:pr-0';
  const title = <div className="flex items-baseline justify-between gap-3 max-md:flex-col max-md:gap-0"><h2>Wanted, but no shop had it</h2><span className="text-[13px] text-muted">Last 30 days</span></div>;
  if (!list.length) return <section aria-label="Wanted" className="flex flex-col gap-3">{title}<p className="card flex min-h-14 items-center gap-3 px-4 text-muted"><Icon name="search" />Nothing yet</p></section>;
  if (phone) return <section aria-label="Wanted" className="flex flex-col gap-3">{title}<ul className="card">{list.map((w) => <li key={w.key} className="flex min-h-[72px] items-center gap-3 border-b border-line px-3 py-3 last:border-0"><PartTile name={w.name} /><span className="min-w-0 flex-1"><span className="block break-words font-medium">{w.name}</span>{partOf(w) ? <span className="num block break-words text-[13px] text-muted">{partOf(w)}</span> : null}{carOf(w) || w.have ? <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">{carOf(w)}{w.have ? have : null}</span> : null}</span><span className="shrink-0 text-right"><span className="num block text-[17px] font-bold">{count(w.count)}</span><span className="block text-[12px] text-muted">{w.count === 1 ? 'search' : 'searches'}</span></span></li>)}</ul></section>;
  return (
    <section aria-label="Wanted" className="card flex flex-col gap-2 p-6">{title}
      <table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Part</th><th className={th}>Car</th><th className={cx(th, '!text-right')}>Searches</th></tr></thead>
        <tbody>{list.map((w) => <tr key={w.key} className="border-b border-line last:border-0"><td className={td}><span className="flex items-center gap-3"><PartTile name={w.name} /><span className="min-w-0"><span className="flex flex-wrap items-center gap-2.5 font-medium">{w.name}{w.have ? have : null}</span>{partOf(w) ? <span className="num block text-[13px] text-muted">{partOf(w)}</span> : null}</span></span></td><td className={cx(td, 'text-muted')}>{carOf(w) || '—'}</td><td className={cx(td, 'num text-right font-bold')}>{count(w.count)}</td></tr>)}</tbody></table>
    </section>
  );
}
