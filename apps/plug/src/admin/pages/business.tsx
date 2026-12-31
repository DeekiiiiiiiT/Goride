import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { cleanupLine, count, date, hoursLines, KINDS, money, openLine, placeLine } from '../lib/format';
import { kindThing } from '../lib/orders';
import { pages, useBusiness, useLog } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import type { BizFull, BizShop, GarageStep, GarageWork, SectionKey } from '../lib/types';
import { useSheet } from '../lib/url';
import { Page } from '../frame';
import { BizAvatar, Button, cx, Icon, Note, Problem, StatusTag, Tag, TextField, Thing, Tip, type ThingName } from '../ui/kit';
import { ShopMap } from '../ui/map';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { ListState, LoadFailed, Loading, ShowMore, State } from '../ui/states';
import { BusinessPhotos } from './checkPhotos';
import { Timeline } from './log';

type Tab = 'about' | 'shops' | 'services' | 'stock' | 'photos' | 'history';
const TABS: { id: Tab; label: string; icon: string }[] = [{ id: 'about', label: 'About', icon: 'info' }, { id: 'shops', label: 'Shops', icon: 'storefront' }, { id: 'services', label: 'Services', icon: 'build' }, { id: 'stock', label: 'Stock', icon: 'inventory_2' }, { id: 'photos', label: 'Photos', icon: 'photo_library' }, { id: 'history', label: 'History', icon: 'history' }];
export function Business() {
  const { id, tab = 'about' } = useParams(); const nav = useNavigate(); const phone = usePhone(); const online = useOnline(); const { canAct } = useMe(); const { sheet, open, close } = useSheet(); const q = useBusiness(id!); const b = q.data;
  if (!b) return <Page title="Business" back="/businesses">{q.isError ? <LoadFailed what="this business" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />}</Page>;
  // Deleted: only what Roam did to it is left.
  const gone = !!b.cleanup?.deletedAt || !!b.cleanup?.deleting; const tabs = TABS.filter((t) => (gone ? t.id === 'about' || t.id === 'history' : t.id === 'services' ? b.shops.some((s) => s.work) : t.id !== 'stock' || b.sections.auto_parts !== false)); const at = tabs.find((t) => t.id === tab);
  if (!at) return <Navigate to={`/businesses/${b.id}`} replace />;
  const act = canAct && !gone; const stock = `/stock?business=${b.id}&all=1`; const canSuspend = act && (b.status === 'waiting' || b.status === 'approved');
  // A new business: one tap says yes to it and to what it asked for. An open one can ask to do more.
  const asking = KINDS.filter((k) => b.sectionStates[k.id as SectionKey]?.state === 'checking'); const open_ = b.status === 'waiting' || b.status === 'approved'; const name = (k: { name: string }) => (b.status === 'approved' && asking.length > 1 ? ` ${k.name}` : '');
  const first = asking[0]; const okay = b.status === 'waiting' && KINDS.some((k) => b.sectionStates[k.id as SectionKey]?.state === 'on');
  const answers = act && open_ && (first || okay) ? <>{first ? <Button look="danger" disabled={!online} onClick={() => open(`no-${first.id}`)}>Refuse{name(first)}</Button> : null}<Button look="primary" icon="check" disabled={!online} onClick={() => open(b.status === 'waiting' ? 'approve' : `yes-${first.id}`)}>Approve{first ? name(first) : ''}</Button></> : null;
  const said = /^(yes|no)-(auto_parts|mechanics)$/.exec(sheet ?? '');
  const main = at.id === 'stock' ? <Button look="primary" onClick={() => nav(stock)}>See its stock</Button> : at.id !== 'about' ? null : answers ? answers : act && (b.status === 'suspended' || b.status === 'closed') ? <Button look="primary" icon="refresh" disabled={!online} onClick={() => open('reopen')}>Reopen</Button> : null;
  const dots = <Menu items={[canSuspend && { label: 'Suspend', icon: 'block', danger: true, disabled: !online, onPick: () => open('suspend') }]} />;
  return (
    <Page title={b.name} back="/businesses" lead={<BizAvatar name={b.name} size={48} />} tag={<StatusTag status={b.status} />} actions={dots} phoneActions={dots} foot={main}>
      <nav aria-label="About this business" className={cx('no-bar flex gap-2 overflow-x-auto', phone ? '-order-1 -mx-4 px-4 py-1' : 'card w-fit max-w-full !rounded-full p-1.5')}>{tabs.map((t) => <Link key={t.id} to={`/businesses/${b.id}${t.id === 'about' ? '' : `/${t.id}`}`} replace aria-current={at.id === t.id ? 'page' : undefined} ref={(el) => { if (el && phone && at.id === t.id) el.parentElement!.scrollLeft = el.offsetLeft - (el.parentElement!.clientWidth - el.offsetWidth) / 2; }} className={cx('pill', !phone && '!border-transparent')}><Icon name={t.icon} size={20} />{t.label}</Link>)}</nav>
      {at.id === 'about' ? <About b={b} gone={gone} onYes={act && open_ && online ? (k) => open(`yes-${k}`) : undefined} /> : at.id === 'shops' ? <Shops b={b} /> : at.id === 'services' ? <Services b={b} /> : at.id === 'stock' ? <Stock b={b} /> : at.id === 'photos' ? <BusinessPhotos business={b.id} /> : <History id={b.id} />}
      {act && (sheet === 'approve' || sheet === 'suspend' || sheet === 'reopen') ? <Decide b={b} what={sheet} onClose={close} /> : null}
      {act && said && b.sectionStates[said[2] as SectionKey]?.state !== 'off' ? <AnswerSection b={b} yes={said[1] === 'yes'} section={said[2] as SectionKey} onClose={close} /> : null}
    </Page>
  );
}

