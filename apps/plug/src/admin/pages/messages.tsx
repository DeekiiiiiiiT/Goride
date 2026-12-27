import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import tower from '../tower.svg?url';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { count, date, dayWord, plural, time } from '../lib/format';
import { pages, useMessage, useMessages, useReach, type Audience, type Message } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useSheet } from '../lib/url';
import { Page } from '../frame';
import { AreaField, Button, cx, Icon, Note, Problem, RoundButton, SelectField, Tag, TextField, Thing, Tip } from '../ui/kit';
import { Bar } from '../ui/board';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { ListState, LoadFailed, Loading, ShowMore, State } from '../ui/states';

const LOOK: Record<Message['status'], ['ok' | 'low' | 'out' | 'signal', string, string]> = { draft: ['low', 'edit_note', 'Draft'], sending: ['signal', 'send', 'Sending'], sent: ['ok', 'check_circle', 'Sent'], stopped: ['out', 'block', 'Stopped'] };
const MessageTag = ({ m }: { m: Message }) => <Tag look={LOOK[m.status][0]} icon={LOOK[m.status][1]}>{LOOK[m.status][2]}</Tag>;
const whoGets = (m: Pick<Message, 'audience' | 'countryName'>) => `${m.audience === 'people' ? 'People' : 'Businesses'} in ${m.countryName}`;
const went = (m: Message) => (m.status === 'draft' ? '' : m.status === 'sending' ? `${count(m.sent + m.gaveUp)} of ${count(m.total)}` : `${count(m.sent)}${m.status === 'stopped' ? ` of ${count(m.total)}` : ''} got it${m.gaveUp ? `, ${count(m.gaveUp)} couldn't` : ''}`);
const base = '/explorer/plug-admin/messages';

export function Messages() {
  const phone = usePhone(); const nav = useNavigate(); const { isOwner } = useMe(); const { sheet, open, close } = useSheet(); const q = useMessages(); const rows = pages(q.data, (x) => x.messages); const stopping = rows.find((m) => `stop:${m.id}` === sheet);
  const write = isOwner ? <Button look="primary" icon="edit" onClick={() => nav('/messages/new')}>Write a message</Button> : null;
  const end = (m: Message) => (m.status === 'sending' ? isOwner ? <Button look="danger" onClick={() => open(`stop:${m.id}`)}>Stop</Button> : null : m.status === 'draft' && isOwner ? <Link to={`/messages/${m.id}`} className="btn btn-secondary">Edit</Link> : null);
  return (
    <Page title="Messages" back={phone ? '/more' : undefined} foot={write}>
      <ListState q={q} what="the messages" rows={rows.length} empty={<State thing="message" title="No messages yet" />}>
        {phone ? <ul className="flex flex-col gap-3">{rows.map((m) => <li key={m.id} data-testid="message" className="card p-4"><Link to={`/messages/${m.id}`} className="flex min-h-12 items-start gap-3"><Thing name="message" /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{m.title}</span><span className="block text-[14px] text-muted">{whoGets(m)}</span></span><MessageTag m={m} /></Link>
            {m.status === 'sending' ? <><Bar part={m.total ? (m.sent + m.gaveUp) / m.total : null} className="mt-4" /><div className="mt-2 flex min-h-12 items-center justify-between gap-3"><span className="num font-semibold">{went(m)}</span>{end(m)}</div></> : m.status === 'draft' ? null : <p className="mt-3 flex justify-between gap-3 border-t border-line pt-3 text-[14px]"><span className="font-semibold">{went(m)}</span><span className="text-muted">{date(m.at)}</span></p>}</li>)}</ul>
          : <ul className="card px-6 py-2">{rows.map((m) => <li key={m.id} data-testid="message" className="flex min-h-[84px] items-center gap-4 border-t border-line py-3 first:border-0"><Link to={`/messages/${m.id}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-4 rounded-xl hover:text-primary"><Thing name="message" /><span className="min-w-0"><span className="block break-words font-semibold">{m.title}</span><span className="block text-[14px] text-muted">{whoGets(m)}</span></span></Link><MessageTag m={m} />
            {m.status === 'draft' ? null : <span className="w-[150px] shrink-0 text-right">{m.status === 'sending' ? <Bar part={m.total ? (m.sent + m.gaveUp) / m.total : null} className="mb-1.5" /> : null}<span className="num block text-[14px] font-semibold">{went(m)}</span>{m.status === 'sending' ? null : <span className="block text-[14px] text-muted">{date(m.at)}</span>}</span>}{end(m)}</li>)}</ul>}
        <ShowMore q={q} />
      </ListState>
      {stopping && isOwner ? <Stop m={stopping} onClose={close} /> : null}
    </Page>
  );
}
function Stop({ m, onClose }: { m: Message; onClose: () => void }) {
  const toast = useToast(); const online = useOnline(); const save = useSave<void>((_a, key) => api(`${base}/${m.id}/stop`, { method: 'POST', key, body: {} }), () => { onClose(); toast('Stopped'); });
  return <Sheet title="Stop sending?" thing="stop" onClose={onClose} onSubmit={() => { if (online) void save.run(); }} footer={<><Button onClick={onClose}>Keep sending</Button><Button look="stop" type="submit" busy={save.busy} disabled={!online}>Stop</Button></>}>
    <p>Nobody else gets it. {m.audience === 'people' ? "Anyone who hasn't opened it won't see it in Alerts." : "Anyone who hasn't closed it won't see it on their Home."}</p><p className="text-muted">{m.audience === 'people' ? 'Phone alerts' : 'Emails'} that went can't be taken back.</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}

const OPENS: Record<Audience, [string, string][]> = {
  people: [['', 'Alerts only'], ['/parts/find', 'Find a part'], ['/nearby', 'Nearby'], ['/go', 'Go'], ['/garage', 'Vehicle'], ['/fuel', 'Fuel'], ['/garage/papers', 'Papers']],
  businesses: [['', 'Home'], ['/stock', 'Stock'], ['/uploads/new', 'Load a stock list'], ['/plug', 'On Roam Plug'], ['/holds', 'Holds'], ['/reorder', 'Reorder']],
};
type Form = { title: string; body: string; link: string; audience: Audience; country: string };
const formOf = (m: Message): Form => ({ title: m.title, body: m.body, link: m.link ?? '', audience: m.audience, country: m.country });
const same = (a: Form, m: Message | null) => !!m && JSON.stringify({ ...a, title: a.title.trim(), body: a.body.trim() }) === JSON.stringify(formOf(m));
const long = (s: string) => [...s].length;
/** The words as they'll look: an alert on a phone, or the card on a store's Home. */
export const Alert = ({ f }: { f: Pick<Form, 'title' | 'body' | 'audience'> }) => <div data-testid="alert-look" className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-3 text-left shadow-[var(--app-shadow-card)]"><img src={tower} alt="" width={36} height={36} className="shrink-0" /><span className="min-w-0 flex-1"><span className="block text-[13px] text-muted">{f.audience === 'people' ? 'Roam Plug' : 'Roam Plug Partners'}</span><span className="block break-words font-bold leading-snug">{f.title.trim() || 'Title'}</span><span className="mt-0.5 block break-words text-[14px] leading-snug">{f.body.trim() || 'Message'}</span></span></div>;
const Phone = ({ f }: { f: Form }) => <section aria-label="How it looks" className="soft flex flex-col gap-4 !rounded-[24px] p-5"><h2>How it looks</h2><div className="mx-auto flex min-h-[420px] w-full max-w-[300px] flex-col gap-5 rounded-[36px] border-[6px] border-[#1a1852] bg-canvas p-3 pt-4 dark:border-control"><span aria-hidden="true" className="mx-auto h-5 w-20 rounded-full bg-[#1a1852] dark:bg-control" /><Alert f={f} /></div></section>;

export function OneMessage() {
  const { id = '' } = useParams(); const { isOwner } = useMe(); const fresh = id === 'new'; const [again, setAgain] = useState(0); const [made, setMade] = useState<string | null>(null); const q = useMessage(fresh ? null : id);
  if (fresh && !isOwner) return <Page title="Write a message" back="/messages"><State thing="lock" title="Only an owner can write messages" /></Page>;
  // A new one gets its address once it's saved. The same form stays on screen.
  if (!fresh && made !== id && !q.data) return <Page title="Message" back="/messages">{q.isPending ? <Loading rows={4} /> : <LoadFailed what="this message" error={q.error} retry={() => void q.refetch()} />}</Page>;
  const m = q.data ?? null;
  if (m && (m.status !== 'draft' || !isOwner)) return <Read m={m} />;
  return <Write key={fresh || made === id ? 'new' : `${id}:${again}`} first={fresh || made === id ? null : m} onMade={setMade} onAgain={() => { void q.refetch().then(() => { setMade(null); setAgain((n) => n + 1); }); }} />;
}
function Read({ m }: { m: Message }) {
  const { isOwner } = useMe(); const { sheet, open, close } = useSheet(); const f = formOf(m); const row = (label: string, value: string) => <div className="flex min-h-12 items-center justify-between gap-4 border-t border-line py-2 first:border-0"><dt className="text-[14px] text-muted">{label}</dt><dd className="min-w-0 break-words text-right font-semibold">{value}</dd></div>;
  return (
    <Page title="Message" back="/messages" tag={<MessageTag m={m} />} foot={m.status === 'sending' && isOwner ? <Button look="danger" onClick={() => open('stop')}>Stop</Button> : null}>
      <div className="grid max-w-[720px] gap-4"><Alert f={f} /><section aria-label="About it" className="card px-5 py-3">{m.status === 'sending' ? <Bar part={m.total ? (m.sent + m.gaveUp) / m.total : null} className="my-3" /> : null}<dl>{row('For', whoGets(m))}{row('Opens', OPENS[m.audience].find(([v]) => v === f.link)?.[1] ?? '—')}{m.status === 'draft' ? null : row('Went to', went(m))}{row(m.status === 'draft' ? 'Written by' : 'Sent by', m.by)}{row('When', `${dayWord(m.at)}, ${time(m.at)}`)}</dl></section></div>
      {sheet === 'stop' && m.status === 'sending' && isOwner ? <Stop m={m} onClose={close} /> : null}
    </Page>
  );
}

const KEPT = 'plug-admin-kept-message';
function kept(): Partial<Form> { try { return JSON.parse(sessionStorage.getItem(KEPT) ?? '{}') as Partial<Form>; } catch { return {}; } }
function Write({ first, onMade, onAgain }: { first: Message | null; onMade: (id: string) => void; onAgain: () => void }) {
  const phone = usePhone(); const nav = useNavigate(); const toast = useToast(); const online = useOnline(); const qc = useQueryClient(); const { sheet, open, close } = useSheet();
  const [now, setNow] = useState<Message | null>(first); const [tried, setTried] = useState(false);
  const [f, setF] = useState<Form>(() => (first ? formOf(first) : { title: '', body: '', link: '', audience: 'people', country: '', ...kept() })); const reach = useReach(f.audience, f.country || 'JM'); const places = reach.data?.countries ?? [];
  const put = (v: Partial<Form>) => { setF((x) => ({ ...x, ...v })); save.setError(null); };
  // One place to start with: the only country there is, or the first.
  useEffect(() => { if (!f.country && places.length) setF((x) => ({ ...x, country: places[0].code })); }, [f.country, places]);
  useEffect(() => { if (!now) try { sessionStorage.setItem(KEPT, JSON.stringify(f)); } catch { /* full or private */ } }, [f, now]);
  const clean = same(f, now); const ready = clean && !!now?.testedAt;
  const bad = { title: !f.title.trim() ? 'Type the title' : long(f.title.trim()) > 60 ? '60 letters at most' : null, body: !f.body.trim() ? 'Type the message' : long(f.body.trim()) > 160 ? '160 letters at most' : null };
  const save = useSave<boolean, Message>(async (test, key) => {
    let m = now;
    if (!m || !clean) {
      m = await api<Message>(now ? `${base}/${now.id}` : base, { method: now ? 'PUT' : 'POST', key: `${key}-s${now?.version ?? 0}`, body: { ...f, title: f.title.trim(), body: f.body.trim(), link: f.link || null, ...(now ? { version: now.version } : {}) } });
      setNow(m); if (!now) { sessionStorage.removeItem(KEPT); onMade(m.id); nav(`/messages/${m.id}`, { replace: true }); }
      setF(formOf(m)); qc.setQueryData(['admin', 'message', m.id], m);
    }
    if (test) { m = await api<Message>(`${base}/${m.id}/test`, { method: 'POST', key: `${key}-t${m.version}`, body: { version: m.version } }); setNow(m); }
    return m;
  }, (_m, test) => toast(test ? f.audience === 'people' ? "Sent to you. It's in your Alerts" : 'Sent to you. Check your email' : 'Draft saved'));
  const go = (test: boolean) => { setTried(true); if (!bad.title && !bad.body && f.country && online) void save.run(test); };
  const n = reach.data?.count; const goes = n === undefined ? null : <p data-testid="reach" className="flex items-center gap-1 font-semibold"><Icon name={f.audience === 'people' ? 'group' : 'storefront'} className="mr-1 text-primary" />{n ? `Goes to ${plural(n, f.audience === 'people' ? 'person' : 'owner or manager', f.audience === 'people' ? 'people' : 'owners and managers')}` : 'Nobody would get this yet'}<Tip label="Who gets it">{f.audience === 'people' ? 'People who turned on “News from Roam Plug” in their alert settings.' : 'Owners and managers of approved businesses. By email, and on their Home.'}</Tip></p>;
  const main = ready ? <Button look="primary" icon="send" disabled={!online || n === 0} onClick={() => open('send')}>Send</Button> : <Button look="primary" busy={save.busy} disabled={!online} onClick={() => go(true)}>Send to me first</Button>;
  const extra = <Menu items={[!clean ? { label: 'Save draft', icon: 'save', disabled: !online || save.busy, onPick: () => go(false) } : null, now ? { label: 'Delete', icon: 'delete', danger: true, onPick: () => open('delete') } : null]} />;
  const pick = (a: Audience, thing: 'people' | 'business', label: string) => <label className={cx('flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 font-semibold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary', f.audience === a ? 'border-primary bg-[color-mix(in_srgb,var(--app-primary)_7%,var(--app-surface))]' : 'border-line bg-surface hover:border-control')}><input type="radio" name="audience" className="sr-only" checked={f.audience === a} onChange={() => put({ audience: a, link: '' })} /><Thing name={thing} size={40} />{label}</label>;
  const form = (
    <div className={cx('flex flex-col gap-4', !phone && 'p-6')}>
      <fieldset className="min-w-0"><legend className="mb-1.5 text-[14px] font-semibold">Who gets it</legend><div className="grid grid-cols-2 gap-3 max-[340px]:grid-cols-1">{pick('people', 'people', 'People')}{pick('businesses', 'business', 'Businesses')}</div></fieldset>
      <SelectField label="Country" value={f.country} onChange={(e) => put({ country: e.target.value })}>{places.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}{places.some((c) => c.code === f.country) ? null : <option value={f.country}>{now?.countryName ?? ''}</option>}</SelectField>
      <TextField label="Title" note={`${long(f.title)} of 60`} value={f.title} onChange={(e) => put({ title: e.target.value })} error={tried || long(f.title.trim()) > 60 ? bad.title : null} autoComplete="off" />
      <AreaField label="Message" note={`${long(f.body)} of 160`} rows={3} value={f.body} onChange={(e) => put({ body: e.target.value })} error={tried || long(f.body.trim()) > 160 ? bad.body : null} />
      <SelectField label="Opens" value={f.link} onChange={(e) => put({ link: e.target.value })}>{OPENS[f.audience].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField>
      {goes}{ready ? <Note icon="check_circle">You tested it at {time(now!.testedAt!)}</Note> : null}
      {save.error ? <><Problem>{save.error.message}</Problem>{['changed', 'already_sent', 'not_found'].includes(save.error.code) ? <Button icon="refresh" onClick={onAgain}>Open it again</Button> : null}</> : null}
    </div>
  );
  return (
    <Page title={now ? 'Edit message' : phone ? 'New message' : 'Write a message'} back="/messages" actions={extra} phoneActions={<><RoundButton icon="visibility" label="See it" onClick={() => open('see')} />{extra}</>} foot={main}>
      {phone ? form : <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]"><section aria-label="The message" className="ticket"><header className="ticket-strip flex items-center gap-3 px-6 py-4"><Thing name="message" size={40} /><h2 className="text-white">The message</h2></header>{form}</section><Phone f={f} /></div>}
      {sheet === 'see' && phone ? <Sheet title="How it looks" thing="message" onClose={close}><div className="soft p-4"><Alert f={f} /></div></Sheet> : null}
      {sheet === 'send' && ready ? <Send m={now!} n={n ?? 0} onClose={close} /> : null}
      {sheet === 'delete' && now ? <Drop m={now} onClose={close} /> : null}
    </Page>
  );
}
function Send({ m, n, onClose }: { m: Message; n: number; onClose: () => void }) {
  const toast = useToast(); const nav = useNavigate(); const online = useOnline(); const save = useSave<void>((_a, key) => api(`${base}/${m.id}/send`, { method: 'POST', key, body: { version: m.version } }), () => { toast('Sending'); nav('/messages', { replace: true }); });
  return <Sheet title={`Send it to ${m.audience === 'people' ? plural(n, 'person', 'people') : plural(n, 'owner or manager', 'owners and managers')}?`} thing="message" onClose={onClose} onSubmit={() => { if (online) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy} disabled={!online}>Send</Button></>}>
    <div className="soft p-4"><Alert f={m} /></div><p className="flex items-center gap-2 font-semibold text-success"><Icon name="check_circle" />You tested it at {time(m.testedAt!)}</p><p>{m.audience === 'people' ? 'Phone alerts' : 'Emails'} can't be taken back.</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
function Drop({ m, onClose }: { m: Message; onClose: () => void }) {
  const toast = useToast(); const nav = useNavigate(); const online = useOnline(); const save = useSave<void>((_a, key) => api(`${base}/${m.id}`, { method: 'DELETE', key }), () => { toast('Deleted'); nav('/messages', { replace: true }); });
  return <Sheet title="Delete this draft?" thing="stop" onClose={onClose} onSubmit={() => { if (online) void save.run(); }} footer={<><Button onClick={onClose}>Keep it</Button><Button look="stop" type="submit" busy={save.busy} disabled={!online}>Delete</Button></>}><p className="break-words font-semibold">{m.title}</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
