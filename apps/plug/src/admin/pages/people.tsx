import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { count, date, dayWord, lastHere } from '../lib/format';
import { pages, usePeople, usePerson, type Person } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { Avatar, Button, Choice, cx, Icon, Note, Problem, RoundButton, Tag, Thing, type ThingName } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { SearchBox } from '../ui/searchBox';
import { ListState, LoadFailed, Loading, NoMatch, ShowMore, State } from '../ui/states';

const REASONS = { fake_places: 'Fake places', rude: 'Rude or harmful', wrong_reports: 'Too many wrong reports', asked: 'Asked us to' } as const;
export const reasonName = (r: string | null) => (r && r in REASONS ? REASONS[r as keyof typeof REASONS] : r);
const ROLE: Record<string, string> = { owner: 'Owner', manager: 'Manager', staff: 'Counter staff' };
const PersonTag = ({ state }: { state: 'active' | 'suspended' }) => (state === 'active' ? <Tag look="ok" icon="check_circle">Active</Tag> : <Tag look="out" icon="block">Suspended</Tag>);
const STATES = [{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }] as const;

export function People() {
  const [p, put] = useFilters(); const phone = usePhone(); const nav = useNavigate(); const q = p.get('q') ?? ''; const state = STATES.find((s) => s.value === p.get('state'))?.value ?? 'all'; const short = q.length > 0 && q.length < 3; const [searching, setSearching] = useState(!!q);
  const list = usePeople({ q: q || undefined, state: state === 'all' ? undefined : state }, !short); const rows = pages(list.data, (x) => x.people); const counts = list.data?.pages[0].counts; const clear = () => { put({ q: null }); setSearching(false); };
  // Each search is kept in the log: wait until they stop typing.
  const box = <SearchBox className="w-full md:w-[320px]" wait={700} focus={phone && !q} label="Name or email" value={q} onValue={(v) => put({ q: v || null })} />;
  return (
    <Page title="People" main phoneActions={<RoundButton icon={searching ? 'search_off' : 'search'} label={searching ? 'Close search' : 'Search'} aria-expanded={searching} className="!border-transparent" onClick={() => { if (searching) clear(); else setSearching(true); }} />}>
      <div className="flex flex-wrap items-center gap-3">{phone ? null : box}<div role="group" aria-label="State" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 md:mx-0 md:px-0">{STATES.map((s) => <button key={s.value} type="button" className="pill pill-signal" aria-pressed={state === s.value} onClick={() => put({ state: s.value === 'all' ? null : s.value })}>{s.label}{counts ? <span className="num font-extrabold">{count(counts[s.value])}</span> : null}</button>)}</div>{phone && searching ? box : null}</div>
      {short ? <State thing="search" title="Type 3 letters or more" /> : <ListState q={list} what="people" rows={rows.length} empty={q ? <NoMatch onClear={clear} /> : <State thing="people" title={state === 'suspended' ? 'Nobody is suspended' : 'Nobody yet'} />}>
        {phone ? <ul className="card px-4 py-1">{rows.map((x) => <li key={x.id} data-testid="person" className="border-t border-line first:border-0"><Link to={`/people/${x.id}`} className="flex min-h-[72px] items-center gap-3 py-3"><Avatar name={x.name} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x.name}</span><span className="block truncate text-[14px] text-muted">{x.email ?? 'No email'}</span>{x.state === 'suspended' ? <span className="mt-1.5 block"><PersonTag state={x.state} /></span> : null}</span><Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul>
          : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Name</th><th>Email</th><th className="max-lg:hidden">Joined</th><th>Last sign-in</th><th>State</th></tr></thead><tbody>{rows.map((x) => <tr key={x.id} data-testid="person" data-go onClick={() => nav(`/people/${x.id}`)} className="cursor-pointer"><td><Link to={`/people/${x.id}`} onClick={(e) => e.stopPropagation()} className="flex min-h-11 items-center gap-3 font-semibold"><Avatar name={x.name} />{x.name}</Link></td><td className="break-all">{x.email ?? '—'}</td><td className="whitespace-nowrap max-lg:hidden">{date(x.joinedAt)}</td><td className="whitespace-nowrap">{x.lastIn ? dayWord(x.lastIn) : 'Not yet'}</td><td><PersonTag state={x.state} /></td></tr>)}</tbody></table></div>}
        <ShowMore q={list} />
      </ListState>}
    </Page>
  );
}

export function OnePerson() {
  const { id = '' } = useParams(); const { canAct } = useMe(); const phone = usePhone(); const q = usePerson(id); const { sheet, open, close } = useSheet(); const x = q.data;
  const row = (icon: string, label: string, value: ReactNode) => <div className="flex min-h-14 flex-wrap items-center gap-x-3 border-t border-line py-2 first:border-0"><Icon name={icon} className="text-muted" /><dt className="text-[14px] text-muted">{label}</dt><dd className="ml-auto min-w-0 break-all text-right font-semibold">{value}</dd></div>;
  const tile = (thing: ThingName, n: number, label: string) => <li className="soft flex min-h-[76px] items-center gap-4 p-3 px-4 max-md:flex-col max-md:items-start max-md:gap-2"><Thing name={thing} /><span><span className="num block text-[24px] font-extrabold leading-none">{count(n)}</span><span className="text-[14px] text-muted">{label}</span></span></li>;
  const act = x && canAct ? x.state === 'suspended' ? <Button look="primary" icon="lock_open" onClick={() => open('reopen')}>Reopen</Button> : x.staff ? null : <Button look="danger" icon="block" onClick={() => open('suspend')}>Suspend</Button> : null;
  const extra = x && canAct ? <Menu items={[x.email ? { label: 'Send password email', icon: 'mail', onPick: () => open('email') } : null, { label: 'Sign out everywhere', icon: 'logout', onPick: () => open('sign-out') }]} /> : null;
  return (
    <Page title={x?.name ?? 'Person'} back="/people" lead={x ? <Avatar name={x.name} size={52} /> : null} tag={x ? <><PersonTag state={x.state} />{x.staff ? <Tag icon="badge">Roam staff</Tag> : null}</> : null} actions={extra} phoneActions={extra} foot={act}>
      {q.isPending ? <Loading rows={4} /> : !x ? <LoadFailed what="this person" error={q.error} retry={() => void q.refetch()} /> : <>
        {x.suspended ? <Note icon="block"><span className="font-semibold">{reasonName(x.suspended.reason)}</span><span className="block text-muted">{x.suspended.by ? `${x.suspended.by}, ` : ''}{date(x.suspended.at)}</span></Note> : null}
        <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
          <section aria-label="Account" className="card px-5 py-3 md:p-6"><h2 className={cx('mb-1', phone && 'sr-only')}>Account</h2><dl>{phone ? row('person', 'Name', <span className="break-words">{x.name}</span>) : null}{row('mail', 'Email', x.email ?? 'None')}{row('calendar_month', 'Joined', date(x.joinedAt))}{row('schedule', 'Last sign-in', lastHere(x.lastIn))}
            {x.businesses.length ? row('storefront', x.businesses.length === 1 ? 'Business' : 'Businesses', <span className="flex flex-col items-end">{x.businesses.map((b) => <Link key={b.id} to={`/businesses/${b.id}`} className="btn btn-secondary my-1 !justify-start !px-3 !text-left"><Icon name="storefront" />{b.name}, {(ROLE[b.role] ?? b.role).toLowerCase()}</Link>)}</span>) : null}</dl></section>
          <section aria-label="What they sent" className="card p-5 md:p-6"><h2 className="mb-4">What they sent</h2><ul className="grid grid-cols-2 gap-3">{tile('shop', x.sent.places, 'Places')}{tile('message', x.sent.reports, 'Reports')}{tile('good', x.sent.used, 'Used')}{tile('cone', x.sent.notUsed, 'Not used')}</ul></section>
        </div></>}
      {x && canAct ? sheet === 'suspend' ? <Suspend x={x} onClose={close} /> : sheet && sheet in ASK ? <Ask x={x} what={sheet as keyof typeof ASK} onClose={close} /> : null : null}
    </Page>
  );
}
function Suspend({ x, onClose }: { x: Person; onClose: () => void }) {
  const [reason, setReason] = useState<string | null>(null); const [tried, setTried] = useState(false); const toast = useToast(); const online = useOnline();
  const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/people/${x.id}/suspend`, { method: 'POST', key, body: { reason } }), () => { onClose(); toast('Suspended'); });
  return <Sheet title={`Suspend ${x.name}?`} thing="stop" onClose={onClose} onSubmit={() => { setTried(true); if (reason && online) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={save.busy} disabled={!online}>Suspend</Button></>}>
    <p>They can look around, but can't save or send anything in Roam Plug. They see the reason.</p><fieldset className="flex flex-col gap-3"><legend className="mb-3 font-semibold">Why?</legend>{Object.entries(REASONS).map(([k, label]) => <Choice key={k} group="reason" on={reason === k} onPick={() => setReason(k)} title={label} />)}</fieldset>{tried && !reason ? <Problem>Pick a reason.</Problem> : null}{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
const ASK = {
  reopen: { title: (n: string) => `Reopen ${n}?`, thing: 'good', path: 'reopen', button: 'Reopen', done: 'Open again', text: () => 'They can save and send in Roam Plug again.' },
  email: { title: () => 'Send password email?', thing: 'lock', path: 'password-email', button: 'Send', done: 'Email sent', text: (x: Person) => `${x.email} gets a link to choose a new password. It works for an hour.` },
  'sign-out': { title: (n: string) => `Sign out ${n}?`, thing: 'lock', path: 'sign-out', button: 'Sign out', done: 'Signed out everywhere', text: () => 'On every phone and computer, and in every Roam app. They can sign in again.' },
} as const;
function Ask({ x, what, onClose }: { x: Person; what: keyof typeof ASK; onClose: () => void }) {
  const a = ASK[what]; const toast = useToast(); const online = useOnline(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/people/${x.id}/${a.path}`, { method: 'POST', key, body: {} }), () => { onClose(); toast(a.done); });
  return <Sheet title={a.title(x.name)} thing={a.thing} onClose={onClose} onSubmit={() => { if (online) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy} disabled={!online}>{a.button}</Button></>}><p className="break-words">{a.text(x)}</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