const SAYS = { on: ['check_circle', 'On', 'font-semibold text-success'], checking: ['schedule', 'Waiting', 'font-semibold'], no: ['block', 'Refused', 'font-semibold text-danger'], off: ['do_not_disturb_on', 'Off', 'text-muted'] } as const;
const STEPS: Record<GarageStep['key'], string> = { map: 'Map', hours: 'Hours', phone: 'Phone', photo: 'Photo', business: 'Business', mechanics: 'Mechanics', services: 'Services', orders: 'Orders' };
const STEP: Record<GarageStep['state'], [string, string, string]> = { done: ['check', 'bg-[#1fa463] text-white', 'done'], waiting: ['schedule', 'bg-signal text-deep', 'waiting'], no: ['close', 'bg-danger text-white', 'refused'], todo: ['', 'border-2 border-line', 'not yet'] };
/** What each garage still needs before it can take an order. The server says how each thing stands. */
function Ready({ b }: { b: BizFull }) {
  const shops = b.shops.filter((s) => s.garage?.length); if (!shops.length) return null;
  return <section aria-label="Ready for orders" className="card p-5 md:p-6"><h2>Ready for orders</h2>{shops.map((s) => <div key={s.id} className="mt-4">{shops.length > 1 ? <h3 className="mb-3 font-semibold">{s.name}</h3> : null}<ol className="grid grid-cols-2 gap-x-3 gap-y-2.5 md:grid-cols-4 md:gap-y-5 xl:flex xl:justify-between">{s.garage!.map((g) => { const [icon, look, word] = STEP[g.state]; return (
    <li key={g.key} data-step={g.key} data-state={g.state} title={g.why ?? undefined} className="flex min-h-8 items-center gap-2.5 md:flex-1 md:flex-col md:text-center"><span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-full md:h-9 md:w-9', look)}>{icon ? <Icon name={icon} size={20} /> : null}</span><span className={cx('text-[15px] md:text-[14px]', g.state === 'todo' ? 'text-muted' : 'font-semibold')}>{STEPS[g.key]}<span className="sr-only">, {word}</span></span></li>); })}</ol></div>)}</section>;
}
function About({ b, gone, onYes }: { b: BizFull; gone: boolean; /** Roam changes a no to a yes. */ onYes?: (k: SectionKey) => void }) {
  const said = cleanupLine(b.cleanup); const row = (icon: string, label: string, value: string | null) => (value ? <div className="flex min-h-16 items-center gap-3 border-t border-line py-2 first:border-0"><Icon name={icon} size={22} className="text-muted" /><dt className="text-muted max-md:hidden">{label}</dt><dd className="min-w-0 font-semibold md:ml-auto md:text-right"><span className="block text-[13px] font-normal text-muted md:hidden" aria-hidden="true">{label}</span>{value}</dd></div> : null);
  const number = (thing: ThingName, n: number, label: string) => <div className="card flex items-center gap-4 p-4 max-md:flex-col max-md:items-start max-md:gap-2 max-md:p-3 md:p-5"><Thing name={thing} size={52} /><span><span className="num block text-[28px] font-extrabold leading-none">{count(n)}</span><span className="text-[14px] text-muted">{n === 1 || label === 'Staff' ? label : `${label}s`}</span></span></div>;
  return (
    <>
      {b.statusReason && (b.status === 'suspended' || b.status === 'closed') ? <Note icon={b.status === 'suspended' ? 'block' : 'info'}><span className="font-semibold">{b.statusReason}</span></Note> : null}
      {said ? b.cleanup!.stuck ? <Problem>{said}</Problem> : <Note icon="delete">{said}</Note> : null}
      <div className={cx('grid items-start gap-4 md:gap-6', !gone && 'lg:grid-cols-2')}>
        <section className="card px-5 py-3 md:p-6"><h2 className="mb-1 max-md:hidden">Details</h2><dl>{row('call', 'Phone', b.phone)}{row('mail', 'Email', b.email)}{row('location_on', 'Area', b.parish)}{row('calendar_month', 'Signed up', date(b.signedUpAt))}{row('verified', 'Approved', b.approvedAt && date(b.approvedAt))}{row('lock', 'Closed', b.closedAt && date(b.closedAt))}</dl></section>
        {gone ? null : <section aria-label="What they do" className="md:card md:p-6"><h2 className="mb-4 max-md:hidden">What they do</h2><ul className="grid grid-cols-2 gap-3">{KINDS.map((k) => { const s = b.sectionStates[k.id as SectionKey]; const [icon, word, look] = s ? SAYS[s.state] : ['lock', 'Coming soon', 'text-muted']; return (
          <li key={k.id} aria-label={k.name} data-state={s?.state} className={cx('flex min-w-0 flex-col gap-3 rounded-2xl border-2 bg-surface p-4 md:bg-raised', s?.state === 'checking' ? 'border-signal' : 'border-transparent')}><Thing name={k.thing as ThingName} /><span className="min-w-0"><span className="block font-semibold">{k.name}</span><span className={cx('flex items-center gap-1 text-[14px]', look)}><Icon name={icon} size={18} />{word}</span>{s?.state === 'no' && s.why ? <span className="mt-1 block text-[14px] [overflow-wrap:anywhere]">{s.why}</span> : null}</span>{s?.state === 'no' && onYes ? <Button className="mt-auto" onClick={() => onYes(k.id as SectionKey)}>Approve</Button> : null}</li>); })}</ul></section>}
      </div>
      {gone ? null : <Ready b={b} />}
      {gone ? null : <div className={cx('grid gap-3 md:gap-6', b.sections.auto_parts || b.stock.items ? 'grid-cols-3' : 'grid-cols-2')}>{number('shop', b.shops.filter((s) => s.status === 'open').length, 'Shop')}{number('staff', b.staff, 'Staff')}{b.sections.auto_parts || b.stock.items ? number('part', b.stock.items, 'Part') : null}</div>}
    </>
  );
}

const PLUG: Record<string, ['ok' | 'low' | 'out' | 'plain', string, string]> = { showing: ['ok', 'check_circle', 'On Roam Plug'], waiting: ['low', 'schedule', 'To check'], no: ['out', 'block', 'Refused'], no_pin: ['low', 'location_off', 'Needs a pin'], off: ['plain', 'visibility_off', 'Off'], paused: ['plain', 'pause_circle', 'Not showing'] };
function Shops({ b }: { b: BizFull }) {
  const { canAct } = useMe(); if (!b.shops.length) return <State thing="shop" title="No shops yet" />;
  const one = (s: BizShop) => {
    const p = s.status === 'open' && s.plug ? PLUG[s.plug.state] : null; const hours = hoursLines(s.hours); const asks = s.plug?.asks; /* Nobody checks a shop before what it does is approved. */ const check = b.status === 'approved' && s.plug?.state === 'waiting' && Object.values(b.sectionStates).some((x) => x.state === 'on');
    return (
      <li key={s.id} data-testid="shop" className="card flex flex-col overflow-hidden">{s.lat !== null && s.lng !== null ? <ShopMap lat={s.lat} lng={s.lng} label={`Map of ${s.name}`} /> : <span className="grid h-[180px] place-items-center bg-raised text-muted"><span className="flex flex-col items-center gap-2"><Icon name="location_off" size={32} />No pin yet</span></span>}
        <div className="flex flex-1 flex-col gap-3 p-5"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2>{s.name}</h2><p className="text-[14px] text-muted">{placeLine(s)}</p></div>{s.status === 'closed' ? <Tag icon="lock">Closed</Tag> : p ? <Tag look={p[0]} icon={p[1]}>{p[2]}</Tag> : null}</div>
          {s.plug?.state === 'no' && s.plug.why ? <p className="text-[14px]">{s.plug.why}</p> : null}
          <ul className="flex flex-col gap-2 text-[15px]">
            <li className="flex min-h-6 items-center gap-2"><Icon name="schedule" className="text-muted" />{openLine(s.hours)}{hours.length ? <Tip label={`Hours of ${s.name}`}><ul>{hours.map((h) => <li key={h}>{h}</li>)}</ul></Tip> : null}</li>
            {s.phone ? <li className="flex items-center gap-2"><Icon name="call" className="text-muted" />{s.phone}</li> : null}
            {asks && s.status === 'open' ? <li className="flex items-center gap-2"><Icon name="hourglass_top" className="text-muted" />{asks.on ? 'Takes holds' : asks.offAt ? 'Holds turned off by itself' : 'No holds'}</li> : null}
          </ul>
          {check ? <Link to={`/check/shops?business=${b.id}&shop=${s.id}`} className="btn btn-primary mt-auto">{canAct ? 'Check it' : 'See it'}</Link> : null}
        </div></li>
    );
  };
  return <ul className="grid gap-4 md:gap-6 lg:grid-cols-2">{b.shops.map(one)}</ul>;
}

const PARTS = { included: 'Parts included', bring: 'Customer brings the part', none: null };
/** What each garage does and costs. Only the shop changes it. */
function Services({ b }: { b: BizFull }) {
  const prices = (s: GarageWork['services'][number]) => (s.mode === 'look' ? 'After a look' : s.suv === s.car && s.pickup === s.car ? money(s.car) : null); const size = (label: string, v: number | null) => (v === null ? null : <span key={label} className="whitespace-nowrap">{label} <b className="num">{money(v)}</b></span>);
  return <>{b.shops.filter((s) => s.work && s.status === 'open').map((s) => { const w = s.work!; const orders = s.garage?.find((g) => g.key === 'orders'); return (
    <section key={s.id} aria-label={s.name} data-testid="services" className="card p-5 md:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><h2>{s.name}</h2>{orders ? <Tag look={orders.state === 'done' ? 'ok' : orders.state === 'no' ? 'out' : 'plain'} icon={orders.state === 'done' ? 'check_circle' : 'do_not_disturb_on'}>{orders.state === 'done' ? 'Orders on' : orders.why ?? 'Orders off'}</Tag> : null}</div>
      {w.problems ? <p className="mt-2 text-[14px] text-muted">Looks at problems{w.fee ? ` for ${money(w.fee)}${w.feeOff ? ', off if they fix it' : ''}` : ', free'}</p> : null}
      {w.services.length ? <ul className="mt-3 grid gap-x-8 lg:grid-cols-2">{w.services.map((v) => { const one = prices(v); const sub = [v.mode === 'set' && v.parts ? PARTS[v.parts] : null, v.note].filter(Boolean).join(' · '); return <li key={v.service} className="flex min-h-[72px] items-center gap-3 border-t border-line py-3"><Thing name={kindThing(v.service)} /><span className="min-w-0 flex-1"><span className="block font-semibold">{v.name}</span>{sub ? <span className="block break-words text-[14px] text-muted">{sub}</span> : null}{one ? null : <span className="mt-0.5 flex flex-wrap gap-x-4 text-[14px]">{size('Car', v.car)}{size('SUV or van', v.suv)}{size('Pickup or bus', v.pickup)}</span>}</span>{one ? <span className={v.mode === 'look' ? 'text-[14px] text-muted' : 'num font-bold'}>{one}</span> : null}</li>; })}</ul> : <p className="mt-3 text-muted">No services yet</p>}
    </section>); })}</>;
}
function Stock({ b }: { b: BizFull }) {
  const s = b.stock; const good = Math.max(0, s.items - s.low - s.out); const slices: [string, number, string][] = [['In stock', good, '#1fa463'], ['Low', s.low, '#f59e0b'], ['Out', s.out, '#e11d48']]; const r = 80; const round = 2 * Math.PI * r; let from = 0;
  if (!s.items) return <State thing="part" title="No parts yet" />;
  return (
    <>
      <section aria-label="Stock" className="card flex flex-col items-center gap-6 p-6 md:flex-row md:justify-center md:gap-16 md:p-10">
        <span className="relative grid h-[200px] w-[200px] shrink-0 place-items-center"><svg aria-hidden="true" viewBox="0 0 200 200" className="absolute inset-0 -rotate-90"><circle cx="100" cy="100" r={r} fill="none" stroke="var(--app-border)" strokeWidth="28" />{slices.map(([label, n, colour]) => { const part = (n / s.items) * round; const at = from; from += part; return n ? <circle key={label} cx="100" cy="100" r={r} fill="none" stroke={colour} strokeWidth="28" strokeDasharray={`${part} ${round - part}`} strokeDashoffset={-at} /> : null; })}</svg><span className="text-center"><span className="num block text-[36px] font-extrabold leading-none">{count(s.items)}</span><span className="text-[14px] text-muted">{s.items === 1 ? 'Part' : 'Parts'}</span></span></span>
        <dl className="w-full max-w-[420px]">{slices.map(([label, n, colour]) => <div key={label} className="flex min-h-14 items-center gap-3 border-t border-line first:border-0"><span className="h-3 w-3 rounded-full" style={{ background: colour }} /><dt>{label}</dt><dd className="num ml-auto text-[22px] font-extrabold">{count(n)}</dd></div>)}</dl>
      </section>
      {s.notLinked ? <div className="card flex flex-wrap items-center gap-3 !border-2 !border-signal p-4"><Thing name="link" /><span className="min-w-0 flex-1 font-semibold">{count(s.notLinked)} not linked to cars</span><Link to={`/not-linked?business=${b.id}`} className="btn btn-secondary">Link them</Link></div> : null}
    </>
  );
}
function History({ id }: { id: string }) {
  const q = useLog({ business: id }); const rows = pages(q.data, (x) => x.actions);
  return <ListState q={q} what="its history" rows={rows.length} empty={<State thing="log" title="Nothing yet" />}><Timeline rows={rows} /><ShowMore q={q} /></ListState>;
}

const DECIDE = {
  approve: { title: 'Approve', thing: 'business', button: 'Approve', done: 'Approved', what: 'Customers can find its shops once you check each one.' },
  suspend: { title: 'Suspend', thing: 'stop', button: 'Suspend', done: 'Suspended', what: "Its shops and parts leave Roam Plug. Its people can look, but can't change anything." },
  reopen: { title: 'Reopen', thing: 'business', button: 'Reopen', done: 'Open again', what: 'Its people can work again, and its checked shops go back on Roam Plug.' },
} as const;
function Decide({ b, what, onClose }: { b: BizFull; what: keyof typeof DECIDE; onClose: () => void }) {
  const d = DECIDE[what]; const [reason, setReason] = useState(''); const [tried, setTried] = useState(false); const toast = useToast(); const ask = what !== 'approve';
  const save = useSave<void>((_a, key) => api(`/partners/admin/businesses/${b.id}/${what}`, { method: 'POST', key, body: ask ? { reason: reason.trim() } : {} }), () => { onClose(); toast(d.done); });
  return <Sheet title={`${d.title} ${b.name}?`} thing={d.thing} onClose={onClose} onSubmit={() => { setTried(true); if (!ask || reason.trim()) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look={what === 'suspend' ? 'stop' : 'primary'} type="submit" busy={save.busy}>{d.button}</Button></>}>
    <p>{d.what}</p>{what === 'approve' ? <p className="flex flex-wrap gap-2">{KINDS.filter((k) => b.sectionStates[k.id as SectionKey]?.state === 'checking').map((k) => <Tag key={k.id} look="ok" icon="check">{k.name}</Tag>)}</p> : null}{ask ? <TextField data-autofocus label={what === 'suspend' ? 'Reason (the business sees this)' : 'Reason'} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} /> : null}{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
/** Yes or no to one thing a business does. */
function AnswerSection({ b, yes, section, onClose }: { b: BizFull; yes: boolean; section: SectionKey; onClose: () => void }) {
  const kind = KINDS.find((k) => k.id === section)!; const [reason, setReason] = useState(''); const [tried, setTried] = useState(false); const toast = useToast();
  const save = useSave<void>((_a, key) => api(`/partners/admin/businesses/${b.id}/sections/${section}`, { method: 'POST', key, body: yes ? { yes } : { yes, reason: reason.trim() } }), () => { onClose(); toast(yes ? `${kind.name} approved` : 'Refused. The business sees why.'); });
  return <Sheet title={`${yes ? 'Approve' : 'Refuse'} ${kind.name}?`} thing={yes ? kind.thing as ThingName : 'stop'} onClose={onClose} onSubmit={() => { setTried(true); if (yes || reason.trim()) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look={yes ? 'primary' : 'stop'} type="submit" busy={save.busy}>{yes ? 'Approve' : 'Refuse'}</Button></>}>
    {yes ? <p>{b.status === 'waiting' ? 'The business itself still needs its own yes.' : section === 'mechanics' ? 'Customers will find its shops as a mechanic.' : 'Customers will see its parts.'}</p> : <TextField data-autofocus label="Reason (the business sees this)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />}{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
