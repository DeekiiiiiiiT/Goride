import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { accountDeletionMailto } from '@roam/business-config/legalUrls.ts';
import { MAP_LICENCE } from '@roam/street-map';
import { DeleteAccountDialog } from '@roam/ui/delete-account.tsx';
import { api } from '../lib/api';
import { supabase } from '../lib/auth';
import { useActions } from '../lib/actions';
import { applyTheme, isDark, useOnline, usePhone, useTitle } from '../lib/device';
import { day, plural, roleName, statusBadge, statusName } from '../lib/format';
import { appVersion } from '../lib/phone';
import { useBusinessDetails, usePeople, useShops } from '../lib/queries';
import { useBusiness, useSave, useSession } from '../lib/session';
import { useErrors } from '../lib/useErrors';
import { letGoPhotos } from '../lib/photos';
import { phoneNumber } from '../lib/reorder';
import { dropWaiting, onWaiting, parseWaiting, waitingRaw } from '../lib/waitingSales';
import type { Business, Me, Role, Shop } from '../lib/types';
import { Page, useBack } from '../shell/frame';
import { Avatar, Badge, Button, cx, Icon, IconTile, Notice, RoundButton, Row, Switch, TextField } from '../ui/kit';
import { ShopMap } from '../ui/map';
import { localNumber, FrontPhoto, PlugBadge, PlugCard } from '../ui/plug';
import { Menu, useToast } from '../ui/overlay';
import { fromShop, newShop, ParishField, ShopFields, shopErrors, showError, type ShopValues } from '../ui/shopForm';
import { LoadFailed, Loading, NoAccess, StateCard } from '../ui/states';
import { does, plugLine, SECTIONS, stateOf, type SectionKey } from '../lib/sections';
import { Soon } from './join';

const more = { to: '/more', label: 'More' };
/** Phone reaches these from More; on desktop they're in the rail, so no back button. */
const useParent = (to = more) => (usePhone() ? to : undefined);

export function More() {
  const { business, role, isManager, isOwner, sells, fixes } = useBusiness(); const nav = useNavigate(); const { open } = useActions(); const phone = usePhone();
  const row = (icon: string, label: string, to: string) => <button key={to} type="button" onClick={() => nav(to)} className="flex min-h-16 w-full items-center gap-3 border-b border-line px-3 text-left last:border-0 hover:bg-raised"><IconTile name={icon} /><span className="flex-1 font-medium">{label}</span><Icon name="chevron_right" className="text-muted" /></button>;
  return (
    <Page title="More" hideTitle={phone}>
      <section className="card card-hero flex items-center gap-3 p-4"><IconTile name="storefront" /><span className="min-w-0 flex-1"><span className="block font-semibold">{business.name}</span><span className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">{roleName[role]}<span className={`badge ${statusBadge[business.status]}`}>{statusName[business.status]}</span></span></span><Button className="!px-4" onClick={() => open({ do: 'businesses' })}>Switch</Button></section>
      <section className="card overflow-hidden">{sells && fixes ? <>{row('handyman', 'Services', '/services')}{row('swap_horiz', 'Moves', '/moves')}</> : null}{isManager && sells ? row('bar_chart', 'Sales', '/sales') : null}{isManager ? row('travel_explore', 'Roam Plug', '/roam-plug') : null}{isManager && sells ? row('shopping_cart_checkout', 'Reorder', '/reorder') : null}{sells ? <>{row('label', 'Print labels', '/labels')}{row('fact_check', 'Shelf count', '/counts')}</> : null}{row('storefront', 'Business', '/business')}{row('location_on', 'Shops', '/shops')}{isOwner ? row('group', 'Staff', '/staff') : null}{isManager && sells ? row('upload', 'Uploads', '/uploads') : null}{row('grid_view', 'Sections', '/sections')}{row('account_circle', 'My account', '/account')}</section>
    </Page>
  );
}

