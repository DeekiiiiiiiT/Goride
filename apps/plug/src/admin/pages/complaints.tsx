import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { cash, count, lastHere } from '../lib/format';
import { carName, number, OUTCOMES, outcomeName, REASONS, STATE, type Complaint, type ComplaintRow, type Outcome } from '../lib/orders';
import { pages, useComplaint, useComplaints } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { AreaField, Avatar, BizAvatar, Button, Choice, cx, Icon, Problem, Segments, Tag, TextField, Thing } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { OrderPhotos } from '../ui/orderPhotos';
import { ListState, LoadFailed, Loading, ShowMore, State } from '../ui/states';

/** What customers said went wrong. A list, and one of them: side by side on a big screen, its own page on a phone. */
export function Complaints() {
  const { id } = useParams(); const phone = usePhone(); const [p, put] = useFilters(); const nav = useNavigate(); const show = p.get('show') === 'closed' ? 'closed' : 'open'; const list = useComplaints(show, !phone || !id); const first = list.data?.pages[0]; const one = useComplaint(id ?? null); const d = one.data;
  const label = (words: string, n?: number) => (n === undefined ? words : `${words} ${count(n)}`);
  const pick = <Segments label="Which" value={show} options={[{ value: 'open', label: label('Open', first?.open) }, { value: 'closed', label: label('Closed', first?.closed) }]} onChange={(v) => { if (id) nav(`/complaints${v === 'closed' ? '?show=closed' : ''}`, { replace: true }); else put({ show: v === 'closed' ? v : null }); }} className="w-full !bg-surface md:w-fit" />;
  const shown = id ? one.isPending ? <Loading rows={4} /> : !d ? <LoadFailed what="this complaint" error={one.error} retry={() => void one.refetch()} /> : <One key={d.id} d={d} again={() => void one.refetch()} /> : null;
  if (phone && id) return shown && d ? shown : <Page title="Complaint" back="/complaints">{shown}</Page>;
  const rows = pages(list.data, (x) => x.complaints);
  return (
    <Page title="Complaints" back={phone ? '/more' : undefined} actions={pick}>{phone ? pick : null}
      <ListState q={list} what="the complaints" rows={rows.length || (id ? 1 : 0)} empty={<State thing="good" title={show === 'open' ? 'No open complaints' : 'None closed yet'} />}>
        <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className={cx('flex min-w-0 flex-col gap-4', id && 'max-lg:hidden')}><ul className="flex flex-col gap-3">{rows.map((r) => <Row key={r.id} r={r} on={r.id === id} to={`/complaints/${r.id}${show === 'closed' ? '?show=closed' : ''}`} />)}</ul><ShowMore q={list} /></div>
          {shown ?? <div className="max-lg:hidden"><State thing="warning" title="Pick a complaint" text="Every time one is opened, the log says who." /></div>}
        </div>
      </ListState>
    </Page>
  );
}
const Row = ({ r, on, to }: { r: ComplaintRow; on: boolean; to: string }) => <li data-testid="complaint"><Link to={to} aria-current={on ? 'true' : undefined} className={cx('card flex min-h-[88px] items-center gap-3 !border-2 p-4', on ? '!border-primary' : 'hover:!border-control')}><Thing name={REASONS[r.reason][0]} size={52} /><span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{REASONS[r.reason][1]}</span><span className="block break-words text-[14px]">{r.shop}</span><span className="block text-[14px] text-muted">{r.outcome ? outcomeName(r.outcome) : ago(r.at)}</span></span><Icon name="chevron_right" className="text-muted" /></Link></li>;
/** 2 hours ago; Yesterday; 24 Dec 2026. */
const ago = (at: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000)); return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 720 ? `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? 'hour' : 'hours'} ago` : lastHere(at); };