export function BusinessPage() {
  const q = useBusinessDetails(); const back = useParent(); const nav = useNavigate(); const { business, isOwner, canSave } = useBusiness(); const { open } = useActions(); const phone = usePhone();
  const menu = isOwner ? <Menu items={[{ label: 'Close business', icon: 'lock', danger: true, disabled: !canSave, onPick: () => open({ do: 'close-business' }) }]} /> : null;
  return (
    <Page title="Business" narrow back={back} menu={menu} note={<span className={`badge ${statusBadge[business.status]}`}>{statusName[business.status]}</span>}>
      {phone ? <span className={`badge w-fit ${statusBadge[business.status]}`}>{statusName[business.status]}</span> : null}
      {q.data ? <Details key={q.data.id} b={q.data} /> : q.isError ? <LoadFailed what="your business" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}
      <Button icon="location_on" className="md:w-fit" onClick={() => nav('/shops')}>Shops</Button>
    </Page>
  );
}
function Details({ b }: { b: Business }) {
  const { isOwner, canSave } = useBusiness(); const toast = useToast(); const from = (x: Business) => ({ name: x.name, phone: x.phone ?? '', email: x.email ?? '', parish: x.parish });
  const [f, set] = useState(() => from(b)); const [errors, setErrors] = useErrors(f);
  const save = useSave<void>((_a, key) => api(`/b/${b.id}`, { method: 'PATCH', key, body: { name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, parish: f.parish } }), () => toast('Saved'), { me: true });
  useEffect(() => { if (save.error) setErrors(save.error.fieldErrors); }, [save.error]);
  if (!isOwner) return <section className="card px-4 py-1 md:px-6"><dl><Row label="Name">{b.name}</Row><Row label="Phone">{b.phone || '—'}</Row><Row label="Email"><span className="break-all">{b.email || '—'}</span></Row><Row label="Parish">{b.parish}</Row></dl></section>;
  const same = JSON.stringify(f) === JSON.stringify(from(b));
  return (
    <form noValidate className="card grid gap-4 p-4 md:grid-cols-2 md:p-6" onSubmit={(e) => { e.preventDefault(); const x: Record<string, string> = {}; if (f.name.trim().length < 2) x.name = 'Enter your business name.'; if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) x.email = 'Check this email.'; setErrors(x); if (!Object.keys(x).length) void save.run(); }}>
      <TextField label="Name" maxLength={120} value={f.name} error={errors.name} onChange={(e) => set({ ...f, name: e.target.value })} /><TextField label="Phone" type="tel" inputMode="tel" maxLength={40} value={f.phone} error={errors.phone} onChange={(e) => set({ ...f, phone: e.target.value })} />
      <TextField label="Email" type="email" inputMode="email" maxLength={254} value={f.email} error={errors.email} onChange={(e) => set({ ...f, email: e.target.value })} /><ParishField value={f.parish} error={errors.parish} onChange={(parish) => set({ ...f, parish })} />
      {save.error && !Object.keys(save.error.fieldErrors).length ? <div className="md:col-span-2"><Notice look="out">{save.error.message}</Notice></div> : null}
      <div className="flex md:col-span-2 md:justify-end"><Button look="primary" type="submit" busy={save.busy} disabled={!canSave || same} className="w-full md:w-auto">Save</Button></div>
    </form>
  );
}

export function ShopsPage() {
  const q = useShops(); const { isOwner, canSave, sells } = useBusiness(); const nav = useNavigate(); const phone = usePhone(); const shops = q.data?.shops ?? [];
  const add = isOwner ? phone ? <RoundButton look="primary" icon="add" label="Add shop" disabled={!canSave} onClick={() => nav('/shops/new')} /> : <Button look="primary" icon="add" disabled={!canSave} onClick={() => nav('/shops/new')}>Add shop</Button> : null;
  return (
    <Page title="Shops" back={phone ? more : { to: '/business', label: 'Business' }} actions={phone ? null : add} menu={phone ? add : null}>
      {q.isPending ? <Loading rows={2} /> : q.isError ? <LoadFailed what="your shops" error={q.error} retry={() => void q.refetch()} /> : !shops.length ? <StateCard icon="storefront" title="No shops yet" />
        : <ul className="grid gap-3 md:grid-cols-2 md:gap-4">{shops.map((s) => (
          <li key={s.id} className="card overflow-hidden hover:border-primary"><button type="button" onClick={() => nav(`/shops/${s.id}`)} className="flex min-h-[72px] w-full items-start gap-3 p-4 text-left"><IconTile name="location_on" /><span className="min-w-0 flex-1"><span className="num block text-[17px] font-bold">{s.name}</span><span className="block text-[13px] text-muted">{[s.address, s.parish].filter(Boolean).join(', ')}</span><span className="mt-2 flex flex-wrap gap-2">{sells ? <Badge look="cyan">{plural(s.items ?? 0, 'item')}</Badge> : null}{s.status === 'closed' ? <Badge>Closed</Badge> : s.plug ? <PlugBadge plug={s.plug} short /> : null}</span></span><Icon name="chevron_right" className="mt-3 text-muted" /></button>
            {!phone && s.lat && s.lng ? <div className="px-4 pb-4"><ShopMap lat={s.lat} lng={s.lng} height={150} label={`Map of ${s.name}`} /></div> : null}</li>))}</ul>}
    </Page>
  );
}
export function ShopPage() {
  const { id } = useParams(); const q = useShops(); const { isOwner } = useBusiness(); const nav = useNavigate(); const back = { to: '/shops', label: 'Shops' };
  if (id === 'new') return isOwner ? <ShopForm key="new" /> : <Page title="Add shop" back={back} hideTitle><NoAccess title="This page is for owners" onBack={() => nav('/')} /></Page>;
  const s = q.data?.shops.find((x) => x.id === id);
  if (!s) return <Page title="Shop" back={back} hideTitle>{q.isError ? <LoadFailed what="this shop" error={q.error} retry={() => void q.refetch()} /> : q.isPending ? <Loading rows={3} /> : <StateCard icon="search" title="We couldn't find that shop" />}</Page>;
  return <ShopForm key={s.id} s={s} />;
}
function ShopForm({ s }: { s?: Shop }) {
  const { isOwner, canSave, path, business, sells, fixes } = useBusiness(); const toast = useToast(); const { open } = useActions(); const goBack = useBack('/shops'); const readOnly = !isOwner || s?.status === 'closed';
  const [v, set] = useState<ShopValues>(() => (s ? { ...fromShop(s), address: s.address ?? '', phone: s.phone ?? '', hours: s.hours ?? {} } : newShop('', business.shops[0]?.parish ?? ''))); const [plug, setPlug] = useState({ on: s?.plug?.on ?? true, whatsapp: localNumber(s?.plug?.whatsapp ?? null) }); const [errors, setErrors] = useErrors({ ...v, whatsapp: plug.whatsapp }); const first = useRef(JSON.stringify(v));
  useEffect(() => () => { if (s) letGoPhotos(`shop:${s.id}`); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const plugMoved = !!s?.plug && (plug.on !== s.plug.on || plug.whatsapp.trim() !== localNumber(s.plug.whatsapp));
  // Two answers when both changed. Each has its own key, so a second try never does either twice.
  const save = useSave<void>(async (_a, key) => {
    if (plugMoved) await api(path(`/shops/${s!.id}/plug`), { method: 'PUT', key: `${key}-plug`, body: { on: plug.on, whatsapp: plug.whatsapp.trim() || null } });
    if (!plugMoved || JSON.stringify(v) !== first.current) await api(path(s ? `/shops/${s.id}` : '/shops'), { method: s ? 'PATCH' : 'POST', key, body: { ...v, name: v.name.trim(), address: v.address.trim(), phone: v.phone.trim() } });
  }, () => { toast(s ? 'Saved' : `${v.name.trim()} added`); goBack(); }, { me: true });
  useEffect(() => { if (save.error) setErrors(Object.fromEntries(Object.entries(save.error.fieldErrors).map(([k, x]) => [k.split('.')[0], x]))); }, [save.error]);
  const submit = () => { const wa = plug.whatsapp.trim(); const e: Record<string, string> = { ...(plugMoved && JSON.stringify(v) === first.current ? {} : shopErrors(v)), ...(wa && !/^1(876|658)/.test(phoneNumber(wa) ?? '') ? { whatsapp: 'Enter a Jamaican number, like 876-555-0100' } : {}) }; setErrors(e); if (Object.keys(e).length) showError(); else void save.run(); };
  return (
    <Page title={s?.name ?? 'Add shop'} narrow back={{ to: '/shops', label: 'Shops' }} note={s?.status === 'closed' ? 'Closed' : null} menu={s && isOwner && s.status === 'open' ? <Menu items={[{ label: 'Close shop', icon: 'lock', danger: true, disabled: !canSave, onPick: () => open({ do: 'close-shop', id: s.id, name: s.name }) }]} /> : null}
      bottom={readOnly ? null : <><Button onClick={goBack}>Cancel</Button><Button look="primary" busy={save.busy} disabled={!canSave} onClick={submit}>{s ? 'Save' : 'Add shop'}</Button></>}>
      <ShopFields value={v} set={set} errors={errors} readOnly={readOnly} plug={s?.status === 'closed' ? null : s?.plug ? <PlugCard plug={s.plug} value={plug} set={setPlug} error={errors.whatsapp} readOnly={readOnly} front={<FrontPhoto shop={s} readOnly={readOnly} />} /> : s ? null : <Notice look="cyan" icon="visibility">{plugLine(sells, fixes)}</Notice>} />{save.error && !Object.keys(save.error.fieldErrors).length ? <Notice look="out">{save.error.message}</Notice> : null}
    </Page>
  );
}

export function StaffPage() {
  const { isOwner, path } = useBusiness(); const online = useOnline(); const { canSave } = useBusiness(); const q = usePeople(isOwner); const back = useParent(); const nav = useNavigate(); const phone = usePhone(); const { open } = useActions(); const toast = useToast();
  // One sender for the page, so a double tap can't send two emails.
  const resend = useSave<string, { emailSent: boolean }>((id, key) => api(path(`/invites/${id}/resend`), { method: 'POST', key, body: {} }), (r) => toast(r.emailSent ? 'Invite sent again' : "The email didn't send. Try again later.", !r.emailSent));
  if (!isOwner) return <Page title="Staff" back={back} hideTitle><NoAccess title="This page is for owners" onBack={() => nav('/')} /></Page>;
  const invite = phone ? <RoundButton look="primary" icon="person_add" label="Invite" disabled={!canSave} onClick={() => open({ do: 'invite' })} /> : <Button look="primary" icon="person_add" disabled={!canSave} onClick={() => open({ do: 'invite' })}>Invite</Button>;
  const role = (r: Role) => <Badge look={r === 'owner' ? 'cyan' : 'plain'}>{roleName[r]}</Badge>;
  const row = 'flex items-center gap-3 border-b border-line px-4 py-3 last:border-0 md:px-6';
  return (
    <Page title="Staff" narrow back={back} actions={phone ? null : invite} menu={phone ? invite : null}>
      {resend.error ? <Notice look="out">{resend.error.message}</Notice> : null}
      {q.isPending ? <Loading rows={3} /> : q.isError ? <LoadFailed what="your staff" error={q.error} retry={() => void q.refetch()} /> : <>
        <ul className="card">{q.data.members.map((m) => (
          <li key={m.id} className={row}><Avatar name={m.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{m.name}{m.isMe ? <span className="font-normal text-muted"> (you)</span> : null}</span><span className="block truncate text-[13px] text-muted" title={m.email}>{m.email}</span>{phone ? <span className="mt-1 block">{role(m.role)}</span> : null}</span>{phone ? null : role(m.role)}
            <Menu label={`Options for ${m.name}`} items={[{ label: 'Change role', icon: 'badge', disabled: !online, onPick: () => open({ do: 'role', member: m }) }, { label: m.isMe ? 'Leave business' : 'Remove', icon: 'person_remove', danger: true, disabled: !online, onPick: () => open({ do: 'remove', member: m }) }]} /></li>))}</ul>
        {q.data.invites.length ? <><h2>Invited</h2><ul className="card">{q.data.invites.map((i) => (
          <li key={i.id} className={row}><span className="tile grid h-11 w-11 shrink-0 place-items-center !rounded-full text-muted"><Icon name="mail" /></span><span className="min-w-0 flex-1"><span className="block truncate font-medium" title={i.email}>{i.email}</span><span className={cx('block text-[13px]', i.expired ? 'text-warning' : 'text-muted')}>{i.expired ? 'Expired' : `Works until ${day(i.expiresAt, false)}`}</span>{phone ? <span className="mt-1 block"><Badge>{roleName[i.role]}</Badge></span> : null}</span>{phone ? null : <Badge>{roleName[i.role]}</Badge>}
            <Menu label={`Options for ${i.email}`} items={[{ label: 'Resend', icon: 'send', disabled: !online || resend.busy, onPick: () => void resend.run(i.id) }, { label: 'Cancel invite', icon: 'close', danger: true, disabled: !online, onPick: () => open({ do: 'revoke', id: i.id, email: i.email }) }]} /></li>))}</ul></> : null}
      </>}
    </Page>
  );
}

const SAY = { on: ['ok', 'On'], checking: ['low', 'Roam is checking'], no: ['out', 'Not approved'], off: ['plain', 'Off'] } as const;
export function SectionsPage() {
  const { business } = useBusiness(); const back = useParent();
  return <Page title="Sections" back={back}><ul className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-6">{[...SECTIONS].reverse().map((s) => <SectionCard key={s.key} s={s} other={SECTIONS.some((x) => x.key !== s.key && does(business, x.key))} />)}</ul><Soon /></Page>;
}
/** `other`: another one is on, so this one may go off. */
function SectionCard({ s, other }: { s: { key: SectionKey; name: string; icon: string }; other: boolean }) {
  const { business, isOwner, canSave, path } = useBusiness(); const { open } = useActions(); const nav = useNavigate(); const toast = useToast(); const { state, why } = stateOf(business, s.key);
  const on = useSave<void, { sectionStates: NonNullable<typeof business.sectionStates> }>((_a, key) => api(path(`/sections/${s.key}`), { method: 'PUT', key, body: { on: true } }), (r) => toast(r.sectionStates[s.key]?.state === 'on' ? `${s.name} is on` : 'Sent. Roam is checking.'), { me: true });
  return (
    <li aria-label={s.name} className={cx('card flex min-w-0 flex-col gap-4 p-4 md:min-h-[220px] md:p-6', state === 'on' && 'card-hero')}>
      <div className="flex flex-wrap items-center gap-3"><IconTile name={s.icon} size={26} className="md:!h-14 md:!w-14" /><h2 className={cx('min-w-max flex-1 md:!text-[22px]', state === 'off' && 'text-muted')}>{s.name}</h2><Badge look={SAY[state][0]}>{SAY[state][1]}</Badge></div>
      {state === 'no' && why ? <p className="rounded-xl border [overflow-wrap:anywhere] border-line bg-canvas px-4 py-3 text-[14px]">{why}</p> : null}{on.error ? <Notice look="out">{on.error.message}</Notice> : null}
      <div className="mt-auto flex gap-3 *:flex-1 md:justify-end md:*:flex-none">
        {isOwner && state !== 'off' && other ? <Button disabled={!canSave || on.busy} onClick={() => open({ do: 'section-off', section: s.key })}>Turn off</Button> : null}
        {state === 'on' && s.key === 'auto_parts' ? <Button onClick={() => nav('/stock')}>Open stock</Button> : null}
        {isOwner && (state === 'off' || state === 'no') ? <Button look="primary" busy={on.busy} disabled={!canSave} onClick={() => void on.run()}>{state === 'no' ? 'Ask again' : 'Turn on'}</Button> : null}
      </div>
    </li>
  );
}

export function AccountPage() { const { me, business, role } = useBusiness(); const { open } = useActions(); const back = useParent();
  return <Page title="My account" narrow back={back}><AccountCards me={me} businesses={<section className="card flex items-center gap-3 p-4 md:p-6"><IconTile name="storefront" /><span className="min-w-0 flex-1"><span className="block font-semibold">{business.name}</span><span className="block text-[13px] text-muted">{roleName[role]}</span></span><Button className="!px-4" onClick={() => open({ do: 'businesses' })}>Switch business</Button></section>} /></Page>;
}
/** Their only business is closed: the same account page, without the shop's menus. */
export function ClosedAccount({ me, onBack }: { me: Me; onBack: () => void }) {
  useTitle('My account');
  return <div className="glow min-h-dvh"><main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-4 pb-10 pt-[max(16px,var(--safe-t))] md:p-6"><div className="flex items-center gap-3"><RoundButton icon="arrow_back" label="Back" onClick={onBack} /><h1 className="!text-[18px] md:!text-[22px]">My account</h1></div><AccountCards me={me} /></main></div>;
}
function WaitingNote({ user }: { user: string }) {
  const n = parseWaiting(useSyncExternalStore(onWaiting, () => waitingRaw(user))).length;
  return n ? <Notice icon="cloud_upload">{plural(n, 'sale')} {n === 1 ? 'is' : 'are'} still on this device. If you sign out, {n === 1 ? "it's" : "they're"} sent when you sign in here again.</Notice> : null;
}
export function AccountCards({ me, businesses }: { me: { id: string; name: string; email: string }; businesses?: React.ReactNode }) {
  const { session, signOut } = useSession(); const online = useOnline(); const qc = useQueryClient(); const toast = useToast();
  const [name, setName] = useState(me.name); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [dark, setDark] = useState(isDark); const [deleting, setDeleting] = useState(false);
  const ways = [...new Set((session?.user.app_metadata.providers as string[] | undefined ?? ['email']).map((p) => (p === 'google' ? 'Google' : p === 'apple' ? 'Apple' : p === 'phone' ? 'Phone' : 'Email and password')))].join(', ');
  const saveName = async () => {
    setError(''); if (name.trim().length < 2) { setError('Enter your name.'); return; }
    setBusy(true); const { error: e } = await supabase.auth.updateUser({ data: { full_name: name.trim() } }); setBusy(false);
    if (e) { setError("We couldn't save that. Try again."); return; }
    void qc.invalidateQueries(); toast('Saved');
  };
  return (
    <>
      <form noValidate className="card flex flex-col gap-4 p-4 md:p-6" onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
        <div className="flex items-center gap-4"><Avatar name={me.name} size={56} /><span className="min-w-0"><span className="block font-semibold">{me.name}</span><span className="block break-all text-[13px] text-muted">{me.email}</span></span></div>
        <div className="flex items-end gap-3"><TextField label="Your name" wrapClass="flex-1" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit" busy={busy} disabled={!online || name.trim() === me.name} className="!min-h-12">Save</Button></div>
        {error ? <Notice look="out">{error}</Notice> : null}
        <dl><Row label="Signs in with">{ways}</Row>{appVersion ? <Row label="App version">{appVersion.name}</Row> : null}</dl>
        <div className="-my-2 flex items-center justify-between"><span className="text-[14px] text-muted">Dark mode</span><Switch label="Dark mode" on={dark} onChange={(on) => { setDark(on); applyTheme(on); }} /></div>
        <div className="flex items-center justify-between gap-4"><span className="text-[14px] text-muted">Map data</span><a className="btn btn-secondary" href={MAP_LICENCE} target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></div>
      </form>
      {businesses}
      <WaitingNote user={me.id} />
      <div className="flex flex-col gap-3 md:flex-row"><Button icon="logout" onClick={() => void signOut()}>Sign out</Button><Button look="danger" icon="delete" disabled={!online} onClick={() => setDeleting(true)}>Delete my account</Button></div>
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} functionsBaseUrl={getSupabaseFunctionsBaseUrl()} apiKey={publicAnonKey} contactHref={accountDeletionMailto()} getAccessToken={async () => (await supabase.auth.getSession()).data.session?.access_token ?? null} onDeleted={async () => { dropWaiting(me.id); await signOut(); }} extraGoes={['Your access to every business in Roam Plug Partners']} />
    </>
  );
}