function One({ d, again }: { d: Complaint; again: () => void }) {
  const { canAct } = useMe(); const phone = usePhone(); const online = useOnline(); const { sheet, open, close } = useSheet(); const toast = useToast(); const [note, setNote] = useState(d.note ?? ''); const { order: o, shop } = d; const [thing, title] = REASONS[d.reason]; const act = canAct && !d.closedAt; const changed = note.trim() !== (d.note ?? '');
  const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/complaints/${d.id}/note`, { method: 'POST', key, body: { note: note.trim() } }), () => toast('Note saved'));
  const photos = [...(o.photos ?? []), ...(o.lists ?? []).flatMap((l) => l.jobs.flatMap((j) => j.photos ?? []))]; const canOff = act && shop?.open && !shop.byRoam && shop.status === 'approved'; const canEnd = act && ['at_shop', 'working', 'ready'].includes(o.state); const canSuspend = act && shop?.status === 'approved'; const off = <Button disabled={!online} onClick={() => open('orders-off')}>Turn orders off</Button>; const shut = <Button look="primary" disabled={!online} onClick={() => open('close')}>Close complaint</Button>;
  const bill = `${o.bill === null ? 'Agreed' : 'Bill'} ${cash(o.bill ?? o.agreed, o.money)}, ${STATE[o.state][2].toLowerCase()}`;
  const row = (picture: ReactNode, name: string, line: string | null, who: string) => <div className={cx('flex min-w-0 items-center gap-3', phone ? 'min-h-[76px] border-t border-line py-3 first:border-0' : 'rounded-2xl border border-line p-4')}>{picture}<span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-snug">{name}</span>{line ? <span className="num block text-[14px] text-muted">{line}</span> : null}</span>{line ? <a href={`tel:${line.replace(/[^\d+]/g, '')}`} aria-label={`Call ${who}`} className={cx('btn btn-secondary', phone && 'btn-round')}>{phone ? <Icon name="call" size={22} /> : <span>Call</span>}</a> : null}</div>;
  const people = <>{o.customer ? row(<Avatar name={o.customer.name ?? '?'} />, o.customer.name ?? 'Customer', o.customer.phone, 'the customer') : null}{row(<BizAvatar name={o.shop.name} />, o.shop.name, shop?.phone ?? null, 'the shop')}</>;
  const words = <>{d.words ? <blockquote className="soft break-words px-4 py-4 text-[17px]">“{d.words}”</blockquote> : null}{d.erased ? <p className="flex items-center gap-2 text-[14px] text-muted"><Icon name="lock" />Their words, name and photos were deleted</p> : null}{photos.length ? <OrderPhotos photos={photos} again={again} /> : null}</>;
  const said = d.closedAt ? <p className="flex flex-wrap items-center gap-3"><Tag look="ok" icon="check_circle">{outcomeName(d.outcome)}</Tag><span className="text-[14px] text-muted">{[d.closedBy, lastHere(d.closedAt)].filter(Boolean).join(', ')}</span></p> : null;
  const notes = act ? <div className="flex flex-col gap-3"><AreaField label="Note for Roam" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />{changed ? <Button className="w-fit" busy={save.busy} disabled={!online} onClick={() => void save.run()}>Save note</Button> : null}{save.error ? <Problem>{save.error.message}</Problem> : null}</div> : d.note ? <div><h3 className="font-semibold">Note for Roam</h3><p className="mt-1 whitespace-pre-wrap break-words">{d.note}</p></div> : null;
  const sheets = <>
    {sheet === 'close' && act ? <CloseIt d={d} note={note.trim()} onClose={close} /> : null}
    {sheet === 'orders-off' && canOff ? <Ask d={d} path="orders-off" title="Turn orders off?" button="Turn off" done="Orders are off" onClose={close}><p><span className="font-semibold">{o.shop.name}</span> gets no new orders until Roam turns them on again. Orders it already has go on.</p></Ask> : null}
    {sheet === 'close-order' && canEnd ? <Ask d={d} path="close-order" title="Close the order?" button="Close it" done="Order closed" onClose={close}><p>It ends here for both of them, with nothing paid. Both are told.</p></Ask> : null}
    {sheet === 'suspend' && canSuspend ? <Suspend d={d} onClose={close} /> : null}
  </>;
  if (phone) return (
    <Page title="Complaint" back="/complaints" foot={act ? <>{canOff ? off : null}{shut}</> : undefined} phoneActions={<Menu items={[canEnd && { label: 'Close the order', icon: 'lock', disabled: !online, onPick: () => open('close-order') }, canSuspend && { label: 'Suspend business', icon: 'block', danger: true, disabled: !online, onPick: () => open('suspend') }]} />}>
      <section aria-label={title} className="ticket notched"><header className="ticket-strip flex items-center gap-3 px-5 py-5"><Thing name={thing} size={52} /><span className="min-w-0"><h2 className="text-white">{title}</h2><span className="text-[14px] text-white/80">Order {number(o.code)}, {ago(d.at).toLowerCase()}</span></span></header>{d.words || d.erased || photos.length || said ? <div className="flex flex-col gap-4 px-5 py-5">{said}{words}</div> : <div className="h-6" />}</section>
      <section aria-label="Who" className="card px-4 py-1">{people}</section>
      <Link to={`/orders/${o.id}`} aria-label="See the order" className="card flex min-h-[80px] items-center gap-3 p-4"><Thing name="car" /><span className="min-w-0 flex-1"><span className="block font-semibold">{carName(o.car)}</span><span className="block text-[14px] text-muted">{bill}</span></span><Icon name="chevron_right" className="text-muted" /></Link>
      {notes}{sheets}
    </Page>
  );
  return (
    <section aria-label={title} className="ticket notched min-w-0"><header className="ticket-strip flex items-center gap-4 px-6 py-5"><Link to="/complaints" aria-label="Back to the list" className="btn btn-round !border-transparent !bg-white/15 !text-white lg:!hidden"><Icon name="arrow_back" size={22} /></Link><Thing name={thing} size={52} /><span className="min-w-0"><h2 className="text-white">{title}</h2><span className="text-white/80">Order {number(o.code)}, {ago(d.at).toLowerCase()}</span></span></header>
      <div className="flex flex-col gap-5 px-6 py-6">{said}{words}
        <div className="grid gap-4 xl:grid-cols-2">{people}</div>
        <div className="flex items-center gap-3 rounded-2xl border border-line p-4"><Thing name="car" /><span className="min-w-0 flex-1"><span className="block font-semibold">{carName(o.car)}</span><span className="block text-[14px] text-muted">{bill}</span></span><Link to={`/orders/${o.id}`} className="btn btn-secondary"><span>See the order</span></Link></div>
        {notes}
        {act ? <div className="flex flex-wrap items-center gap-3">{canOff ? off : null}{canEnd ? <Button disabled={!online} onClick={() => open('close-order')}>Close the order</Button> : null}{canSuspend ? <Button look="danger" disabled={!online} onClick={() => open('suspend')}>Suspend business</Button> : null}<span className="ml-auto">{shut}</span></div> : null}
      </div>{sheets}</section>
  );
}
function CloseIt({ d, note, onClose }: { d: Complaint; note: string; onClose: () => void }) {
  const [pick, setPick] = useState<Outcome | null>(null); const [tried, setTried] = useState(false); const toast = useToast();
  const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/complaints/${d.id}/close`, { method: 'POST', key, body: { outcome: pick, note } }), () => { onClose(); toast('Closed. The customer is told.'); });
  return <Sheet title="Close complaint" thing="warning" onClose={onClose} onSubmit={() => { setTried(true); if (pick) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy}>Close it</Button></>}>
    <fieldset className="flex flex-col gap-3"><legend className="sr-only">How it ended</legend>{OUTCOMES.map(([k, words]) => <Choice key={k} group="outcome" on={pick === k} onPick={() => setPick(k)} title={words} />)}</fieldset><p className="text-[14px] text-muted">The customer is told Roam looked at it, not what you picked.</p>{tried && !pick ? <Problem>Pick how it ended.</Problem> : null}{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
function Ask({ d, path, title, button, done, onClose, children }: { d: Complaint; path: string; title: string; button: string; done: string; onClose: () => void; children: ReactNode }) {
  const toast = useToast(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/complaints/${d.id}/${path}`, { method: 'POST', key, body: {} }), () => { onClose(); toast(done); });
  return <Sheet title={title} thing="stop" onClose={onClose} onSubmit={() => void save.run()} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={save.busy}>{button}</Button></>}>{children}{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
function Suspend({ d, onClose }: { d: Complaint; onClose: () => void }) {
  const [reason, setReason] = useState(''); const [tried, setTried] = useState(false); const toast = useToast(); const shop = d.shop!;
  const save = useSave<void>((_a, key) => api(`/partners/admin/businesses/${shop.businessId}/suspend`, { method: 'POST', key, body: { reason: reason.trim() } }), () => { onClose(); toast('Suspended'); });
  return <Sheet title={`Suspend ${shop.business}?`} thing="stop" onClose={onClose} onSubmit={() => { setTried(true); if (reason.trim()) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={save.busy}>Suspend</Button></>}><p>All its shops leave Roam Plug. Orders where the car isn't there yet end. Cars already there can still be finished.</p><TextField data-autofocus label="Reason (the business sees this)" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
